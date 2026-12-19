/**
 * Service worker. Every GitHub API call happens here; content scripts only
 * send messages. Results are cached in chrome.storage.local.
 */
import { ISSUE_TTL_MS, REPO_TTL_MS, TtlCache, type KeyValueArea } from '../core/cache';
import { GitHubClient, serializeError } from '../core/github';
import type { RateLimitInfo, Request, Result } from '../core/messages';
import { buildIssueReportFromApi, buildRepoReport } from '../core/reports';
import { FEATURES_KEY, normalizeFeatures, TOKEN_KEY } from '../core/settings';
import type { IssueReport, RepoReport } from '../core/types';

const area = chrome.storage.local as unknown as KeyValueArea;
// Bump the version in the prefix whenever cached report shapes or metric rules
// change, so entries computed the old way are ignored. Older prefixes are
// deleted on install/update by dropLegacyCache below.
// v3 (0.3.0): repo reports gained the `newcomers` section.
const CACHE_PREFIX = 'cache:v3:';
const cache = new TtlCache(area, { prefix: CACHE_PREFIX });

async function getToken(): Promise<string | undefined> {
  const got = await chrome.storage.local.get(TOKEN_KEY);
  const token = got[TOKEN_KEY];
  return typeof token === 'string' ? token : undefined;
}

const client = new GitHubClient({ getToken });

/** Concurrent requests for the same key (two tabs, quick re-navigation) share one fetch. */
const inflight = new Map<string, Promise<Result<unknown>>>();

async function cached<T>(key: string, ttl: number, force: boolean, load: () => Promise<T>): Promise<Result<T>> {
  if (!force) {
    const hit = await cache.get<T>(key, ttl);
    if (hit) return { ok: true, data: hit.value, storedAt: hit.storedAt, fromCache: true };
  }
  const running = inflight.get(key);
  if (running) return running as Promise<Result<T>>;

  const p = (async (): Promise<Result<T>> => {
    try {
      const data = await load();
      const storedAt = await cache.set(key, data);
      return { ok: true, data, storedAt, fromCache: false };
    } catch (err) {
      return { ok: false, error: serializeError(err) };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

async function features() {
  const got = await chrome.storage.local.get(FEATURES_KEY);
  return normalizeFeatures(got[FEATURES_KEY]);
}

async function handle(msg: Request): Promise<unknown> {
  switch (msg.type) {
    case 'repo-report': {
      const f = await features();
      const key =
        `repo:${msg.owner}/${msg.repo}`.toLowerCase() + (f.aiPolicy ? '' : ':noai') + (f.newcomers ? '' : ':nonew');
      return cached<RepoReport>(key, REPO_TTL_MS, !!msg.force, () =>
        buildRepoReport(client, msg.owner, msg.repo, { aiPolicy: f.aiPolicy, newcomers: f.newcomers }),
      );
    }
    case 'issue-report': {
      const key = `issue:${msg.owner}/${msg.repo}#${msg.number}`.toLowerCase();
      return cached<IssueReport>(key, ISSUE_TTL_MS, !!msg.force, () =>
        buildIssueReportFromApi(client, msg.owner, msg.repo, msg.number),
      );
    }
    case 'open-options':
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    case 'rate-limit': {
      // /rate_limit does not count against the limit.
      client.resetRateLimit();
      const token = await getToken();
      const { data } = await client.request<{ resources: { core: { limit: number; remaining: number; reset: number } } }>(
        '/rate_limit',
      );
      const core = data.resources.core;
      const info: RateLimitInfo = {
        authenticated: !!token?.trim(),
        limit: core.limit,
        remaining: core.remaining,
        resetAt: core.reset * 1000,
      };
      return { ok: true, data: info, storedAt: Date.now(), fromCache: false } satisfies Result<RateLimitInfo>;
    }
    case 'clear-cache': {
      const removed = await cache.clear();
      return { ok: true, data: removed, storedAt: Date.now(), fromCache: false } satisfies Result<number>;
    }
  }
}

chrome.runtime.onMessage.addListener((msg: Request, sender, sendResponse) => {
  // Only accept messages from this extension's own pages and content scripts.
  if (sender.id !== chrome.runtime.id) return false;
  handle(msg).then(sendResponse, (err: unknown) => sendResponse({ ok: false, error: serializeError(err) }));
  return true;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  // A new or removed token gets a fresh rate-limit budget.
  if (areaName === 'local' && TOKEN_KEY in changes) client.resetRateLimit();
});

/** Drop entries written under an older cache prefix (e.g. v0.1's plain 'cache:'). */
async function dropLegacyCache(): Promise<void> {
  const all = await area.get(null);
  const stale = Object.keys(all).filter((k) => k.startsWith('cache:') && !k.startsWith(CACHE_PREFIX));
  if (stale.length) await area.remove(stale);
}

chrome.runtime.onInstalled.addListener(() => {
  void dropLegacyCache();
  void cache.prune(REPO_TTL_MS);
});
chrome.runtime.onStartup.addListener(() => {
  void cache.prune(REPO_TTL_MS);
});

// The toolbar button opens the options page; there is no popup.
chrome.action.onClicked.addListener(() => {
  void chrome.runtime.openOptionsPage();
});
