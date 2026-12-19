import { findAiPolicy, pickPolicyFiles, SEARCH_DIRS, type DirEntry } from './ai-policy';
import { GitHubError, type GitHubClient } from './github';
import { computeMergeStats, countFromPerPageOne } from './metrics';
import {
  collectCandidates,
  DEFAULT_PROBES,
  hasNextPage,
  hasOpenPull,
  issueSearchUrl,
  labelPriority,
  NEWCOMER_LIMITS,
  normalizeLabel,
  pickNewcomerLabels,
  pickShown,
  trimLabel,
  type ApiIssue,
  type ApiLabel,
  type CheckOutcome,
} from './newcomers';
import { buildIssueReport, type IssueSummary, type TimelineEvent } from './timeline';
import type { AiPolicyResult, IssueReport, NewcomerReport, NewcomerResult, PullSummary, RepoReport } from './types';
import { computeVerdict, isDormant } from './verdict';

const enc = encodeURIComponent;

export function repoPath(owner: string, repo: string): string {
  return `/repos/${enc(owner)}/${enc(repo)}`;
}

/** Keep only the fields the metrics read; the API returns ~20 KB per PR. */
export function trimPull(p: PullSummary): PullSummary {
  return {
    number: p.number,
    user: p.user ? { login: p.user.login, type: p.user.type } : null,
    author_association: p.author_association,
    created_at: p.created_at,
    closed_at: p.closed_at,
    merged_at: p.merged_at,
    draft: p.draft,
    head: p.head ? { repo: p.head.repo ? { full_name: p.head.repo.full_name } : null } : null,
    base: p.base ? { repo: p.base.repo ? { full_name: p.base.repo.full_name } : null } : null,
  };
}

export function trimEntry(e: DirEntry): DirEntry {
  return { name: e.name, path: e.path, type: e.type, html_url: e.html_url ?? null };
}

/** Timeline events shrunk to what extractLinkedPulls reads. */
export function trimTimelineEvent(ev: TimelineEvent): TimelineEvent {
  if (ev.event !== 'cross-referenced') return { event: ev.event, created_at: ev.created_at };
  const i = ev.source?.issue;
  return {
    event: ev.event,
    created_at: ev.created_at,
    source: {
      type: ev.source?.type,
      issue: i && {
        number: i.number,
        title: i.title,
        html_url: i.html_url,
        state: i.state,
        draft: i.draft,
        user: i.user ? { login: i.user.login } : null,
        repository: i.repository ? { full_name: i.repository.full_name } : null,
        repository_url: i.repository_url,
        pull_request: i.pull_request
          ? { merged_at: i.pull_request.merged_at ?? null, html_url: i.pull_request.html_url }
          : null,
      },
    },
  };
}

async function listDir(client: GitHubClient, owner: string, repo: string, dir: string): Promise<DirEntry[]> {
  try {
    const path = `${repoPath(owner, repo)}/contents/${dir.split('/').map(enc).join('/')}`;
    const { data } = await client.request<DirEntry[] | DirEntry>(path);
    return Array.isArray(data) ? data.map(trimEntry) : [];
  } catch (err) {
    if (err instanceof GitHubError && err.kind === 'not_found') return [];
    throw err;
  }
}

/**
 * Look for an AI policy in the repo's contribution docs. Costs one request
 * for the root listing, one per existing .github/ or docs/ directory, and one
 * per candidate file (at most three).
 */
export async function findRepoAiPolicy(client: GitHubClient, owner: string, repo: string): Promise<AiPolicyResult> {
  const root = await listDir(client, owner, repo, '');
  const subdirs = SEARCH_DIRS.filter((d) => d !== '').filter((d) =>
    root.some((e) => e.type === 'dir' && e.name.toLowerCase() === d),
  );
  const nested = await Promise.all(
    subdirs.map((d) => {
      const actual = root.find((e) => e.type === 'dir' && e.name.toLowerCase() === d)!.name;
      return listDir(client, owner, repo, actual);
    }),
  );
  const candidates = pickPolicyFiles([...root, ...nested.flat()]);
  const checked: string[] = [];

  for (const file of candidates) {
    let text: string;
    try {
      const path = `${repoPath(owner, repo)}/contents/${file.path.split('/').map(enc).join('/')}`;
      ({ data: text } = await client.request<string>(path, { accept: 'raw' }));
    } catch (err) {
      if (err instanceof GitHubError && err.kind === 'not_found') continue;
      throw err;
    }
    checked.push(file.path);
    const match = findAiPolicy(text, { owner, repo, path: file.path, htmlUrl: file.html_url });
    if (match) return { status: 'found', match };
  }
  return { status: 'none', checked };
}

