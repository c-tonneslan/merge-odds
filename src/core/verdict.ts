import type { MergeStats, Verdict } from './types';

/**
 * Every threshold the verdict uses. These are documented in the README; keep
 * the two in sync.
 */
export const THRESHOLDS = {
  /** No merged PR for this many days means "Likely dormant". */
  dormantDays: 180,
  /** Fewer closed outside PRs than this and we refuse to guess. */
  minOutsideSample: 5,
  /** Outside merge rate at or above this is a "Good bet". */
  goodRate: 0.5,
  /** Outside merge rate at or above this (and below goodRate) is "Worth a shot". */
  fairRate: 0.2,
  /** A median wait longer than this many days is called out as slow. */
  slowMedianDays: 30,
} as const;

const DAY_MS = 86_400_000;

export const VERDICT_LABELS: Record<Verdict['kind'], string> = {
  good: 'Good bet',
  fair: 'Worth a shot',
  'long-shot': 'Long shot',
  dormant: 'Likely dormant',
  insufficient: 'Not enough data',
};

export function daysSince(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return (now - ms) / DAY_MS;
}

/** True when the newest merge in the sample is older than the threshold, or there is none. */
export function isDormant(stats: MergeStats, now: number): boolean {
  const age = daysSince(stats.lastMergedAt, now);
  return age === null || age > THRESHOLDS.dormantDays;
}

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function make(kind: Verdict['kind'], summary: string): Verdict {
  return { kind, label: VERDICT_LABELS[kind], summary };
}

/**
 * Turn merge stats into a one-line verdict. The order of the checks matters:
 * dormancy beats everything, then sample size, then merge rate.
 */
export function computeVerdict(stats: MergeStats, now: number): Verdict {
  if (stats.fetched === 0) {
    return make('insufficient', 'No closed pull requests to learn from yet.');
  }

  const sinceMerge = daysSince(stats.lastMergedAt, now);
  if (sinceMerge === null) {
    // Nothing in the sample was merged. Either the project is dead, or it
    // closes GitHub PRs and lands changes elsewhere (Gerrit, mailing lists).
    const sinceClose = daysSince(stats.lastClosedAt, now);
    if (sinceClose !== null && sinceClose <= THRESHOLDS.dormantDays) {
      return make(
        'long-shot',
        `None of the last ${stats.fetched} closed PRs were merged here. Changes may land outside GitHub.`,
      );
    }
    return make('dormant', 'No merged pull requests in the sample.');
  }
  if (sinceMerge > THRESHOLDS.dormantDays) {
    return make('dormant', `Nothing merged in ${Math.floor(sinceMerge)} days.`);
  }

  const { outside } = stats;
  if (outside.closed < THRESHOLDS.minOutsideSample || outside.rate === null) {
    return make(
      'insufficient',
      outside.closed === 0
        ? `No outside contributions in the last ${stats.sampleSize} PRs, so there is nothing to compare. The team writes nearly everything.`
        : `Only ${outside.closed} of the last ${stats.sampleSize} PRs came from outside the team.`,
    );
  }

  const median = stats.medianDaysToMergeOutside;
  const slow = median !== null && median > THRESHOLDS.slowMedianDays;
  const rateText = `${pct(outside.rate)} of outside PRs get merged`;

  if (outside.rate >= THRESHOLDS.goodRate) {
    return make('good', slow ? `${rateText}, but reviews are slow.` : `${rateText}.`);
  }
  if (outside.rate >= THRESHOLDS.fairRate) {
    return make('fair', slow ? `${rateText}, and reviews are slow.` : `${rateText}.`);
  }
  return make('long-shot', `Only ${pct(outside.rate)} of outside PRs get merged.`);
}
