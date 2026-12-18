import { describe, expect, it } from 'vitest';
import { GitHubClient } from '../src/core/github';
import { buildIssueReportFromApi, buildRepoReport } from '../src/core/reports';
import { loadFixture, replayFetch } from './helpers';

async function report(name: string, aiPolicy = true, calls: string[] = []) {
  const fx = loadFixture('repos', name);
  const [owner, repo] = fx.target.split('/') as [string, string];
  const client = new GitHubClient({ fetch: replayFetch(fx, calls) });
  return buildRepoReport(client, owner, repo, { aiPolicy, now: Date.parse(fx.recordedAt) });
}

describe('buildRepoReport end to end over recorded responses', () => {
  it('quinn-rs/quinn', async () => {
    const r = await report('quinn-rs__quinn');
    expect(r.verdict.label).toBe('Good bet');
    expect(r.openPulls).toBe(99);
    expect(r.dormant).toBe(false);
    expect(r.aiPolicy).toMatchObject({ status: 'found', match: { path: 'CONTRIBUTING.md', heading: 'AI policy' } });
  });

  it('request/request', async () => {
    const r = await report('request__request');
    expect(r.verdict.label).toBe('Likely dormant');
    expect(r.dormant).toBe(true);
    expect(r.openPulls).toBe(25);
    expect(r.aiPolicy).toEqual({ status: 'none', checked: ['CONTRIBUTING.md'] });
  });

  it('golang/go', async () => {
    const r = await report('golang__go');
    expect(r.verdict.label).toBe('Long shot');
    expect(r.openPulls).toBe(889);
    expect(r.aiPolicy.status).toBe('none');
  });

  it('makes no contents requests when AI policy detection is off', async () => {
    const calls: string[] = [];
    const r = await report('quinn-rs__quinn', false, calls);
    expect(r.aiPolicy).toEqual({ status: 'disabled' });
    expect(calls.sort()).toEqual(['/repos/quinn-rs/quinn/pulls?state=closed&per_page=100', '/repos/quinn-rs/quinn/pulls?state=open&per_page=1']);
  });

  it('stays within the documented request budget', async () => {
    for (const name of ['quinn-rs__quinn', 'request__request', 'golang__go']) {
      const calls: string[] = [];
      await report(name, true, calls);
      expect(calls.length, name).toBeGreaterThanOrEqual(3);
      expect(calls.length, name).toBeLessThanOrEqual(8);
    }
  });
});

describe('buildIssueReportFromApi over recorded responses', () => {
  it('quinn-rs/quinn#3006', async () => {
    const fx = loadFixture('issues', 'quinn-rs__quinn__3006');
    const client = new GitHubClient({ fetch: replayFetch(fx) });
    const r = await buildIssueReportFromApi(client, 'quinn-rs', 'quinn', 3006);
    expect(r.openPulls).toHaveLength(3);
  });
});
