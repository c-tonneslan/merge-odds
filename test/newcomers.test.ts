import { describe, expect, it } from 'vitest';
import type { Fixture } from '../scripts/record-fixtures';
import { GitHubClient } from '../src/core/github';
import {
  collectCandidates,
  issueSearchUrl,
  matchNewcomerLabel,
  NEWCOMER_LIMITS,
  normalizeLabel,
  pickNewcomerLabels,
  type ApiIssue,
} from '../src/core/newcomers';
import { buildRepoReport, findNewcomerIssues } from '../src/core/reports';
import type { NewcomerReport } from '../src/core/types';
import { newcomerNoteText } from '../src/content/views';
import { body, loadFixture, replayFetch, type ReplayOptions } from './helpers';

async function newcomers(name: string, replay: ReplayOptions = { remaining: 55 }, calls: string[] = []) {
  const fx = loadFixture('newcomers', name);
  const [owner, repo] = fx.target.split('/') as [string, string];
  const client = new GitHubClient({ fetch: replayFetch(fx, calls, replay) });
  return findNewcomerIssues(client, owner, repo);
}

const numbers = (r: NewcomerReport) => r.issues.map((i) => `${i.number}:${i.linkedPr}`);

describe('newcomer label matching', () => {
  it('accepts the listed names in any case and spelling', () => {
    const yes: Array<[string, string]> = [
      ['good first issue', 'good first issue'],
      ['Good First Issue', 'good first issue'],
      ['good-first-issue', 'good first issue'],
      ['good first issue :wave:', 'good first issue'],
      ['🐣 good first issue', 'good first issue'],
      ['Help Wanted', 'help wanted'],
      ['status: help wanted', 'help wanted'],
      ['help_wanted', 'help wanted'],
      ['difficulty/easy', 'easy'],
      ['Easy', 'easy'],
      ['Beginner', 'beginner'],
      ['first-timers-only', 'first-timers-only'],
      ['First Timers Only', 'first-timers-only'],
      ['up-for-grabs', 'up-for-grabs'],
      ['Up For Grabs', 'up-for-grabs'],
    ];
    for (const [label, want] of yes) expect(matchNewcomerLabel(label), label).toBe(want);
  });

  it('rejects longer phrases and unrelated labels', () => {
    for (const label of ['easy fix', 'E-easy', 'help', 'good first review', 'bug', 'beginners guide', 'not easy at all', 'wanted']) {
      expect(matchNewcomerLabel(label), label).toBeNull();
    }
  });

  it('normalizes decoration away', () => {
    expect(normalizeLabel('  Status:  Help-Wanted :raised_hand: ')).toBe('status: help wanted');
  });

  it('picks the matching labels from a real label list, best first', () => {
    const fx = loadFixture('newcomers', 'quinn-rs__quinn');
    const labels = body<Array<{ name: string }>>(fx, '/repos/quinn-rs/quinn/labels?per_page=100');
    expect(labels.length).toBe(16);
    expect(pickNewcomerLabels(labels)).toEqual(['good first issue', 'help wanted']);
    expect(pickNewcomerLabels([{ name: 'help wanted' }, { name: 'Easy' }, { name: 'good first issue' }])).toEqual([
      'good first issue',
      'Easy',
      'help wanted',
    ]);
  });
});

describe('collectCandidates', () => {
  const issue = (n: number, extra: Partial<ApiIssue> = {}): ApiIssue => ({
    number: n,
    title: `Issue ${n}`,
    html_url: `https://github.com/o/r/issues/${n}`,
    state: 'open',
    created_at: `2026-01-${String(n).padStart(2, '0')}T00:00:00Z`,
    comments: 0,
    labels: [{ name: 'good first issue', color: '7057ff' }],
    assignees: [],
    ...extra,
  });

  it('drops pull requests and assigned issues, and de-duplicates', () => {
    const got = collectCandidates([
      [issue(1), issue(2, { pull_request: {} }), issue(3, { assignees: [{ login: 'x' }] }), issue(4, { assignee: { login: 'y' } })],
      [issue(1), issue(5, { state: 'closed' })],
    ]);
    expect(got.map((c) => c.number)).toEqual([1]);
  });

  it('ranks issues with a newcomer label above "help wanted"-only ones, newest first', () => {
    const hw = [{ name: 'help wanted', color: '008672' }];
    const got = collectCandidates([[issue(9, { labels: hw }), issue(2), issue(8, { labels: hw }), issue(5)]]);
    expect(got.map((c) => c.number)).toEqual([5, 2, 9, 8]);
  });

  it('lists newcomer labels before the others', () => {
    const got = collectCandidates([[issue(1, { labels: [{ name: 'bug', color: 'd73a4a' }, { name: 'help wanted', color: '008672' }] })]]);
    expect(got[0]!.labels.map((l) => l.name)).toEqual(['help wanted', 'bug']);
  });
});

