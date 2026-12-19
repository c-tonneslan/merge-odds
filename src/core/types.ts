/**
 * Shapes shared by the background worker, the content script and the tests.
 * GitHub API shapes are trimmed to the fields Merge Odds actually reads.
 */

export type AuthorAssociation =
  | 'OWNER'
  | 'MEMBER'
  | 'COLLABORATOR'
  | 'CONTRIBUTOR'
  | 'FIRST_TIME_CONTRIBUTOR'
  | 'FIRST_TIMER'
  | 'MANNEQUIN'
  | 'NONE';

/** The subset of a `GET /repos/{o}/{r}/pulls` item that the metrics use. */
export interface PullSummary {
  number: number;
  user: { login: string; type?: string } | null;
  author_association: AuthorAssociation | string;
  created_at: string;
  closed_at: string | null;
  merged_at: string | null;
  draft?: boolean;
  /** Source branch's repo; null when the fork was deleted. Used to spot same-repo branches. */
  head?: { repo: { full_name: string } | null } | null;
  base?: { repo: { full_name: string } | null } | null;
}

export interface GroupStats {
  /** Closed PRs in the sample from this group. */
  closed: number;
  /** How many of those were merged. */
  merged: number;
  /** merged / closed, or null when closed is 0. */
  rate: number | null;
  /** Distinct authors behind `closed`. */
  authors: number;
}

export interface MergeStats {
  /** Closed PRs that were classified (bots and unknown associations excluded). */
  sampleSize: number;
  /** Raw number of closed PRs the API returned. */
  fetched: number;
  botsExcluded: number;
  /**
   * PRs GitHub labelled as outside that Merge Odds counts as insider:
   * opened from a branch in the repo itself, or by an author with
   * CORE_MERGE_THRESHOLD+ merged PRs in the sample.
   */
  reclassified: { sameRepoBranch: number; frequentMerger: number };
  outside: GroupStats;
  insider: GroupStats;
  /** Median days from open to merge for merged outside PRs. */
  medianDaysToMergeOutside: number | null;
  /** Most recent merged_at in the sample (including bot PRs). */
  lastMergedAt: string | null;
  /** Most recent closed_at in the sample (including bot PRs). */
  lastClosedAt: string | null;
  /** created_at of the oldest PR in the sample: where the window starts. */
  windowStart: string | null;
}

export type VerdictKind = 'good' | 'fair' | 'long-shot' | 'dormant' | 'insufficient';

export interface Verdict {
  kind: VerdictKind;
  label: string;
  /** One sentence explaining the label. */
  summary: string;
}

export interface AiPolicyMatch {
  /** Repo-relative path, e.g. `.github/CONTRIBUTING.md`. */
  path: string;
  /** 1-based line of the excerpt in that file. */
  line: number;
  /** Section heading the match sits under, if the match came from a heading. */
  heading: string | null;
  /** Cleaned-up paragraph containing the match, truncated. */
  excerpt: string;
  /** Link to the line on github.com. */
  url: string;
}

export type AiPolicyResult =
  | { status: 'found'; match: AiPolicyMatch }
  | { status: 'none'; checked: string[] }
  | { status: 'disabled' }
  | { status: 'unavailable'; reason: string };

export interface RepoReport {
  owner: string;
  repo: string;
  stats: MergeStats;
  /** Open PR count, or null if the count request failed. */
  openPulls: number | null;
  /** true when lastMergedAt is older than the dormancy threshold (or missing). */
  dormant: boolean;
  verdict: Verdict;
  aiPolicy: AiPolicyResult;
  /** "Open for newcomers" section. */
  newcomers: NewcomerResult;
}

export interface IssueLabel {
  name: string;
  /** Hex color without '#', as the API returns it. */
  color: string;
}

/**
 * Whether an issue's timeline was read to look for an open pull request that
 * references it. Issues with such a PR are dropped, so a shown issue is
 * either `clear` (checked, none found) or `unchecked`.
 */
export type LinkedPrCheck = 'clear' | 'unchecked';

export interface NewcomerIssue {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  comments: number;
  /** Newcomer labels first, then the rest, as spelled in the repo. */
  labels: IssueLabel[];
  linkedPr: LinkedPrCheck;
}

export interface NewcomerReport {
  status: 'ok';
  /** Repo labels Merge Odds treated as newcomer labels, highest priority first. */
  labels: string[];
  /**
   * false when the repo has more labels than Merge Odds lists; then only the
   * GitHub default names ("good first issue", "help wanted") were probed.
   */
  labelsComplete: boolean;
  /** Open, unassigned issues (not PRs) carrying one of `labels`, de-duplicated. */
  candidates: number;
  /** A label query returned a full page, so there may be more candidates. */
  candidatesCapped: boolean;
  /** Up to 5 issues to show, best first. */
  issues: NewcomerIssue[];
  timeline: {
    /** Issues whose timeline was read. */
    checked: number;
    /** Of those, how many had an open PR referencing them (hidden). */
    withOpenPr: number;
    /** Timeline requests that failed; those issues stay `unchecked`. */
    failed: number;
    /** Why no timelines were read, if none were. */
    skipped: 'rate_limit' | null;
    /** x-ratelimit-remaining seen before the check, if known. */
    remaining: number | null;
  };
  /** github.com issue search for the same labels, or null when no labels matched. */
  searchUrl: string | null;
}

export type NewcomerResult = NewcomerReport | { status: 'disabled' } | { status: 'unavailable'; reason: string };

export type LinkedPullState = 'open' | 'closed' | 'merged';

export interface LinkedPull {
  repo: string;
  number: number;
  title: string;
  url: string;
  state: LinkedPullState;
  draft: boolean;
  author: string | null;
  /** When the cross-reference happened. */
  referencedAt: string | null;
}

export interface IssueReport {
  owner: string;
  repo: string;
  number: number;
  state: 'open' | 'closed';
  assignees: string[];
  /** Open PRs in the same repository that reference this issue. */
  openPulls: LinkedPull[];
  /** Closed or merged PRs in the same repository that reference this issue. */
  closedPulls: LinkedPull[];
  /** PRs in other repositories (forks, downstream projects) that reference it. */
  elsewhere: LinkedPull[];
}
