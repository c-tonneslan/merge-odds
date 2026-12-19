import { describe, expect, it } from 'vitest';
import { formatAgo, formatDuration, formatPercent, formatSince } from '../src/core/format';
import { parseRoute, routeKey } from '../src/core/route';
import { looksLikeToken, normalizeFeatures } from '../src/core/settings';

describe('parseRoute', () => {
  it('recognises repo home pages and subpages', () => {
    expect(parseRoute('/quinn-rs/quinn')).toEqual({ kind: 'repo', owner: 'quinn-rs', repo: 'quinn', home: true });
    expect(parseRoute('/quinn-rs/quinn/')).toMatchObject({ home: true });
    expect(parseRoute('/quinn-rs/quinn/tree/main/quinn')).toMatchObject({ kind: 'repo', home: false });
    expect(parseRoute('/quinn-rs/quinn/pulls')).toMatchObject({ kind: 'repo', home: false });
    expect(parseRoute('/o/r.git')).toMatchObject({ repo: 'r' });
  });

  it('recognises issue pages', () => {
    expect(parseRoute('/quinn-rs/quinn/issues/3006')).toEqual({ kind: 'issue', owner: 'quinn-rs', repo: 'quinn', number: 3006 });
    expect(parseRoute('/quinn-rs/quinn/issues')).toMatchObject({ kind: 'repo', home: false });
    expect(parseRoute('/quinn-rs/quinn/issues/new')).toMatchObject({ kind: 'repo' });
  });

  it('ignores GitHub feature pages and profiles', () => {
    for (const p of ['/', '/c-tonneslan', '/settings/profile', '/orgs/rust-lang/people', '/marketplace/actions', '/notifications/beta', '/topics/rust'])
      expect(parseRoute(p), p).toBeNull();
  });

  it('builds stable keys', () => {
    expect(routeKey(parseRoute('/Quinn-RS/Quinn'))).toBe('quinn-rs/quinn');
    expect(routeKey(parseRoute('/o/r/issues/5'))).toBe('o/r#5');
    expect(routeKey(null)).toBe('');
  });
});

describe('formatting', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  it('formats durations', () => {
    expect(formatDuration(0.2)).toBe('5 hours');
    expect(formatDuration(1)).toBe('1 day');
    expect(formatDuration(1.46)).toBe('1.5 days');
    expect(formatDuration(41.4)).toBe('41 days');
    expect(formatDuration(null)).toBe('–');
  });
  it('formats ages', () => {
    expect(formatAgo('2026-12-18T01:00:00Z', now)).toBe('today');
    expect(formatAgo('2026-12-17T01:00:00Z', now)).toBe('yesterday');
    expect(formatAgo('2026-11-18T12:00:00Z', now)).toBe('30 days ago');
    expect(formatAgo('2020-02-11T23:39:46Z', now)).toBe('6.8 years ago');
    expect(formatSince(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(formatPercent(0.809)).toBe('81%');
    expect(formatPercent(null)).toBe('–');
  });
});

describe('settings', () => {
  it('fills missing feature flags with defaults and ignores junk', () => {
    expect(normalizeFeatures({ repoPanel: false, bogus: 1, aiPolicy: 'yes' })).toEqual({
      repoPanel: false,
      issueBanner: true,
      aiPolicy: true,
      floatingCard: true,
      newcomers: true,
    });
    expect(normalizeFeatures(undefined).repoPanel).toBe(true);
    expect(normalizeFeatures({ newcomers: false }).newcomers).toBe(false);
  });
  it('sanity-checks token shapes', () => {
    expect(looksLikeToken('ghp_' + 'a'.repeat(36))).toBe(true);
    expect(looksLikeToken('github_pat_' + 'A1_'.repeat(20))).toBe(true);
    expect(looksLikeToken('hello')).toBe(false);
  });
});