export interface NewcomerOptions {
  /** Override NEWCOMER_LIMITS.timelineMinRemaining (the fixture recorder passes 0). */
  timelineMinRemaining?: number;
}

function remainingFrom(headers: Headers): number | null {
  const v = headers.get('x-ratelimit-remaining');
  return v !== null && /^\d+$/.test(v) ? Number(v) : null;
}

/**
 * Find open, unassigned issues labelled for newcomers, and check the newest
 * few for an open PR that references them. Costs one request per page of
 * labels (at most 2), one per label queried (at most 4), and, only when at
 * least NEWCOMER_LIMITS.timelineMinRemaining requests are left, one timeline
 * request per checked issue (at most 5).
 */
export async function findNewcomerIssues(
  client: GitHubClient,
  owner: string,
  repo: string,
  opts: NewcomerOptions = {},
): Promise<NewcomerReport> {
  const base = repoPath(owner, repo);
  const L = NEWCOMER_LIMITS;

  // 1. Discover which labels this repo actually uses.
  const repoLabels: ApiLabel[] = [];
  let labelsComplete = true;
  for (let page = 1; ; page++) {
    const res = await client.request<ApiLabel[]>(`${base}/labels?per_page=100${page > 1 ? `&page=${page}` : ''}`);
    repoLabels.push(...res.data.map(trimLabel));
    if (!hasNextPage(res.headers.get('link'))) break;
    if (page >= L.labelPages) {
      labelsComplete = false;
      break;
    }
  }
  const matched = pickNewcomerLabels(repoLabels);
  const queries = [...matched];
  if (!labelsComplete) {
    // Too many labels to list them all; ask for GitHub's defaults by name (the filter ignores case).
    for (const probe of DEFAULT_PROBES) {
      if (!queries.some((q) => normalizeLabel(q) === normalizeLabel(probe))) queries.push(probe);
    }
  }
  const toQuery = queries
    .filter((q) => !q.includes(',')) // the labels parameter is comma-separated
    .sort((a, b) => labelPriority(a) - labelPriority(b))
    .slice(0, L.labelQueries);

  // 2. One query per label: the API ANDs multiple labels, so they can't be combined.
  const responses = await Promise.all(
    toQuery.map((name) =>
      client.request<ApiIssue[]>(
        `${base}/issues?labels=${enc(name)}&state=open&assignee=none&sort=created&direction=desc&per_page=${L.issuesPerLabel}`,
      ),
    ),
  );
  let remaining: number | null = null;
  for (const r of responses) {
    const v = remainingFrom(r.headers);
    if (v !== null) remaining = remaining === null ? v : Math.min(remaining, v);
  }

  // Labels as spelled in the repo. A probe only counts as found if it returned issues.
  const found = new Map<string, string>(matched.map((m) => [normalizeLabel(m), m]));
  responses.forEach((r, i) => {
    const key = normalizeLabel(toQuery[i]!);
    if (found.has(key)) return;
    for (const issue of r.data) {
      const hit = issue.labels.map((l) => (typeof l === 'string' ? l : l.name)).find((n) => normalizeLabel(n) === key);
      if (hit) {
        found.set(key, hit);
        break;
      }
    }
  });
  const labels = [...found.values()].sort((a, b) => labelPriority(a) - labelPriority(b));

  const candidates = collectCandidates(responses.map((r) => r.data));
  const candidatesCapped = responses.some((r) => r.data.length >= L.issuesPerLabel);

  // 3. Read the timelines of the first few candidates, if the budget allows.
  const minRemaining = opts.timelineMinRemaining ?? L.timelineMinRemaining;
  const toCheck = candidates.slice(0, L.timelineChecks);
  const outcomes = new Map<number, CheckOutcome>();
  let skipped: 'rate_limit' | null = null;
  let failed = 0;
  if (toCheck.length > 0) {
    if (minRemaining > 0 && (remaining === null || remaining < minRemaining)) {
      skipped = 'rate_limit';
    } else {
      await Promise.all(
        toCheck.map(async (c) => {
          try {
            const { data } = await client.request<TimelineEvent[]>(`${base}/issues/${c.number}/timeline?per_page=100`);
            outcomes.set(c.number, hasOpenPull(data, owner, repo) ? 'open-pr' : 'clear');
          } catch {
            failed++;
            outcomes.set(c.number, 'unchecked');
          }
        }),
      );
    }
  }
  const checked = [...outcomes.values()].filter((o) => o !== 'unchecked').length;
  const withOpenPr = [...outcomes.values()].filter((o) => o === 'open-pr').length;

  return {
    status: 'ok',
    labels,
    labelsComplete,
    candidates: candidates.length,
    candidatesCapped,
    issues: pickShown(candidates, outcomes),
    timeline: { checked, withOpenPr, failed, skipped, remaining },
    searchUrl: issueSearchUrl(owner, repo, labels),
  };
}

