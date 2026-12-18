import { describe, expect, it } from 'vitest';
import { computeMergeStats } from '../src/core/metrics';
import type { MergeStats } from '../src/core/types';
import { computeVerdict, isDormant, THRESHOLDS } from '../src/core/verdict';
import { closedPulls, DAY, loadFixture } from './helpers';

const NOW = Date.parse('2026-12-18T00:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * DAY).toISOString();

function stats(over: Partial<MergeStats> & { outsideClosed?: number; outsideMerged?: number } = {}): MergeStats {
  const closed = over.outsideClosed ?? 20;
  const merged = over.outsideMerged ?? 10;
  return {
    sampleSize: closed + 10,
    fetched: 100,
    botsExcluded: 0,
    reclassified: { sameRepoBranch: 0, frequentMerger: 0 },
    outside: { closed, merged, rate: closed ? merged / closed : null, authors: closed },
    insider: { closed: 10, merged: 10, rate: 1, authors: 3 },
    medianDaysToMergeOutside: 3,
    lastMergedAt: daysAgo(2),
    lastClosedAt: daysAgo(1),
    windowStart: daysAgo(90),
    ...over,
  };
}

describe('computeVerdict on recorded repos', () => {
  const at = (name: string) => {
    const fx = loadFixture('repos', name);
    return computeVerdict(computeMergeStats(closedPulls(fx)), Date.parse(fx.recordedAt));
  };

  it('microsoft/vscode has too few real outside PRs to judge', () => {
    expect(at('microsoft__vscode')).toMatchObject({
      kind: 'insufficient',
      summary: 'Only 3 of the last 100 PRs came from outside the team.',
    });
  });

  it('quinn-rs/quinn is a good bet', () => {
    expect(at('quinn-rs__quinn')).toMatchObject({ kind: 'good', label: 'Good bet', summary: '81% of outside PRs get merged.' });
  });

  it('request/request is likely dormant', () => {
    expect(at('request__request')).toMatchObject({ kind: 'dormant', label: 'Likely dormant' });
  });

  it('golang/go is a long shot because nothing merges on GitHub', () => {
    const v = at('golang__go');
    expect(v).toMatchObject({ kind: 'long-shot', label: 'Long shot' });
    expect(v.summary).toMatch(/None of the last 100 closed PRs were merged here/);
  });
});

describe('computeVerdict thresholds', () => {
  it('uses the documented thresholds', () => {
    expect(THRESHOLDS).toEqual({ dormantDays: 180, minOutsideSample: 5, goodRate: 0.5, fairRate: 0.2, slowMedianDays: 30 });
  });

  it('good at exactly 50%, fair just below', () => {
    expect(computeVerdict(stats({ outsideClosed: 20, outsideMerged: 10 }), NOW).kind).toBe('good');
    expect(computeVerdict(stats({ outsideClosed: 20, outsideMerged: 9 }), NOW).kind).toBe('fair');
  });

  it('fair at exactly 20%, long shot just below', () => {
    expect(computeVerdict(stats({ outsideClosed: 20, outsideMerged: 4 }), NOW)).toMatchObject({ kind: 'fair', label: 'Worth a shot' });
    expect(computeVerdict(stats({ outsideClosed: 20, outsideMerged: 3 }), NOW)).toMatchObject({
      kind: 'long-shot',
      summary: 'Only 15% of outside PRs get merged.',
    });
  });

  it('calls out slow reviews without changing the label', () => {
    const v = computeVerdict(stats({ outsideClosed: 10, outsideMerged: 9, medianDaysToMergeOutside: 45 }), NOW);
    expect(v).toMatchObject({ kind: 'good', summary: '90% of outside PRs get merged, but reviews are slow.' });
  });

  it('needs at least 5 outside PRs', () => {
    expect(computeVerdict(stats({ outsideClosed: 4, outsideMerged: 4 }), NOW)).toMatchObject({
      kind: 'insufficient',
      summary: 'Only 4 of the last 14 PRs came from outside the team.',
    });
    expect(computeVerdict(stats({ outsideClosed: 5, outsideMerged: 5 }), NOW).kind).toBe('good');
    expect(computeVerdict(stats({ outsideClosed: 0, outsideMerged: 0 }), NOW).summary).toMatch(/No outside contributions/);
  });

  it('dormancy beats a great merge rate', () => {
    const s = stats({ outsideClosed: 50, outsideMerged: 50, lastMergedAt: daysAgo(181) });
    expect(computeVerdict(s, NOW)).toMatchObject({ kind: 'dormant', summary: 'Nothing merged in 181 days.' });
    expect(isDormant(s, NOW)).toBe(true);
    expect(isDormant(stats({ lastMergedAt: daysAgo(179) }), NOW)).toBe(false);
  });

  it('no merges at all: long shot if PRs are still being closed, dormant if not', () => {
    const none = { outsideMerged: 0, lastMergedAt: null, medianDaysToMergeOutside: null };
    expect(computeVerdict(stats({ ...none, lastClosedAt: daysAgo(3) }), NOW).kind).toBe('long-shot');
    expect(computeVerdict(stats({ ...none, lastClosedAt: daysAgo(400) }), NOW).kind).toBe('dormant');
  });

  it('empty repos have not enough data', () => {
    expect(computeVerdict(computeMergeStats([]), NOW).kind).toBe('insufficient');
  });
});
