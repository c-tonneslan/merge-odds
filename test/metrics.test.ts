import { describe, expect, it } from 'vitest';
import { classifyAuthor, computeMergeStats, countFromPerPageOne, lastPageFromLink, median } from '../src/core/metrics';
import { closedPulls, loadFixture, pr } from './helpers';

describe('computeMergeStats on recorded repos', () => {
  it('quinn-rs/quinn: busy and welcoming to outside contributors', () => {
    const s = computeMergeStats(closedPulls(loadFixture('repos', 'quinn-rs__quinn')));
    expect(s.fetched).toBe(100);
    expect(s.botsExcluded).toBe(17);
    // 11 PRs from regulars (3+ merges in the sample) move from outside to insider.
    expect(s.reclassified).toEqual({ sameRepoBranch: 0, frequentMerger: 11 });
    expect(s.outside).toMatchObject({ closed: 57, merged: 46 });
    expect(s.outside.rate).toBeCloseTo(46 / 57, 5);
    expect(s.insider).toMatchObject({ closed: 26, merged: 23 });
    expect(s.sampleSize).toBe(83);
    expect(s.medianDaysToMergeOutside).toBeGreaterThan(1);
    expect(s.medianDaysToMergeOutside).toBeLessThan(2);
    expect(s.lastMergedAt).toBe('2026-12-18T12:58:26Z');
  });

  it('request/request: archived, last merge in 2020', () => {
    const s = computeMergeStats(closedPulls(loadFixture('repos', 'request__request')));
    expect(s.reclassified).toEqual({ sameRepoBranch: 0, frequentMerger: 6 });
    expect(s.outside).toMatchObject({ closed: 93, merged: 6 });
    expect(s.insider).toMatchObject({ closed: 7, merged: 7 });
    expect(s.lastMergedAt).toBe('2020-02-11T23:39:46Z');
  });

  it('microsoft/vscode: employees on repo branches are team, not outsiders', () => {
    const s = computeMergeStats(closedPulls(loadFixture('repos', 'microsoft__vscode')));
    // v0.1 trusted author_association and reported 91% "outside" merges here,
    // because private org members look like CONTRIBUTOR to anonymous callers.
    // 44 of the 47 "outside" PRs came from branches in microsoft/vscode itself.
    expect(s.reclassified).toEqual({ sameRepoBranch: 44, frequentMerger: 0 });
    expect(s.outside).toMatchObject({ closed: 3, merged: 1 });
    expect(s.insider).toMatchObject({ closed: 97, merged: 94 });
  });

  it('golang/go: GitHub PRs are mirrored to Gerrit and closed, never merged', () => {
    const s = computeMergeStats(closedPulls(loadFixture('repos', 'golang__go')));
    expect(s.outside).toMatchObject({ closed: 100, merged: 0, rate: 0 });
    expect(s.insider.closed).toBe(0);
    expect(s.insider.rate).toBeNull();
    expect(s.medianDaysToMergeOutside).toBeNull();
    expect(s.lastMergedAt).toBeNull();
    expect(s.lastClosedAt).not.toBeNull();
  });
});

