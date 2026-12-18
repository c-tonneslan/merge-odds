import type { ErrorKind, SerializedError } from './messages';

export const API_ORIGIN = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly status?: number,
    readonly resetAt?: number,
    readonly authenticated?: boolean,
  ) {
    super(message);
    this.name = 'GitHubError';
  }

  toJSON(): SerializedError {
    const out: SerializedError = { kind: this.kind, message: this.message };
    if (this.status !== undefined) out.status = this.status;
    if (this.resetAt !== undefined) out.resetAt = this.resetAt;
    if (this.authenticated !== undefined) out.authenticated = this.authenticated;
    return out;
  }
}

export function serializeError(err: unknown): SerializedError {
  if (err instanceof GitHubError) return err.toJSON();
  return { kind: 'network', message: err instanceof Error ? err.message : String(err) };
}

export interface ApiResponse<T> {
  data: T;
  status: number;
  headers: Headers;
}

export interface GitHubClientOptions {
  fetch?: typeof fetch;
  /** Returns the personal access token, or an empty string / undefined for anonymous calls. */
  getToken?: () => Promise<string | undefined> | string | undefined;
  now?: () => number;
}

export interface RequestOptions {
  /** `raw` asks the contents API for the file body instead of JSON. */
  accept?: 'json' | 'raw';
}

/**
 * Minimal GitHub REST client. It refuses to talk to anything but
 * api.github.com, so the token can never be sent elsewhere, and it turns
 * rate-limit responses into a typed error that carries the reset time.
 */
export class GitHubClient {
  private readonly fetchImpl: typeof fetch;
  private readonly getToken: () => Promise<string | undefined> | string | undefined;
  private readonly now: () => number;
  /** While set and in the future, requests fail fast instead of burning quota. */
  private blockedUntil = 0;
  private blockedAuth = false;

  constructor(opts: GitHubClientOptions = {}) {
    this.fetchImpl = opts.fetch ?? ((input, init) => fetch(input, init));
    this.getToken = opts.getToken ?? (() => undefined);
    this.now = opts.now ?? Date.now;
  }

  /** Forget a known rate-limit window, e.g. after the user adds a token. */
  resetRateLimit(): void {
    this.blockedUntil = 0;
  }

  async request<T>(path: string, opts: RequestOptions = {}): Promise<ApiResponse<T>> {
    const url = new URL(path, API_ORIGIN);
    if (url.origin !== API_ORIGIN) throw new Error(`Refusing to call ${url.origin}`);

    const token = ((await this.getToken()) ?? '').trim();
    const authenticated = token !== '';
    if (this.blockedUntil > this.now() && this.blockedAuth === authenticated) {
      throw new GitHubError('rate_limit', 'GitHub API rate limit exceeded', 403, this.blockedUntil, authenticated);
    }

    const headers: Record<string, string> = {
      Accept: opts.accept === 'raw' ? 'application/vnd.github.raw' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (authenticated) headers.Authorization = `Bearer ${token}`;

    let res: Response;
    try {
      res = await this.fetchImpl(url.toString(), { headers, credentials: 'omit', cache: 'no-store' });
    } catch (err) {
      throw new GitHubError('network', `Network error: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (res.ok) {
      const data = (opts.accept === 'raw' ? await res.text() : await res.json()) as T;
      return { data, status: res.status, headers: res.headers };
    }

    const body = await res.text().catch(() => '');
    let message = `GitHub API returned ${res.status}`;
    try {
      const parsed = JSON.parse(body) as { message?: string };
      if (parsed.message) message = parsed.message;
    } catch {
      // Non-JSON error body; keep the generic message.
    }

    const resetAt = rateLimitReset(res, this.now());
    if (resetAt !== null) {
      this.blockedUntil = resetAt;
      this.blockedAuth = authenticated;
      throw new GitHubError('rate_limit', message, res.status, resetAt, authenticated);
    }
    if (res.status === 401) throw new GitHubError('unauthorized', message, 401, undefined, authenticated);
    if (res.status === 404) throw new GitHubError('not_found', message, 404, undefined, authenticated);
    throw new GitHubError('http', message, res.status, undefined, authenticated);
  }
}

/**
 * If a response is a primary or secondary rate-limit rejection, return when it
 * lifts (epoch ms). Otherwise null.
 * https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
 */
export function rateLimitReset(res: { status: number; headers: Headers }, now: number): number | null {
  if (res.status !== 403 && res.status !== 429) return null;
  const retryAfter = res.headers.get('retry-after');
  if (retryAfter && /^\d+$/.test(retryAfter)) return now + Number(retryAfter) * 1000;
  if (res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    return Number.isFinite(reset) && reset > 0 ? reset * 1000 : now + 60_000;
  }
  // Secondary limits without retry-after: GitHub asks clients to wait at least a minute.
  if (res.status === 429) return now + 60_000;
  return null;
}
