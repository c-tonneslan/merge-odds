import { describe, expect, it } from 'vitest';
import { buildIssueReport, extractLinkedPulls, type IssueSummary, type TimelineEvent } from '../src/core/timeline';
import { body, loadFixture } from './helpers';

function fromFixture(name: string, owner: string, repo: string, n: number) {
  const fx = loadFixture('issues', name);
  const issue = body<IssueSummary>(fx, `/repos/${owner}/${repo}/issues/${n}`);
  const events = body<TimelineEvent[]>(fx, `/repos/${owner}/${repo}/issues/${n}/timeline?per_page=100&page=1`);
  return buildIssueReport(owner, repo, issue, events);
}

describe('buildIssueReport on recorded timelines', () => {
  it('quinn-rs/quinn#3006: three open PRs, one merged PR in another repo, issue references ignored', () => {
    const r = fromFixture('quinn-rs__quinn__3006', 'quinn-rs', 'quinn', 3006);
    expect(r.state).toBe('open');
    expect(r.assignees).toEqual([]);
    // Most recently referenced first.
    expect(r.openPulls.map((p) => p.number)).toEqual([3090, 3082, 2976]);
    expect(r.openPulls.every((p) => p.state === 'open' && p.repo === 'quinn-rs/quinn')).toBe(true);
    expect(r.openPulls[0]).toMatchObject({
      url: 'https://github.com/quinn-rs/quinn/pull/3090',
      title: "[0.11.x] proto: don't let retained data hold receive buffers",
      draft: false,
    });
    expect(r.closedPulls).toEqual([]);
    // vcarus/volto#221 is a merged PR elsewhere; n0-computer/noq#911 is an issue and is dropped.
    expect(r.elsewhere).toHaveLength(1);
    expect(r.elsewhere[0]).toMatchObject({ repo: 'vcarus/volto', number: 221, state: 'merged' });
  });

  it('quinn-rs/quinn#2957: only an earlier, closed attempt', () => {
    const r = fromFixture('quinn-rs__quinn__2957', 'quinn-rs', 'quinn', 2957);
    expect(r.openPulls).toEqual([]);
    expect(r.closedPulls).toHaveLength(1);
    expect(['closed', 'merged']).toContain(r.closedPulls[0]!.state);
  });

  it('astral-sh/ruff#28063: assigned, with an open PR', () => {
    const r = fromFixture('astral-sh__ruff__28063', 'astral-sh', 'ruff', 28063);
    expect(r.assignees).toEqual(['StefanBRas']);
    expect(r.openPulls.map((p) => p.number)).toEqual([30442]);
    expect(r.closedPulls).toHaveLength(1);
  });
});

describe('extractLinkedPulls', () => {
  const xref = (n: number, extra: Record<string, unknown> = {}, at = '2026-01-01T00:00:00Z'): TimelineEvent => ({
    event: 'cross-referenced',
    created_at: at,
    source: {
      type: 'issue',
      issue: {
        number: n,
        title: `PR ${n}`,
        html_url: `https://github.com/o/r/pull/${n}`,
        state: 'open',
        user: { login: 'dev' },
        repository: { full_name: 'o/r' },
        pull_request: { merged_at: null },
        ...extra,
      },
    },
  });

  it('dedupes a PR referenced several times, keeping the latest state', () => {
    const pulls = extractLinkedPulls([
      xref(7, {}, '2026-01-01T00:00:00Z'),
      xref(7, { state: 'closed', pull_request: { merged_at: '2026-01-05T00:00:00Z' } }, '2026-01-05T00:00:00Z'),
    ]);
    expect(pulls).toHaveLength(1);
    expect(pulls[0]!.state).toBe('merged');
  });

  it('distinguishes merged from closed and keeps draft flags', () => {
    const pulls = extractLinkedPulls([xref(1, { state: 'closed' }), xref(2, { draft: true })]);
    expect(pulls.map((p) => [p.number, p.state, p.draft])).toEqual([
      [1, 'closed', false],
      [2, 'open', true],
    ]);
  });

  it('skips non-PR references and other event types', () => {
    const pulls = extractLinkedPulls([
      { event: 'commented' },
      { event: 'labeled' },
      xref(3, { pull_request: undefined }),
      { event: 'cross-referenced', source: {} },
    ]);
    expect(pulls).toEqual([]);
  });

  it('falls back to repository_url or html_url when repository is missing', () => {
    const a = extractLinkedPulls([xref(4, { repository: null, repository_url: 'https://api.github.com/repos/x/y' })]);
    const b = extractLinkedPulls([xref(5, { repository: null, html_url: 'https://github.com/p/q/pull/5' })]);
    expect(a[0]!.repo).toBe('x/y');
    expect(b[0]!.repo).toBe('p/q');
  });

  it('matches the issue repository case-insensitively', () => {
    const r = buildIssueReport('O', 'R', { number: 1, state: 'open', assignees: [] }, [xref(9)]);
    expect(r.openPulls).toHaveLength(1);
    expect(r.elsewhere).toHaveLength(0);
  });
});
