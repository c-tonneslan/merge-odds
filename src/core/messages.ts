import type { IssueReport, RepoReport } from './types';

export type ErrorKind = 'rate_limit' | 'not_found' | 'unauthorized' | 'http' | 'network';

export interface SerializedError {
  kind: ErrorKind;
  message: string;
  status?: number;
  /** Epoch ms when the rate limit resets. */
  resetAt?: number;
  /** Whether a token was sent with the failing request. */
  authenticated?: boolean;
}

export type Request =
  | { type: 'repo-report'; owner: string; repo: string; force?: boolean }
  | { type: 'issue-report'; owner: string; repo: string; number: number; force?: boolean }
  | { type: 'open-options' }
  | { type: 'rate-limit' }
  | { type: 'clear-cache' };

export interface RateLimitInfo {
  authenticated: boolean;
  limit: number;
  remaining: number;
  /** Epoch ms. */
  resetAt: number;
}

export type Result<T> =
  | { ok: true; data: T; storedAt: number; fromCache: boolean }
  | { ok: false; error: SerializedError };

export type RepoResult = Result<RepoReport>;
export type IssueResult = Result<IssueReport>;
