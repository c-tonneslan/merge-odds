import { formatAgo, formatClock, formatDate, formatDuration, formatPercent, formatSince, plural } from '../core/format';
import type { SerializedError } from '../core/messages';
import type { GroupStats, IssueReport, LinkedPull, NewcomerIssue, NewcomerReport, RepoReport } from '../core/types';
import { truncate } from '../core/ai-policy';
import { NEWCOMER_LABELS, NEWCOMER_LIMITS } from '../core/newcomers';
import { THRESHOLDS } from '../core/verdict';
import { h, icon, type Child } from './dom';

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'ok'; data: T; storedAt: number }
  | { status: 'error'; error: SerializedError };

export interface Actions {
  refresh(): void;
  openOptions(): void;
}

const DOCS_URL = 'https://github.com/c-tonneslan/merge-odds#what-the-numbers-mean';

function teamNote(r: RepoReport['stats']['reclassified'] | undefined): string {
  if (!r) return '';
  const n = r.sameRepoBranch + r.frequentMerger;
  if (n === 0) return '';
  return ` · ${plural(n, 'PR')} counted as team (repo branches or regulars)`;
}

function rateCard(title: string, g: GroupStats, primary: boolean, tooltip: string): HTMLElement {
  const pct = g.rate === null ? 0 : Math.round(g.rate * 100);
  return h(
    'div',
    { class: `rate${primary ? ' primary' : ''}` },
    h('div', { class: 'rate-label', title: tooltip }, title),
    h('div', { class: 'rate-value' }, formatPercent(g.rate)),
    h(
      'div',
      { class: 'bar', role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': `${title} merge rate` },
      h('span', { style: `width:${pct}%` }),
    ),
    h('div', { class: 'rate-sub' }, g.closed === 0 ? 'no PRs' : `${g.merged} of ${g.closed} merged`),
  );
}

function fact(name: Parameters<typeof icon>[0], ...body: Child[]): HTMLElement {
  return h('li', { class: 'fact' }, icon(name), h('div', { class: 'fact-body' }, ...body));
}

export function errorNotice(error: SerializedError, actions: Actions): HTMLElement {
  if (error.kind === 'rate_limit') {
    const when = error.resetAt ? `Resets at ${formatClock(error.resetAt)}.` : 'Try again in a few minutes.';
    return h(
      'div',
      { class: 'notice', role: 'status' },
      icon('hourglass'),
      h(
        'div',
        {},
        h('strong', {}, 'Rate limited by the GitHub API. '),
        when,
        ' ',
        error.authenticated
          ? null
          : h('span', {}, h('button', { class: 'linkish', type: 'button', onclick: actions.openOptions }, 'Add a token'), ' for 5,000 requests an hour.'),
      ),
    );
  }
  const text =
    error.kind === 'unauthorized'
      ? 'GitHub rejected the saved token. Check it in the options.'
      : `Couldn't load merge odds: ${error.message}`;
  return h(
    'div',
    { class: 'notice', role: 'status' },
    icon('alert'),
    h(
      'div',
      {},
      text,
      ' ',
      error.kind === 'unauthorized'
        ? h('button', { class: 'linkish', type: 'button', onclick: actions.openOptions }, 'Open options')
        : h('button', { class: 'linkish', type: 'button', onclick: actions.refresh }, 'Retry'),
    ),
  );
}

export function verdictLabel(report: RepoReport): HTMLElement {
  return h('span', { class: `label ${report.verdict.kind}`, title: report.verdict.summary }, report.verdict.label);
}

/** Body of the repo panel. Shared by the sidebar section and the floating card. */
export function repoPanelBody(state: LoadState<RepoReport>, actions: Actions, now: number, headExtra?: Child): HTMLElement {
  const title = h('h2', { class: 'title' }, 'Merge odds');

  if (state.status === 'loading') {
    return h(
      'section',
      { class: 'panel', 'aria-busy': 'true', 'aria-label': 'Merge odds' },
      h('div', { class: 'head' }, title, h('span', { class: 'head-end' }, h('span', { class: 'label neutral' }, 'Checking…'), headExtra)),
      h('div', { class: 'rates' }, h('div', { class: 'skeleton big' }), h('div', { class: 'skeleton big' })),
      h('div', { class: 'skeleton' }),
      h('div', { class: 'skeleton', style: 'width:70%' }),
    );
  }
  if (state.status === 'error') {
    return h(
      'section',
      { class: 'panel', 'aria-label': 'Merge odds' },
      h('div', { class: 'head' }, title, h('span', { class: 'head-end' }, headExtra)),
      errorNotice(state.error, actions),
    );
  }

  const r = state.data;
  const s = r.stats;
  const median = s.medianDaysToMergeOutside;

  const facts = h(
    'ul',
    { class: 'facts' },
    fact(
      'clock',
      median === null
        ? h('span', { class: 'muted' }, 'No outside PR merged in the sample')
        : h(
            'span',
            { title: 'Median time from opening to merging, for merged outside PRs' },
            h('strong', {}, formatDuration(median)),
            ' ',
            h('span', { class: 'muted' }, 'median time to merge'),
          ),
    ),
    fact(
      'git-pull-request',
      h('strong', {}, r.openPulls === null ? '–' : r.openPulls.toLocaleString('en-US')),
      ' ',
      h('span', { class: 'muted' }, 'open PRs waiting'),
    ),
    fact(
      'git-merge',
      h('span', { class: 'muted' }, 'Last merge '),
      h('strong', { title: s.lastMergedAt ?? '' }, s.lastMergedAt ? formatAgo(s.lastMergedAt, now) : 'none in sample'),
      r.dormant ? h('span', { class: 'tag', title: `No merge in over ${THRESHOLDS.dormantDays} days` }, 'dormant') : null,
    ),
    aiPolicyFact(r),
    newcomerFact(r),
  );

  const windowText = s.windowStart ? ` since ${formatDate(s.windowStart)}` : '';
  const sample = h(
    'span',
    {},
    `Last ${s.fetched} closed PRs${windowText}`,
    s.botsExcluded ? ` · ${s.botsExcluded} bot PRs skipped` : '',
    ` · ${plural(s.outside.authors, 'outside author')}`,
    teamNote(s.reclassified),
  );

  return h(
    'section',
    { class: 'panel', 'aria-label': 'Merge odds' },
    h('div', { class: 'head' }, title, h('span', { class: 'head-end' }, verdictLabel(r), headExtra)),
    h('p', { class: 'summary' }, r.verdict.summary),
    h('div', { class: 'rates' }, rateCard('Outside PRs', s.outside, true, 'PRs from forks by people GitHub labels NONE, FIRST_TIME_CONTRIBUTOR, FIRST_TIMER or CONTRIBUTOR, excluding regulars with 3+ merged PRs in the sample'),
      rateCard('Insider PRs', s.insider, false, 'PRs from OWNER, MEMBER or COLLABORATOR, plus PRs opened from a branch in this repo (needs write access) and PRs by regulars with 3+ merged PRs in the sample'),),
    facts,
    newcomerSection(r, now),
    h(
      'div',
      { class: 'foot' },
      h('div', {}, sample),
      h(
        'div',
        {},
        h('span', { title: new Date(state.storedAt).toLocaleString() }, `Updated ${formatSince(state.storedAt, now)}`),
        h('span', { class: 'sep' }),
        h('button', { class: 'linkish', type: 'button', onclick: actions.refresh, title: 'Fetch fresh numbers from GitHub' }, 'Refresh'),
        h('span', { class: 'sep' }),
        h('a', { href: DOCS_URL, target: '_blank', rel: 'noopener noreferrer', title: 'How Merge Odds calculates this' }, 'How it works'),
      ),
    ),
  );
}

function aiPolicyFact(r: RepoReport): HTMLElement | null {
  const p = r.aiPolicy;
  switch (p.status) {
    case 'disabled':
      return null;
    case 'unavailable':
      return fact('sparkle-fill', h('span', { class: 'muted' }, 'AI policy check skipped (API error)'));
    case 'none':
      return fact(
        'sparkle-fill',
        h(
          'span',
          { class: 'muted', title: p.checked.length ? `Checked ${p.checked.join(', ')}` : 'No CONTRIBUTING file found' },
          p.checked.length ? 'No AI policy in ' + p.checked.join(', ') : 'No CONTRIBUTING file found',
        ),
      );
    case 'found': {
      const m = p.match;
      const showHeading = m.heading !== null && !/^ai[- ]?polic(y|ies)$/i.test(m.heading);
      return fact(
        'sparkle-fill',
        h('strong', {}, 'AI policy found'),
        ' in ',
        h('a', { href: m.url, title: `Open ${m.path} at line ${m.line}` }, m.path.split('/').pop()!),
        h(
          'div',
          { class: 'policy' },
          showHeading ? h('strong', {}, `${m.heading}: `) : null,
          h('q', {}, truncate(m.excerpt, 150)),
        ),
      );
    }
  }
}

const NEWCOMER_DOCS_URL = 'https://github.com/c-tonneslan/merge-odds#open-for-newcomers';

function quoteList(names: readonly string[], max = 2): string {
  const q = names.slice(0, max).map((n) => `“${n}”`);
  const rest = names.length - q.length;
  return q.join(names.length === 2 ? ' or ' : ', ') + (rest > 0 ? ` +${rest}` : '');
}

/** One-line summary when there is nothing to list; the list itself is a separate section. */
function newcomerFact(r: RepoReport): HTMLElement | null {
  const n = r.newcomers;
  if (!n || n.status === 'disabled') return null;
  if (n.status === 'unavailable') {
    return fact('issue-opened', h('span', { class: 'muted', title: n.reason }, 'Newcomer issues skipped (API error)'));
  }
  if (n.issues.length > 0) return null;
  let text: string;
  let tip: string;
  if (n.labels.length === 0) {
    if (n.labelsComplete) {
      text = 'No newcomer labels in this repo';
      tip = `Looked for labels named ${NEWCOMER_LABELS.join(', ')} (any case, with or without a prefix like "status:")`;
    } else {
      text = 'No open “good first issue” or “help wanted” issues';
      tip = 'This repo has more labels than Merge Odds lists, so only GitHub’s two default newcomer labels were checked by name';
    }
  } else if (n.candidates === 0) {
    text = `No unassigned open issues labelled ${quoteList(n.labels)}`;
    tip = `Labels found: ${n.labels.join(', ')}`;
  } else {
    text = `${plural(n.timeline.withOpenPr, 'newcomer issue')} found, all with an open PR already`;
    tip = 'Each issue’s timeline was checked for open pull requests that reference it';
  }
  return fact(
    'issue-opened',
    h('span', { class: 'muted', title: tip }, text),
    n.searchUrl && n.candidates > 0 ? h('span', {}, ' ', h('a', { href: n.searchUrl }, 'View')) : null,
  );
}

function newcomerRow(i: NewcomerIssue, now: number): HTMLElement {
  // One label keeps each row to two lines in the 296px sidebar; the rest are in the tooltip.
  const MAX_LABELS = 1;
  const labels = i.labels.slice(0, MAX_LABELS);
  const extra = i.labels.length - labels.length;
  return h(
    'li',
    { class: 'nc-row' },
    icon('issue-opened', 'open'),
    h(
      'div',
      { class: 'nc-body' },
      h('a', { class: 'nc-link', href: i.url, title: `#${i.number} ${i.title}` }, i.title),
      h(
        'div',
        { class: 'nc-meta' },
        h('span', { title: `#${i.number}, opened ${formatDate(i.createdAt)}` }, formatAgo(i.createdAt, now)),
        h('span', { class: 'nc-comments', title: plural(i.comments, 'comment') }, icon('comment'), String(i.comments)),
        ...labels.map((l) =>
          h(
            'span',
            { class: 'nc-label', title: l.name },
            /^[0-9a-f]{6}$/i.test(l.color) ? h('span', { class: 'nc-dot', style: `background:#${l.color}` }) : null,
            h('span', { class: 'nc-label-text' }, l.name),
          ),
        ),
        extra > 0 ? h('span', { class: 'nc-more', title: i.labels.slice(MAX_LABELS).map((l) => l.name).join(', ') }, `+${extra}`) : null,
      ),
    ),
  );
}

export function newcomerNoteText(n: NewcomerReport): string {
  const shown = n.issues;
  const clear = shown.filter((i) => i.linkedPr === 'clear').length;
  const unchecked = shown.length - clear;
  const t = n.timeline;
  const parts: string[] = [];
  if (t.skipped === 'rate_limit') {
    const left = t.remaining === null ? 'too few' : `only ${t.remaining}`;
    parts.push(`Unassigned, but not checked for open PRs: ${left} API requests left this hour.`);
  } else if (unchecked === 0) {
    parts.push(`Unassigned, and no open PR references ${shown.length === 1 ? 'it' : 'them'} (timeline checked).`);
  } else if (clear > 0) {
    parts.push(`Unassigned. ${clear} of ${shown.length} checked for open PRs.`);
  } else {
    parts.push('Unassigned, but not checked for open PRs.');
  }
  if (t.withOpenPr > 0) {
    parts.push(
      clear === 0 && t.withOpenPr === t.checked
        ? `The ${plural(t.checked, 'issue')} checked all had one and ${t.checked === 1 ? 'is' : 'are'} hidden.`
        : `Hid ${plural(t.withOpenPr, 'issue')} with an open PR.`,
    );
  }
  if (t.failed > 0) parts.push(`${plural(t.failed, 'check')} failed.`);
  parts.push(unchecked > 0 ? 'Check the comments before starting.' : 'Comments weren’t read, so skim the thread first.');
  return parts.join(' ');
}

function newcomerNote(n: NewcomerReport): HTMLElement {
  const allClear = n.issues.every((i) => i.linkedPr === 'clear');
  return h(
    'p',
    { class: 'nc-note' },
    icon(allClear ? 'check' : 'info', allClear ? 'ok' : ''),
    h('span', {}, newcomerNoteText(n), ' ', h('a', { href: NEWCOMER_DOCS_URL, target: '_blank', rel: 'noopener noreferrer' }, 'What’s checked')),
  );
}

/** "Open for newcomers" list, shown when there is at least one issue to list. */
function newcomerSection(r: RepoReport, now: number): HTMLElement | null {
  const n = r.newcomers;
  if (!n || n.status !== 'ok' || n.issues.length === 0) return null;
  const known = n.candidates - n.timeline.withOpenPr;
  const count = `${known}${n.candidatesCapped ? '+' : ''}`;
  // Checked rows first; when both kinds are shown, a divider says which rows weren't checked.
  const shown = n.issues.slice(0, NEWCOMER_LIMITS.shown);
  const clear = shown.filter((i) => i.linkedPr === 'clear');
  const unchecked = shown.filter((i) => i.linkedPr === 'unchecked');
  return h(
    'div',
    { class: 'nc', role: 'group', 'aria-label': 'Open for newcomers' },
    h(
      'div',
      { class: 'nc-head' },
      h(
        'h3',
        { class: 'nc-title' },
        'Open for newcomers',
        h(
          'span',
          { class: 'counter', title: `${count} open, unassigned issues labelled ${n.labels.join(', ')}${n.timeline.withOpenPr ? `, not counting ${n.timeline.withOpenPr} with an open PR` : ''}` },
          count,
        ),
      ),
      n.searchUrl ? h('a', { class: 'nc-all', href: n.searchUrl, title: 'All open, unassigned issues with these labels on GitHub' }, 'View all') : null,
    ),
    h(
      'ul',
      { class: 'nc-list' },
      ...clear.map((i) => newcomerRow(i, now)),
      clear.length && unchecked.length
        ? h('li', { class: 'nc-divider', title: 'These issues’ timelines were not read, so an open PR may exist' }, 'Not checked for open PRs')
        : null,
      ...unchecked.map((i) => newcomerRow(i, now)),
    ),
    newcomerNote(n),
  );
}

function pullRow(p: LinkedPull, showRepo: boolean): HTMLElement {
  const stateIcon =
    p.state === 'merged'
      ? icon('git-merge')
      : p.state === 'open'
        ? icon(p.draft ? 'git-pull-request-draft' : 'git-pull-request', p.draft ? 'draft' : 'open')
        : icon('git-pull-request', 'draft');
  const label = `${showRepo ? p.repo : ''}#${p.number}`;
  return h(
    'li',
    { class: 'pr' },
    stateIcon,
    h('a', { href: p.url, title: p.title }, p.title),
    h('span', { class: 'meta' }, label, p.author ? ` by ${p.author}` : '', p.draft ? ' · draft' : '', p.state !== 'open' ? ` · ${p.state}` : ''),
  );
}

const MAX_ROWS = 5;

export function issueBannerBody(state: LoadState<IssueReport>, actions: Actions): HTMLElement | null {
  const brand = h('span', { class: 'banner-brand' }, 'Merge odds');
  if (state.status === 'loading') return null;
  if (state.status === 'error') {
    if (state.error.kind === 'not_found') return null;
    return h('div', { class: 'banner' }, h('div', { class: 'banner-head' }, h('div', { class: 'banner-text' }, errorNotice(state.error, actions)), brand));
  }

  const r = state.data;
  const open = r.openPulls;
  const assigned = r.assignees.length > 0;
  const warn = r.state === 'open' && (open.length > 0 || assigned);

  let title: string;
  if (open.length > 0) {
    title = `${plural(open.length, 'open pull request')} already ${open.length === 1 ? 'references' : 'reference'} this issue`;
  } else if (assigned) {
    title = 'Someone is assigned to this issue';
  } else if (r.state === 'closed') {
    title = 'This issue is closed';
  } else {
    title = 'No open pull requests reference this issue';
  }

  const lines: Child[] = [];
  if (assigned) {
    lines.push(
      h(
        'div',
        {},
        'Assigned to ',
        ...r.assignees.flatMap((a, i) => [i ? ', ' : '', h('a', { href: `https://github.com/${a}` }, `@${a}`)]),
        '. Ask in the thread before starting.',
      ),
    );
  } else if (open.length > 0) {
    lines.push(h('div', {}, 'Not assigned, but check whether these are still moving before you start.'));
  } else if (r.state === 'open') {
    lines.push(h('div', { class: 'muted' }, 'Unassigned and no PR in flight. Looks free to pick up.'));
  }

  const rows = open.slice(0, MAX_ROWS).map((p) => pullRow(p, false));
  const more = open.length - rows.length;

  const footBits: Child[] = [];
  if (r.closedPulls.length) {
    footBits.push(
      'Earlier attempts: ',
      ...r.closedPulls.slice(0, 3).flatMap((p, i) => [i ? ', ' : '', h('a', { href: p.url, title: p.title }, `#${p.number}`), ` (${p.state})`]),
      r.closedPulls.length > 3 ? ` and ${r.closedPulls.length - 3} more` : '',
      '. ',
    );
  }
  if (r.elsewhere.length) {
    footBits.push(`Also referenced by ${plural(r.elsewhere.length, 'PR')} in other repositories.`);
  }

  return h(
    'div',
    { class: `banner ${warn ? 'warn' : 'ok'}`, role: 'status' },
    h(
      'div',
      { class: 'banner-head' },
      icon(warn ? 'alert' : r.state === 'closed' ? 'info' : 'check-circle'),
      h('div', { class: 'banner-text' }, h('div', { class: 'banner-title' }, title), ...lines),
      brand,
    ),
    rows.length ? h('ul', { class: 'prs' }, ...rows, more > 0 ? h('li', { class: 'pr meta' }, `+${more} more`) : null) : null,
    footBits.length ? h('div', { class: 'banner-foot' }, ...footBits) : null,
  );
}
