/**
 * Records real GitHub API responses into test/fixtures/ by running the same
 * report builders the extension uses, with a fetch wrapper that saves every
 * response. Calls are anonymous on purpose (60 requests/hour per IP), so the
 * fixtures show exactly what a user without a token sees.
 *
 *   npm run record-fixtures              # record everything below
 *   npm run record-fixtures quinn-rs/quinn
 *   npm run record-fixtures -- --newcomers   # only the newcomer fixtures
 *
 * Bodies are trimmed to the fields Merge Odds reads (see trim* in
 * src/core/reports.ts); otherwise one closed-PR page is ~2 MB.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { GitHubClient } from '../src/core/github';
import { buildIssueReportFromApi, buildRepoReport, findNewcomerIssues, trimEntry, trimPull, trimTimelineEvent } from '../src/core/reports';
import { trimIssue, trimLabel, type ApiIssue, type ApiLabel } from '../src/core/newcomers';
import type { DirEntry } from '../src/core/ai-policy';
import type { IssueSummary, TimelineEvent } from '../src/core/timeline';
import type { PullSummary } from '../src/core/types';

export interface RecordedResponse {
  status: number;
  link?: string;
  body: unknown;
}

export interface Fixture {
  recordedAt: string;
  target: string;
  responses: Record<string, RecordedResponse>;
}

const REPOS = ['quinn-rs/quinn', 'request/request', 'golang/go', 'microsoft/vscode'];
const ISSUES = ['quinn-rs/quinn#3006', 'quinn-rs/quinn#2957', 'astral-sh/ruff#28063'];
/** "Open for newcomers" fixtures: a small label set, a busy repo, and one with 700+ labels. */
const NEWCOMER_REPOS = ['quinn-rs/quinn', 'astral-sh/ruff', 'microsoft/vscode'];

function trimBody(path: string, body: unknown): unknown {
  if (typeof body === 'string') return body;
  if (/\/pulls\?/.test(path) && Array.isArray(body)) return (body as PullSummary[]).map(trimPull);
  if (/\/timeline\?/.test(path) && Array.isArray(body)) return (body as TimelineEvent[]).map(trimTimelineEvent);
  if (/\/contents\//.test(path) && Array.isArray(body)) return (body as DirEntry[]).map(trimEntry);
  if (/\/labels\?/.test(path) && Array.isArray(body)) return (body as ApiLabel[]).map(trimLabel);
  if (/\/issues\?/.test(path) && Array.isArray(body)) return (body as ApiIssue[]).map(trimIssue);
  if (/\/issues\/\d+$/.test(path) && body && typeof body === 'object') {
    const i = body as IssueSummary & { assignees?: Array<{ login: string }> };
    return {
      number: i.number,
      state: i.state,
      assignees: (i.assignees ?? []).map((a) => ({ login: a.login })),
      ...(i.pull_request ? { pull_request: {} } : {}),
    };
  }
  return body;
}

let remaining = '?';

function recordingFetch(responses: Record<string, RecordedResponse>): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const res = await fetch(url, init);
    remaining = res.headers.get('x-ratelimit-remaining') ?? remaining;
    const text = await res.text();
    const key = url.pathname + url.search;
    const isRaw = (init?.headers as Record<string, string> | undefined)?.Accept === 'application/vnd.github.raw';
    let body: unknown = text;
    if (!isRaw || !res.ok) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    const rec: RecordedResponse = { status: res.status, body: res.ok ? trimBody(key, body) : body };
    const link = res.headers.get('link');
    if (link) rec.link = link;
    responses[key] = rec;
    console.log(`  ${res.status} ${key}  (remaining ${remaining})`);
    const headers = new Headers();
    for (const h of ['link', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after']) {
      const v = res.headers.get(h);
      if (v) headers.set(h, v);
    }
    return new Response(text, { status: res.status, headers });
  };
}

function fileName(target: string): string {
  return target.replace(/[/#]/g, '__') + '.json';
}

async function save(dir: string, fixture: Fixture): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(`${dir}/${fileName(fixture.target)}`, JSON.stringify(fixture, null, 1) + '\n');
}

async function main() {
  const only = process.argv.slice(2);
  const newcomersOnly = only[0] === '--newcomers';
  if (newcomersOnly) only.shift();
  const pick = (list: string[]) => (only.length ? list.filter((t) => only.includes(t)) : list);

  for (const target of newcomersOnly ? [] : pick(REPOS)) {
    const [owner, repo] = target.split('/') as [string, string];
    const responses: Record<string, RecordedResponse> = {};
    const client = new GitHubClient({ fetch: recordingFetch(responses) });
    console.log(`repo ${target}`);
    const recordedAt = new Date().toISOString();
    const report = await buildRepoReport(client, owner, repo, { aiPolicy: true, now: Date.parse(recordedAt) });
    await save('test/fixtures/repos', { recordedAt, target, responses });
    const s = report.stats;
    console.log(
      `  -> outside ${s.outside.merged}/${s.outside.closed}, insiders ${s.insider.merged}/${s.insider.closed}, ` +
        `median ${s.medianDaysToMergeOutside?.toFixed(1)}d, open ${report.openPulls}, last merge ${s.lastMergedAt}, ` +
        `verdict "${report.verdict.label}", ai ${report.aiPolicy.status}`,
    );
  }

  for (const target of newcomersOnly ? [] : pick(ISSUES)) {
    const m = /^([^/]+)\/([^#]+)#(\d+)$/.exec(target)!;
    const responses: Record<string, RecordedResponse> = {};
    const client = new GitHubClient({ fetch: recordingFetch(responses) });
    console.log(`issue ${target}`);
    const recordedAt = new Date().toISOString();
    const report = await buildIssueReportFromApi(client, m[1]!, m[2]!, Number(m[3]));
    await save('test/fixtures/issues', { recordedAt, target, responses });
    console.log(
      `  -> open PRs ${report.openPulls.map((p) => p.number).join(',') || 'none'}, closed ${report.closedPulls.length}, ` +
        `elsewhere ${report.elsewhere.length}, assignees ${report.assignees.join(',') || 'none'}`,
    );
  }
  for (const target of pick(NEWCOMER_REPOS)) {
    const [owner, repo] = target.split('/') as [string, string];
    const responses: Record<string, RecordedResponse> = {};
    const client = new GitHubClient({ fetch: recordingFetch(responses) });
    console.log(`newcomers ${target}`);
    const recordedAt = new Date().toISOString();
    // Always read the timelines so the fixture has them, whatever quota is left.
    const report = await findNewcomerIssues(client, owner, repo, { timelineMinRemaining: 0 });
    await save('test/fixtures/newcomers', { recordedAt, target, responses });
    console.log(
      `  -> labels ${report.labels.join(', ') || 'none'}${report.labelsComplete ? '' : ' (probed)'}, ` +
        `candidates ${report.candidates}${report.candidatesCapped ? '+' : ''}, checked ${report.timeline.checked}, ` +
        `open PR ${report.timeline.withOpenPr}, shown ${report.issues.map((i) => `#${i.number}:${i.linkedPr}`).join(' ')}`,
    );
  }
  console.log(`Anonymous requests left this hour: ${remaining}`);
}

await main();
