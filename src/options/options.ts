import { formatClock } from '../core/format';
import type { RateLimitInfo, Request, Result } from '../core/messages';
import { FEATURES_KEY, looksLikeToken, normalizeFeatures, TOKEN_KEY, type Features } from '../core/settings';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const tokenInput = $<HTMLInputElement>('token');
const tokenStatus = $('token-status');
const featuresStatus = $('features-status');
const cacheStatus = $('cache-status');

function say(el: HTMLElement, text: string, kind: 'ok' | 'err' | '' = ''): void {
  el.textContent = text;
  el.className = `status ${kind}`.trim();
}

function send<T>(msg: Request): Promise<Result<T>> {
  return chrome.runtime.sendMessage(msg) as Promise<Result<T>>;
}

async function init(): Promise<void> {
  $('version').textContent = chrome.runtime.getManifest().version;
  const got = await chrome.storage.local.get([TOKEN_KEY, FEATURES_KEY]);
  const token = typeof got[TOKEN_KEY] === 'string' ? (got[TOKEN_KEY] as string) : '';
  tokenInput.value = token;
  say(tokenStatus, token ? 'A token is saved.' : 'No token saved. Using anonymous requests (60/hour).');

  const features = normalizeFeatures(got[FEATURES_KEY]);
  document.querySelectorAll<HTMLInputElement>('input[data-feature]').forEach((box) => {
    const name = box.dataset.feature as keyof Features;
    box.checked = features[name];
    box.addEventListener('change', async () => {
      const current = normalizeFeatures((await chrome.storage.local.get(FEATURES_KEY))[FEATURES_KEY]);
      current[name] = box.checked;
      await chrome.storage.local.set({ [FEATURES_KEY]: current });
      say(featuresStatus, 'Saved. Open GitHub tabs update right away.', 'ok');
    });
  });
}

$('token-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const value = tokenInput.value.trim();
  if (!value) {
    await chrome.storage.local.remove(TOKEN_KEY);
    say(tokenStatus, 'Token removed. Using anonymous requests.', 'ok');
    return;
  }
  if (!looksLikeToken(value)) {
    say(tokenStatus, "That doesn't look like a GitHub token (expected github_pat_…, ghp_… or a 40-character hex string).", 'err');
    return;
  }
  await chrome.storage.local.set({ [TOKEN_KEY]: value });
  say(tokenStatus, 'Token saved. Checking it…', 'ok');
  await checkRateLimit();
});

$('clear-token').addEventListener('click', async () => {
  tokenInput.value = '';
  await chrome.storage.local.remove(TOKEN_KEY);
  say(tokenStatus, 'Token removed. Using anonymous requests.', 'ok');
});

$('toggle-token').addEventListener('click', (ev) => {
  const btn = ev.currentTarget as HTMLButtonElement;
  const show = tokenInput.type === 'password';
  tokenInput.type = show ? 'text' : 'password';
  btn.textContent = show ? 'Hide' : 'Show';
  btn.setAttribute('aria-pressed', String(show));
});

async function checkRateLimit(): Promise<void> {
  const res = await send<RateLimitInfo>({ type: 'rate-limit' });
  if (!res.ok) {
    const msg =
      res.error.kind === 'unauthorized'
        ? 'GitHub rejected this token (401). Check that it is copied correctly and has not expired.'
        : `Could not check: ${res.error.message}`;
    say(tokenStatus, msg, 'err');
    return;
  }
  const r = res.data;
  say(
    tokenStatus,
    `${r.authenticated ? 'Token works' : 'Anonymous'}: ${r.remaining.toLocaleString()} of ${r.limit.toLocaleString()} requests left this hour, resets at ${formatClock(r.resetAt)}.`,
    'ok',
  );
}

$('check').addEventListener('click', () => void checkRateLimit());

$('clear-cache').addEventListener('click', async () => {
  const res = await send<number>({ type: 'clear-cache' });
  say(cacheStatus, res.ok ? `Cleared ${res.data} cached result${res.data === 1 ? '' : 's'}.` : 'Could not clear the cache.', res.ok ? 'ok' : 'err');
});

void init();