describe('issueSearchUrl', () => {
  it('ORs the labels in a github.com search and quotes names with spaces', () => {
    const url = issueSearchUrl('quinn-rs', 'quinn', ['good first issue', 'easy']);
    expect(decodeURIComponent(new URL(url!).searchParams.get('q')!)).toBe('is:issue state:open no:assignee label:"good first issue",easy');
    expect(url!.startsWith('https://github.com/quinn-rs/quinn/issues?q=')).toBe(true);
    expect(issueSearchUrl('o', 'r', [])).toBeNull();
  });
});

describe('findNewcomerIssues over recorded responses', () => {
  it('pins the limits the README documents', () => {
    expect(NEWCOMER_LIMITS).toEqual({
      labelPages: 2,
      labelQueries: 4,
      issuesPerLabel: 30,
      shown: 5,
      timelineChecks: 5,
      timelineMinRemaining: 30,
    });
  });

  it('quinn-rs/quinn: hides issues with an open PR and marks the rest honestly', async () => {
    const calls: string[] = [];
    const r = await newcomers('quinn-rs__quinn', { remaining: 55 }, calls);
    expect(r.labels).toEqual(['good first issue', 'help wanted']);
    expect(r.labelsComplete).toBe(true);
    // 11 + 12 issues, 3 carry both labels.
    expect(r.candidates).toBe(20);
    expect(r.candidatesCapped).toBe(false);
    // #2650 and #2422 are referenced by open PRs (#2652, #2445/#2474), so they're hidden.
    expect(r.timeline).toEqual({ checked: 5, withOpenPr: 2, failed: 0, skipped: null, remaining: 55 });
    expect(numbers(r)).toEqual(['1778:clear', '1744:clear', '1554:clear', '1525:unchecked', '1489:unchecked']);
    const first = r.issues[0]!;
    expect(first).toMatchObject({ title: 'Add CI for mobile platforms (iOS & Android)', url: 'https://github.com/quinn-rs/quinn/issues/1778', comments: 1 });
    expect(first.labels.map((l) => l.name)).toEqual(['good first issue', 'help wanted', 'enhancement']);
    expect(calls).toHaveLength(1 + 2 + 5);
    expect(calls.filter((c) => c.includes('/timeline')).sort()).toEqual(
      [1554, 1744, 1778, 2422, 2650].map((n) => `/repos/quinn-rs/quinn/issues/${n}/timeline?per_page=100`),
    );
    expect(newcomerNoteText(r)).toBe(
      'Unassigned. 3 of 5 checked for open PRs. Hid 2 issues with an open PR. Check the comments before starting.',
    );
  });

  it('skips the timeline check when fewer than 30 requests are left', async () => {
    const calls: string[] = [];
    const r = await newcomers('quinn-rs__quinn', { remaining: 29 }, calls);
    expect(calls.some((c) => c.includes('/timeline'))).toBe(false);
    expect(r.timeline).toMatchObject({ checked: 0, skipped: 'rate_limit', remaining: 29 });
    expect(numbers(r)).toEqual(['2650:unchecked', '2422:unchecked', '1778:unchecked', '1744:unchecked', '1554:unchecked']);
    expect(newcomerNoteText(r)).toBe(
      'Unassigned, but not checked for open PRs: only 29 API requests left this hour. Check the comments before starting.',
    );
  });

  it('skips the timeline check when the remaining quota is unknown', async () => {
    const r = await newcomers('quinn-rs__quinn', {});
    expect(r.timeline).toMatchObject({ checked: 0, skipped: 'rate_limit', remaining: null });
  });

  it('keeps an issue unchecked when its timeline request fails', async () => {
    const fx = loadFixture('newcomers', 'quinn-rs__quinn');
    const broken: Fixture = structuredClone(fx);
    broken.responses['/repos/quinn-rs/quinn/issues/1778/timeline?per_page=100'] = { status: 500, body: { message: 'boom' } };
    const client = new GitHubClient({ fetch: replayFetch(broken, [], { remaining: 55 }) });
    const r = await findNewcomerIssues(client, 'quinn-rs', 'quinn');
    expect(r.timeline).toMatchObject({ checked: 4, withOpenPr: 2, failed: 1 });
    expect(numbers(r)).toEqual(['1778:unchecked', '1744:clear', '1554:clear', '1525:unchecked', '1489:unchecked']);
    expect(newcomerNoteText(r)).toContain('1 check failed.');
  });

  it('astral-sh/ruff: every unassigned candidate already has an open PR', async () => {
    const r = await newcomers('astral-sh__ruff');
    expect(r.labels).toEqual(['good first issue', 'help wanted']);
    expect(r.candidates).toBe(2);
    expect(r.timeline).toMatchObject({ checked: 2, withOpenPr: 2 });
    expect(r.issues).toEqual([]);
  });

  it('microsoft/vscode: 700+ labels, so only the default names are probed', async () => {
    const calls: string[] = [];
    const r = await newcomers('microsoft__vscode', { remaining: 55 }, calls);
    expect(r.labelsComplete).toBe(false);
    // "good first issue" returned nothing, so it isn't claimed as a label of this repo.
    expect(r.labels).toEqual(['help wanted']);
    expect(calls.filter((c) => c.includes('/labels?'))).toHaveLength(2);
    expect(calls.filter((c) => c.includes('/issues?labels='))).toHaveLength(2);
    expect(r.timeline).toMatchObject({ checked: 5, withOpenPr: 5 });
    expect(r.issues.every((i) => i.linkedPr === 'unchecked')).toBe(true);
    expect(r.issues).toHaveLength(5);
    expect(calls.length).toBeLessThanOrEqual(11);
    expect(newcomerNoteText(r)).toBe(
      'Unassigned, but not checked for open PRs. The 5 issues checked all had one and are hidden. Check the comments before starting.',
    );
  });
});