export interface RepoReportOptions {
  aiPolicy: boolean;
  /** "Open for newcomers" section; off unless asked for. */
  newcomers?: boolean;
  newcomerOptions?: NewcomerOptions;
  now?: number;
}

export async function buildRepoReport(
  client: GitHubClient,
  owner: string,
  repo: string,
  opts: RepoReportOptions,
): Promise<RepoReport> {
  const base = repoPath(owner, repo);
  const closedReq = client.request<PullSummary[]>(`${base}/pulls?state=closed&per_page=100`);
  // The backlog count is nice to have; a failure here shows "–" rather than an error.
  const openReq = client.request<unknown[]>(`${base}/pulls?state=open&per_page=1`).catch(() => null);
  const policyReq: Promise<AiPolicyResult> = opts.aiPolicy
    ? findRepoAiPolicy(client, owner, repo).catch((err: unknown) => ({
        status: 'unavailable' as const,
        reason: err instanceof Error ? err.message : String(err),
      }))
    : Promise.resolve({ status: 'disabled' as const });
  const newcomersReq: Promise<NewcomerResult> = opts.newcomers
    ? findNewcomerIssues(client, owner, repo, opts.newcomerOptions).catch((err: unknown) => ({
        status: 'unavailable' as const,
        reason: err instanceof Error ? err.message : String(err),
      }))
    : Promise.resolve({ status: 'disabled' as const });

  // The closed-PR list is the one request we cannot do without; let its error propagate.
  const closed = await closedReq;
  const [open, aiPolicy, newcomers] = await Promise.all([openReq, policyReq, newcomersReq]);

  const now = opts.now ?? Date.now();
  const stats = computeMergeStats(closed.data.map(trimPull));
  return {
    owner,
    repo,
    stats,
    openPulls: open ? countFromPerPageOne(open.headers.get('link'), open.data.length) : null,
    dormant: isDormant(stats, now),
    verdict: computeVerdict(stats, now),
    aiPolicy,
    newcomers,
  };
}

/** Timeline pages fetched at most; 300 events covers all but the longest threads. */
export const MAX_TIMELINE_PAGES = 3;

export async function buildIssueReportFromApi(
  client: GitHubClient,
  owner: string,
  repo: string,
  number: number,
): Promise<IssueReport> {
  const base = `${repoPath(owner, repo)}/issues/${number}`;
  const timelinePage = (page: number) =>
    client.request<TimelineEvent[]>(`${base}/timeline?per_page=100&page=${page}`).then((r) => r.data);

  const [{ data: issue }, first] = await Promise.all([client.request<IssueSummary>(base), timelinePage(1)]);
  const events: TimelineEvent[] = [...first];
  let last = first;
  for (let page = 2; page <= MAX_TIMELINE_PAGES && last.length === 100; page++) {
    last = await timelinePage(page);
    events.push(...last);
  }
  return buildIssueReport(owner, repo, issue, events);
}
