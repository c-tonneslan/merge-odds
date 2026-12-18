import { findAiPolicy, pickPolicyFiles, SEARCH_DIRS, type DirEntry } from './ai-policy';
import { GitHubError, type GitHubClient } from './github';
import { computeMergeStats, countFromPerPageOne } from './metrics';
import { buildIssueReport, type IssueSummary, type TimelineEvent } from './timeline';
import type { AiPolicyResult, IssueReport, PullSummary, RepoReport } from './types';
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

export interface RepoReportOptions {
  aiPolicy: boolean;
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

  // The closed-PR list is the one request we cannot do without; let its error propagate.
  const closed = await closedReq;
  const [open, aiPolicy] = await Promise.all([openReq, policyReq]);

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
