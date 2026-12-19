import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Fixture } from '../scripts/record-fixtures';
import type { PullSummary } from '../src/core/types';

const here = fileURLToPath(new URL('.', import.meta.url));

export function loadFixture(kind: 'repos' | 'issues' | 'newcomers', name: string): Fixture {
  return JSON.parse(readFileSync(`${here}fixtures/${kind}/${name}.json`, 'utf8')) as Fixture;
}

export function body<T>(fx: Fixture, path: string): T {
  const r = fx.responses[path];
  if (!r) throw new Error(`fixture ${fx.target} has no response for ${path}`);
  return r.body as T;
}

export function closedPulls(fx: Fixture): PullSummary[] {
  const [owner, repo] = fx.target.split('/');
  return body<PullSummary[]>(fx, `/repos/${owner}/${repo}/pulls?state=closed&per_page=100`);
}

export interface ReplayOptions {
  /** Sent as x-ratelimit-remaining on every response (fixtures don't record it). */
  remaining?: number;
}

/** A fetch that answers from a fixture and 404s anything it has not seen. Records what was asked. */
export function replayFetch(fx: Fixture, calls: string[] = [], opts: ReplayOptions = {}): typeof fetch {
  return async (input) => {
    const url = new URL(String(input));
    const key = url.pathname + url.search;
    calls.push(key);
    const rec = fx.responses[key];
    if (!rec) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    const headers = new Headers();
    if (rec.link) headers.set('link', rec.link);
    if (opts.remaining !== undefined) headers.set('x-ratelimit-remaining', String(opts.remaining));
    const text = typeof rec.body === 'string' ? rec.body : JSON.stringify(rec.body);
    return new Response(text, { status: rec.status, headers });
  };
}

export const DAY = 86_400_000;

/** Build a closed PR for synthetic tests. */
export function pr(partial: Partial<PullSummary> & { assoc?: string; login?: string; bot?: boolean } = {}): PullSummary {
  const created = partial.created_at ?? '2026-01-01T00:00:00Z';
  return {
    number: partial.number ?? 1,
    user: { login: partial.login ?? 'someone', type: partial.bot ? 'Bot' : 'User' },
    author_association: partial.assoc ?? partial.author_association ?? 'NONE',
    created_at: created,
    closed_at: partial.closed_at ?? partial.merged_at ?? '2026-01-03T00:00:00Z',
    merged_at: partial.merged_at ?? null,
    head: partial.head,
    base: partial.base,
  };
}
