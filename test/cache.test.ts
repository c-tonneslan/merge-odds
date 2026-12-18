import { describe, expect, it } from 'vitest';
import { CACHE_SCHEMA, HOUR_MS, MemoryArea, REPO_TTL_MS, TtlCache } from '../src/core/cache';
import { computeMergeStats } from '../src/core/metrics';
import { closedPulls, loadFixture } from './helpers';

function setup(start = 1_000_000) {
  let now = start;
  const area = new MemoryArea();
  const cache = new TtlCache(area, { now: () => now, maxEntries: 3 });
  return { area, cache, advance: (ms: number) => (now += ms) };
}

describe('TtlCache', () => {
  it('returns a value until the TTL passes', async () => {
    const { cache, advance } = setup();
    const storedAt = await cache.set('repo:a/b', { n: 1 });
    advance(REPO_TTL_MS - 1);
    expect(await cache.get('repo:a/b', REPO_TTL_MS)).toEqual({ value: { n: 1 }, storedAt });
    advance(2);
    expect(await cache.get('repo:a/b', REPO_TTL_MS)).toBeNull();
  });

  it('uses a 12 hour TTL for repos', () => {
    expect(REPO_TTL_MS).toBe(12 * HOUR_MS);
  });

  it('round-trips a real report-sized value', async () => {
    const { cache } = setup();
    const stats = computeMergeStats(closedPulls(loadFixture('repos', 'quinn-rs__quinn')));
    await cache.set('repo:quinn-rs/quinn', stats);
    expect((await cache.get('repo:quinn-rs/quinn', REPO_TTL_MS))?.value).toEqual(stats);
  });

  it('treats entries from another schema version, or from the future, as misses', async () => {
    const { area, cache } = setup();
    await area.set({ 'cache:old': { v: CACHE_SCHEMA - 1, t: 1_000_000, d: 1 } });
    await area.set({ 'cache:future': { v: CACHE_SCHEMA, t: 9_000_000, d: 1 } });
    await area.set({ 'cache:junk': 'not an entry' });
    expect(await cache.get('old', REPO_TTL_MS)).toBeNull();
    expect(await cache.get('future', REPO_TTL_MS)).toBeNull();
    expect(await cache.get('junk', REPO_TTL_MS)).toBeNull();
  });

  it('evicts the oldest entries beyond maxEntries', async () => {
    const { cache, advance } = setup();
    for (const k of ['a', 'b', 'c', 'd']) {
      await cache.set(k, k);
      advance(1000);
    }
    expect(await cache.get('a', REPO_TTL_MS)).toBeNull();
    expect((await cache.get('d', REPO_TTL_MS))?.value).toBe('d');
  });

  it('prunes stale entries and clears only its own keys', async () => {
    const { area, cache, advance } = setup();
    await area.set({ token: 'keep-me', features: { repoPanel: true } });
    await cache.set('old', 1);
    advance(REPO_TTL_MS + 1);
    await cache.set('new', 2);
    expect(await cache.prune(REPO_TTL_MS)).toBe(1);
    expect(await cache.clear()).toBe(1);
    expect(Object.keys(await area.get(null)).sort()).toEqual(['features', 'token']);
  });

  it('delete removes one entry', async () => {
    const { cache } = setup();
    await cache.set('x', 1);
    await cache.delete('x');
    expect(await cache.get('x', REPO_TTL_MS)).toBeNull();
  });
});
