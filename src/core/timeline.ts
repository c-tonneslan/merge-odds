import type { IssueReport, LinkedPull, LinkedPullState } from './types';

/** The parts of a timeline event Merge Odds reads. Everything is optional because event shapes vary. */
export interface TimelineEvent {
  event?: string;
  created_at?: string;
  source?: {
    type?: string;
    issue?: {
      number?: number;
      title?: string;
      html_url?: string;
      state?: string;
      draft?: boolean;
      user?: { login?: string } | null;
      repository?: { full_name?: string } | null;
      repository_url?: string;
      pull_request?: { merged_at?: string | null; html_url?: string } | null;
    };
  };
}

export interface IssueSummary {
  number: number;
  state: string;
  assignees?: Array<{ login: string }> | null;
  assignee?: { login: string } | null;
  pull_request?: unknown;
}

function repoFromIssue(issue: NonNullable<NonNullable<TimelineEvent['source']>['issue']>): string | null {
  if (issue.repository?.full_name) return issue.repository.full_name;
  const m = /\/repos\/([^/]+\/[^/]+)$/.exec(issue.repository_url ?? '');
  if (m) return m[1]!;
  const h = /github\.com\/([^/]+\/[^/]+)\/(?:pull|issues)\//.exec(issue.html_url ?? '');
  return h ? h[1]! : null;
}

/**
 * Extract the pull requests that cross-reference an issue from its timeline
 * (`GET /repos/{o}/{r}/issues/{n}/timeline`). Issues that reference it are
 * ignored, and a PR that references the issue several times is listed once.
 */
export function extractLinkedPulls(events: readonly TimelineEvent[]): LinkedPull[] {
  const byKey = new Map<string, LinkedPull>();
  for (const ev of events) {
    if (ev.event !== 'cross-referenced') continue;
    const issue = ev.source?.issue;
    if (!issue?.pull_request || typeof issue.number !== 'number') continue;
    const repo = repoFromIssue(issue);
    if (!repo) continue;

    let state: LinkedPullState;
    if (issue.pull_request.merged_at) state = 'merged';
    else if (issue.state === 'open') state = 'open';
    else state = 'closed';

    const pull: LinkedPull = {
      repo,
      number: issue.number,
      title: issue.title ?? `#${issue.number}`,
      url: issue.html_url ?? issue.pull_request.html_url ?? `https://github.com/${repo}/pull/${issue.number}`,
      state,
      draft: issue.draft === true,
      author: issue.user?.login ?? null,
      referencedAt: ev.created_at ?? null,
    };
    // Later events carry fresher state; keep the most recent one.
    byKey.set(`${repo.toLowerCase()}#${issue.number}`, pull);
  }
  return [...byKey.values()];
}

/** Build the banner data for an issue page from the issue and its timeline. */
export function buildIssueReport(
  owner: string,
  repo: string,
  issue: IssueSummary,
  events: readonly TimelineEvent[],
): IssueReport {
  const full = `${owner}/${repo}`.toLowerCase();
  const pulls = extractLinkedPulls(events);
  const same = pulls.filter((p) => p.repo.toLowerCase() === full);
  const byRecent = (a: LinkedPull, b: LinkedPull) => (b.referencedAt ?? '').localeCompare(a.referencedAt ?? '');

  const assignees = issue.assignees?.map((a) => a.login) ?? (issue.assignee ? [issue.assignee.login] : []);

  return {
    owner,
    repo,
    number: issue.number,
    state: issue.state === 'closed' ? 'closed' : 'open',
    assignees,
    openPulls: same.filter((p) => p.state === 'open').sort(byRecent),
    closedPulls: same.filter((p) => p.state !== 'open').sort(byRecent),
    elsewhere: pulls.filter((p) => p.repo.toLowerCase() !== full).sort(byRecent),
  };
}