describe('buildRepoReport with the newcomer section', () => {
  function merged(): Fixture {
    const repoFx = loadFixture('repos', 'quinn-rs__quinn');
    const newFx = loadFixture('newcomers', 'quinn-rs__quinn');
    return { ...repoFx, responses: { ...repoFx.responses, ...newFx.responses } };
  }

  it('is disabled unless asked for, and then costs nothing', async () => {
    const calls: string[] = [];
    const client = new GitHubClient({ fetch: replayFetch(merged(), calls, { remaining: 55 }) });
    const r = await buildRepoReport(client, 'quinn-rs', 'quinn', { aiPolicy: false });
    expect(r.newcomers).toEqual({ status: 'disabled' });
    expect(calls).toHaveLength(2);
  });

  it('adds the section and stays within the documented 19-request budget', async () => {
    const fx = merged();
    const calls: string[] = [];
    const client = new GitHubClient({ fetch: replayFetch(fx, calls, { remaining: 55 }) });
    const r = await buildRepoReport(client, 'quinn-rs', 'quinn', { aiPolicy: true, newcomers: true, now: Date.parse(fx.recordedAt) });
    expect(r.newcomers.status).toBe('ok');
    expect(r.verdict.label).toBe('Good bet');
    expect(calls.length).toBeLessThanOrEqual(19);
  });

  it('reports an API failure as unavailable instead of failing the panel', async () => {
    const repoFx = loadFixture('repos', 'quinn-rs__quinn');
    const client = new GitHubClient({ fetch: replayFetch(repoFx, [], { remaining: 55 }) });
    const r = await buildRepoReport(client, 'quinn-rs', 'quinn', { aiPolicy: false, newcomers: true });
    expect(r.newcomers).toEqual({ status: 'unavailable', reason: 'Not Found' });
    expect(r.verdict.label).toBe('Good bet');
  });
});
