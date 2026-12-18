import { describe, expect, it } from 'vitest';
import { GitHubClient, GitHubError, rateLimitReset } from '../src/core/github';

type Call = { url: string; headers: Record<string, string> };

function mockFetch(responses: Array<() => Response>, calls: Call[] = []): typeof fetch {
  return async (input, init) => {
    calls.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
    const next = responses.shift();
    if (!next) throw new Error('unexpected request');
    return next();
  };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify(body), { status, headers });

describe('GitHubClient', () => {
  it('sends the token only as a Bearer header to api.github.com', async () => {
    const calls: Call[] = [];
    const client = new GitHubClient({ fetch: mockFetch([json([])], calls), getToken: () => ' ghp_abc ' });
    await client.request('/repos/o/r/pulls');
    expect(calls[0]!.url).toBe('https://api.github.com/repos/o/r/pulls');
    expect(calls[0]!.headers.Authorization).toBe('Bearer ghp_abc');
  });

  it('sends no Authorization header without a token', async () => {
    const calls: Call[] = [];
    const client = new GitHubClient({ fetch: mockFetch([json([])], calls) });
    await client.request('/x');
    expect(calls[0]!.headers.Authorization).toBeUndefined();
  });

  it('refuses absolute URLs on other hosts', async () => {
    const calls: Call[] = [];
    const client = new GitHubClient({ fetch: mockFetch([json([])], calls), getToken: () => 'ghp_abc' });
    await expect(client.request('https://evil.example/steal')).rejects.toThrow(/Refusing/);
    await expect(client.request('//evil.example/steal')).rejects.toThrow(/Refusing/);
    expect(calls).toHaveLength(0);
  });

  it('turns a primary rate limit into a typed error with the reset time, then fails fast', async () => {
    const calls: Call[] = [];
    const now = 1_700_000_000_000;
    const client = new GitHubClient({
      now: () => now,
      fetch: mockFetch(
        [
          json({ message: 'API rate limit exceeded for 1.2.3.4.' }, 403, {
            'x-ratelimit-remaining': '0',
            'x-ratelimit-reset': '1700000600',
          }),
        ],
        calls,
      ),
    });
    const err = await client.request('/a').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err).toMatchObject({ kind: 'rate_limit', resetAt: 1_700_000_600_000, authenticated: false });
    // Second call does not hit the network.
    await expect(client.request('/b')).rejects.toMatchObject({ kind: 'rate_limit' });
    expect(calls).toHaveLength(1);
  });

  it('lets a newly added token through while anonymous calls are blocked', async () => {
    let token = '';
    const client = new GitHubClient({
      getToken: () => token,
      fetch: mockFetch([json({}, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '9999999999' }), json({ ok: 1 })]),
    });
    await expect(client.request('/a')).rejects.toMatchObject({ kind: 'rate_limit' });
    token = 'ghp_new';
    await expect(client.request('/a')).resolves.toMatchObject({ data: { ok: 1 } });
  });

  it('maps 404 and 401', async () => {
    const client = new GitHubClient({ fetch: mockFetch([json({ message: 'Not Found' }, 404), json({ message: 'Bad credentials' }, 401)]) });
    await expect(client.request('/x')).rejects.toMatchObject({ kind: 'not_found', status: 404 });
    await expect(client.request('/y')).rejects.toMatchObject({ kind: 'unauthorized', message: 'Bad credentials' });
  });

  it('returns raw text for the raw media type', async () => {
    const calls: Call[] = [];
    const client = new GitHubClient({ fetch: mockFetch([() => new Response('# Contributing')], calls) });
    const res = await client.request<string>('/repos/o/r/contents/CONTRIBUTING.md', { accept: 'raw' });
    expect(res.data).toBe('# Contributing');
    expect(calls[0]!.headers.Accept).toBe('application/vnd.github.raw');
  });

  it('reports network failures', async () => {
    const client = new GitHubClient({
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
    });
    await expect(client.request('/x')).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('rateLimitReset', () => {
  const res = (status: number, h: Record<string, string>) => ({ status, headers: new Headers(h) });
  it('handles retry-after, exhausted quota, bare 429, and ordinary 403', () => {
    expect(rateLimitReset(res(403, { 'retry-after': '30' }), 0)).toBe(30_000);
    expect(rateLimitReset(res(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '100' }), 0)).toBe(100_000);
    expect(rateLimitReset(res(429, {}), 5)).toBe(60_005);
    expect(rateLimitReset(res(403, { 'x-ratelimit-remaining': '10' }), 0)).toBeNull();
    expect(rateLimitReset(res(500, { 'retry-after': '30' }), 0)).toBeNull();
  });
});