describe('computeMergeStats rules', () => {
  it('splits outside and insider associations as documented', () => {
    for (const a of ['NONE', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER', 'CONTRIBUTOR']) {
      expect(classifyAuthor(pr({ assoc: a }))).toBe('outside');
    }
    for (const a of ['MEMBER', 'OWNER', 'COLLABORATOR']) {
      expect(classifyAuthor(pr({ assoc: a }))).toBe('insider');
    }
    expect(classifyAuthor(pr({ assoc: 'MANNEQUIN' }))).toBe('other');
  });

  it('excludes bots by type and by [bot] suffix, whatever their association', () => {
    const s = computeMergeStats([
      pr({ bot: true, assoc: 'CONTRIBUTOR', merged_at: '2026-01-02T00:00:00Z' }),
      pr({ login: 'renovate[bot]', assoc: 'NONE' }),
      pr({ assoc: 'NONE' }),
    ]);
    expect(s.botsExcluded).toBe(2);
    expect(s.outside).toMatchObject({ closed: 1, merged: 0 });
    // Bot merges still count as repo activity.
    expect(s.lastMergedAt).toBe('2026-01-02T00:00:00Z');
  });

  it('counts distinct authors and treats deleted (ghost) users as one author', () => {
    const s = computeMergeStats([
      pr({ login: 'a' }),
      pr({ login: 'a' }),
      pr({ login: 'b' }),
      { ...pr(), user: null },
      { ...pr(), user: null },
    ]);
    expect(s.outside.authors).toBe(3);
  });

  it('computes the median open-to-merge time over merged outside PRs only', () => {
    const s = computeMergeStats([
      pr({ login: 'a', created_at: '2026-01-01T00:00:00Z', merged_at: '2026-01-02T00:00:00Z' }), // 1 day
      pr({ login: 'b', created_at: '2026-01-01T00:00:00Z', merged_at: '2026-01-04T00:00:00Z' }), // 3 days
      pr({ login: 'c', created_at: '2026-01-01T00:00:00Z', merged_at: '2026-01-11T00:00:00Z' }), // 10 days
      pr({ created_at: '2026-01-01T00:00:00Z' }), // closed, unmerged: ignored
      pr({ assoc: 'MEMBER', created_at: '2026-01-01T00:00:00Z', merged_at: '2026-03-01T00:00:00Z' }), // insider: ignored
    ]);
    expect(s.medianDaysToMergeOutside).toBe(3);
    expect(s.windowStart).toBe('2026-01-01T00:00:00Z');
  });

  it('ignores PRs that are still open', () => {
    const s = computeMergeStats([pr(), { ...pr(), closed_at: null, merged_at: null }]);
    expect(s.outside.closed).toBe(1);
  });

  it('handles an empty sample', () => {
    const s = computeMergeStats([]);
    expect(s).toMatchObject({ sampleSize: 0, fetched: 0, lastMergedAt: null, medianDaysToMergeOutside: null });
    expect(s.outside.rate).toBeNull();
  });
});

describe('helpers', () => {
  it('median of odd, even and empty lists', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('reads the total from a per_page=1 Link header', () => {
    const fx = loadFixture('repos', 'golang__go');
    const open = fx.responses['/repos/golang/go/pulls?state=open&per_page=1']!;
    expect(lastPageFromLink(open.link)).toBe(889);
    expect(countFromPerPageOne(undefined, 1)).toBe(1);
    expect(countFromPerPageOne(null, 0)).toBe(0);
    expect(lastPageFromLink('<https://api.github.com/x?page=2>; rel="next"')).toBeNull();
  });
});

describe('team detection beyond author_association', () => {
  const branch = (repo: string) => ({ head: { repo: { full_name: repo } }, base: { repo: { full_name: 'org/app' } } });

  it('counts a CONTRIBUTOR PR from a branch in the repo itself as insider', () => {
    const s = computeMergeStats([
      pr({ login: 'employee', assoc: 'CONTRIBUTOR', merged_at: '2026-01-02T00:00:00Z', ...branch('org/app') }),
      pr({ login: 'stranger', assoc: 'NONE', ...branch('stranger/app') }),
    ]);
    expect(s.reclassified.sameRepoBranch).toBe(1);
    expect(s.insider).toMatchObject({ closed: 1, merged: 1 });
    expect(s.outside).toMatchObject({ closed: 1, merged: 0 });
  });

  it('matches the repo name case-insensitively', () => {
    const s = computeMergeStats([pr({ assoc: 'NONE', head: { repo: { full_name: 'Org/App' } }, base: { repo: { full_name: 'org/app' } } })]);
    expect(s.reclassified.sameRepoBranch).toBe(1);
  });

  it('treats a deleted fork or missing head/base as a fork', () => {
    const s = computeMergeStats([
      pr({ login: 'a', assoc: 'NONE', head: { repo: null }, base: { repo: { full_name: 'org/app' } } }),
      pr({ login: 'b', assoc: 'NONE' }),
    ]);
    expect(s.reclassified.sameRepoBranch).toBe(0);
    expect(s.outside.closed).toBe(2);
  });

  it('counts authors with 3+ merged PRs in the sample as regulars, not 2', () => {
    const merged = (login: string, n: number) =>
      Array.from({ length: n }, (_, i) => pr({ login, number: i, assoc: 'CONTRIBUTOR', merged_at: '2026-01-02T00:00:00Z' }));
    const s = computeMergeStats([...merged('regular', 3), ...merged('twice', 2)]);
    expect(s.reclassified.frequentMerger).toBe(3);
    expect(s.insider.closed).toBe(3);
    expect(s.outside.closed).toBe(2);
  });

  it('does not let bot merges or unmerged PRs make someone a regular', () => {
    const s = computeMergeStats([
      pr({ login: 'x', number: 1 }),
      pr({ login: 'x', number: 2 }),
      pr({ login: 'x', number: 3 }),
      pr({ login: 'x', number: 4, merged_at: '2026-01-02T00:00:00Z' }),
    ]);
    expect(s.reclassified.frequentMerger).toBe(0);
    expect(s.outside.closed).toBe(4);
  });
});
