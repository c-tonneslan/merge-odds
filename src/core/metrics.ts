import type { GroupStats, MergeStats, PullSummary } from './types';

/** Associations that mean "not part of the team". */
export const OUTSIDE_ASSOCIATIONS: ReadonlySet<string> = new Set([
  'NONE',
  'FIRST_TIME_CONTRIBUTOR',
  'FIRST_TIMER',
  'CONTRIBUTOR',
]);

/** Associations that mean "has write access or is in the owning org". */
export const INSIDER_ASSOCIATIONS: ReadonlySet<string> = new Set(['MEMBER', 'OWNER', 'COLLABORATOR']);

export type AuthorGroup = 'outside' | 'insider' | 'bot' | 'other';

const DAY_MS = 86_400_000;

export function isBot(pr: PullSummary): boolean {
  const user = pr.user;
  if (!user) return false;
  return user.type === 'Bot' || user.login.endsWith('[bot]');
}

export function classifyAuthor(pr: PullSummary): AuthorGroup {
  if (isBot(pr)) return 'bot';
  if (OUTSIDE_ASSOCIATIONS.has(pr.author_association)) return 'outside';
  if (INSIDER_ASSOCIATIONS.has(pr.author_association)) return 'insider';
  // MANNEQUIN (imported placeholder users) and anything GitHub adds later.
  return 'other';
}

/**
 * An author with at least this many merged PRs in the sample is treated as part
 * of the team, whatever their `author_association` says. Regulars merge at
 * insider rates; a newcomer's odds are what the outside number should answer.
 */
export const CORE_MERGE_THRESHOLD = 3;

/**
 * True when the PR was opened from a branch in the repository itself rather
 * than from a fork. Pushing a branch there needs write access, so the author is
 * on the team even when GitHub labels them CONTRIBUTOR (private org members look
 * like that to anyone outside the org). Unknown head/base means "assume fork".
 */
export function isSameRepoBranch(pr: PullSummary): boolean {
  const head = pr.head?.repo?.full_name;
  const base = pr.base?.repo?.full_name;
  return !!head && !!base && head.toLowerCase() === base.toLowerCase();
}

function mergeCountsByAuthor(prs: readonly PullSummary[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const p of prs) {
    if (!p.user || p.merged_at === null) continue;
    counts.set(p.user.login, (counts.get(p.user.login) ?? 0) + 1);
  }
  return counts;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function latest(values: Iterable<string | null | undefined>): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const v of values) {
    if (!v) continue;
    const ms = Date.parse(v);
    if (Number.isFinite(ms) && ms > bestMs) {
      bestMs = ms;
      best = v;
    }
  }
  return best;
}

function earliest(values: Iterable<string | null | undefined>): string | null {
  let best: string | null = null;
  let bestMs = Infinity;
  for (const v of values) {
    if (!v) continue;
    const ms = Date.parse(v);
    if (Number.isFinite(ms) && ms < bestMs) {
      bestMs = ms;
      best = v;
    }
  }
  return best;
}

function groupStats(prs: readonly PullSummary[]): GroupStats {
  const merged = prs.filter((p) => p.merged_at !== null).length;
  const authors = new Set(prs.map((p) => p.user?.login ?? '(ghost)')).size;
  return {
    closed: prs.length,
    merged,
    rate: prs.length === 0 ? null : merged / prs.length,
    authors,
  };
}

/** Days between two ISO timestamps. */
export function daysBetween(fromIso: string, toIso: string): number {
  return (Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS;
}

/**
 * Compute merge metrics from a page of closed pull requests
 * (`GET /repos/{o}/{r}/pulls?state=closed&per_page=100`).
 *
 * Open PRs in the input are ignored, so callers can pass mixed lists safely.
 */
export function computeMergeStats(pulls: readonly PullSummary[]): MergeStats {
  const closed = pulls.filter((p) => p.closed_at !== null || p.merged_at !== null);
  const outside: PullSummary[] = [];
  const insider: PullSummary[] = [];
  let bots = 0;
  const reclassified = { sameRepoBranch: 0, frequentMerger: 0 };
  const merges = mergeCountsByAuthor(closed.filter((p) => !isBot(p)));

  for (const pr of closed) {
    switch (classifyAuthor(pr)) {
      case 'outside':
        if (isSameRepoBranch(pr)) {
          reclassified.sameRepoBranch++;
          insider.push(pr);
        } else if ((merges.get(pr.user?.login ?? '') ?? 0) >= CORE_MERGE_THRESHOLD) {
          reclassified.frequentMerger++;
          insider.push(pr);
        } else {
          outside.push(pr);
        }
        break;
      case 'insider':
        insider.push(pr);
        break;
      case 'bot':
        bots++;
        break;
      case 'other':
        break;
    }
  }

  const outsideMergeDays = outside
    .filter((p) => p.merged_at !== null)
    .map((p) => daysBetween(p.created_at, p.merged_at!))
    .filter((d) => Number.isFinite(d) && d >= 0);

  return {
    sampleSize: outside.length + insider.length,
    fetched: pulls.length,
    botsExcluded: bots,
    reclassified,
    outside: groupStats(outside),
    insider: groupStats(insider),
    medianDaysToMergeOutside: median(outsideMergeDays),
    lastMergedAt: latest(closed.map((p) => p.merged_at)),
    lastClosedAt: latest(closed.map((p) => p.closed_at)),
    windowStart: earliest(closed.map((p) => p.created_at)),
  };
}

/**
 * Parse the `last` page number out of a GitHub `Link` header.
 * With `per_page=1` that page number is the total item count.
 */
export function lastPageFromLink(link: string | null | undefined): number | null {
  if (!link) return null;
  for (const part of link.split(',')) {
    const m = /<([^>]+)>\s*;\s*rel="last"/.exec(part.trim());
    if (!m) continue;
    try {
      const page = new URL(m[1]!).searchParams.get('page');
      const n = page ? Number.parseInt(page, 10) : NaN;
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Total item count for a `per_page=1` list request: the last page number when
 * paginated, otherwise the length of the single page.
 */
export function countFromPerPageOne(link: string | null | undefined, pageLength: number): number {
  return lastPageFromLink(link) ?? pageLength;
}
