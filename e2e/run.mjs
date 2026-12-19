// End-to-end check: loads dist/ as an unpacked extension in Chrome for Testing
// (new headless mode), visits real GitHub pages, asserts the UI rendered real
// numbers, exercises soft navigation, and saves README screenshots.
//
//   npm run e2e                       # anonymous API calls (~35 of your 60/hour)
//   MERGE_ODDS_TOKEN=ghp_… npm run e2e   # saves the token through the options page first
//   E2E_PROFILE=/tmp/mo-profile npm run e2e   # reuse a profile (and its cache) between runs
//   E2E_HEADFUL=1 npm run e2e         # watch it
import puppeteer from 'puppeteer';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const shots = path.join(root, 'docs', 'screenshots');
const REPO = process.env.E2E_REPO ?? 'quinn-rs/quinn';
const ISSUE = process.env.E2E_ISSUE ?? 'quinn-rs/quinn/issues/3006';
// A company repo whose outside merge rate needs the team rules (README screenshot).
const TEAM_REPO = process.env.E2E_TEAM_REPO ?? 'microsoft/vscode';
const TIMEOUT = 45_000;

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const profile = process.env.E2E_PROFILE ?? (await mkdtemp(path.join(tmpdir(), 'merge-odds-e2e-')));
await mkdir(shots, { recursive: true });

const browser = await puppeteer.launch({
  headless: process.env.E2E_HEADFUL ? false : true, // true = Chrome's new headless mode
  enableExtensions: [dist],
  pipe: true,
  userDataDir: profile,
  args: ['--no-first-run', '--no-default-browser-check', '--lang=en-US'],
});

try {
  console.log(`Chrome ${await browser.version()}`);
  const worker = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://') && t.url().endsWith('/background.js'),
    { timeout: 15_000 },
  );
  const extId = new URL(worker.url()).host;
  check('extension service worker started', true, extId);

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });

  // ---------------------------------------------------------------- options page
  await page.goto(`chrome-extension://${extId}/options.html`);
  await page.waitForSelector('input[data-feature="repoPanel"]');
  const toggles = await page.$$eval('input[data-feature]', (els) => els.map((e) => [e.dataset.feature, e.checked]));
  check('options page lists 5 feature toggles, all on by default', toggles.length === 5 && toggles.every(([, c]) => c), JSON.stringify(toggles));
  if (process.env.MERGE_ODDS_TOKEN) {
    // A reused E2E_PROFILE already has a token in the field; replace it rather than append.
    await page.$eval('#token', (el) => (el.value = ''));
    await page.type('#token', process.env.MERGE_ODDS_TOKEN);
    await page.click('button[type=submit]');
    await page.waitForFunction(() => /Token works|rejected|Could not/.test(document.querySelector('#token-status')?.textContent ?? ''), { timeout: TIMEOUT });
    const status = await page.$eval('#token-status', (e) => e.textContent);
    check('token saved via options page', /Token works/.test(status), status);
  } else {
    await page.click('#check');
    await page.waitForFunction(() => /requests left/.test(document.querySelector('#token-status')?.textContent ?? ''), { timeout: TIMEOUT });
    const status = await page.$eval('#token-status', (e) => e.textContent);
    check('options page reaches the API through the service worker', true, status);
  }
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await page.setViewport({ width: 800, height: 900, deviceScaleFactor: 2 });
  await page.screenshot({ path: path.join(shots, 'options.png'), fullPage: true });
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });

  // ---------------------------------------------------------------- helpers
  const panelText = () =>
    page.evaluate(() => {
      const host = document.getElementById('merge-odds-repo');
      const sr = host?.shadowRoot;
      if (!sr) return null;
      return {
        placement: host.dataset.placement,
        hosts: document.querySelectorAll('#merge-odds-repo').length,
        verdict: sr.querySelector('.head .label')?.textContent ?? null,
        rates: [...sr.querySelectorAll('.rate-value')].map((e) => e.textContent),
        subs: [...sr.querySelectorAll('.rate-sub')].map((e) => e.textContent),
        facts: [...sr.querySelectorAll('.fact')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
        foot: sr.querySelector('.foot')?.textContent ?? null,
        error: sr.querySelector('.notice')?.textContent ?? null,
        newcomers: sr.querySelector('.nc')
          ? {
              count: sr.querySelector('.nc .counter')?.textContent ?? null,
              all: sr.querySelector('.nc-all')?.getAttribute('href') ?? null,
              rows: [...sr.querySelectorAll('.nc-row')].map((row) => ({
                href: row.querySelector('.nc-link')?.getAttribute('href') ?? null,
                title: row.querySelector('.nc-link')?.textContent ?? '',
                meta: row.querySelector('.nc-meta')?.textContent.replace(/\s+/g, ' ').trim() ?? '',
                comments: row.querySelector('.nc-comments')?.textContent ?? null,
                labels: [...row.querySelectorAll('.nc-label')].map((l) => l.textContent),
              })),
              note: sr.querySelector('.nc-note')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
            }
          : null,
      };
    });

  const waitForPanel = (placement) =>
    page.waitForFunction(
      (placement) => {
        const host = document.getElementById('merge-odds-repo');
        if (!host || (placement && host.dataset.placement !== placement)) return false;
        const sr = host.shadowRoot;
        return !!sr && (!!sr.querySelector('.rate-value') || !!sr.querySelector('.notice') || !!sr.querySelector('.pill'));
      },
      { timeout: TIMEOUT, polling: 250 },
      placement,
    );

  async function clipAround(selector, pad = { top: 16, right: 16, bottom: 16, left: 16 }, extra = {}) {
    const box = await page.$eval(selector, (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
    });
    const x = Math.max(0, box.x - pad.left - (extra.leftExtend ?? 0));
    const y = Math.max(0, box.y - pad.top - (extra.topExtend ?? 0));
    return { x, y, width: box.x + box.width + pad.right - x, height: box.y + box.height + pad.bottom - y };
  }

  async function settle() {
    await new Promise((r) => setTimeout(r, 600));
  }

  // ---------------------------------------------------------------- repo page
  for (const mode of ['light', 'dark']) {
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: mode }]);
    await page.goto(`https://github.com/${REPO}`, { waitUntil: 'domcontentloaded' });
    await waitForPanel('sidebar');
    const p = await panelText();
    const numbersOk = !!p && p.rates.length === 2 && p.rates.every((r) => /^\d+%$/.test(r)) && p.subs.every((s) => /\d+ of \d+ merged/.test(s));
    check(`[${mode}] repo panel renders in the sidebar with numbers`, numbersOk && p.placement === 'sidebar' && p.hosts === 1, JSON.stringify(p));
    if (mode === 'light') console.log(JSON.stringify(p, null, 2));
    const nc = p?.newcomers;
    const rowsOk =
      !!nc &&
      nc.rows.length >= 1 &&
      nc.rows.length <= 5 &&
      nc.rows.every(
        (r) =>
          new RegExp(`^https://github\\.com/${REPO}/issues/\\d+$`).test(r.href ?? '') &&
          r.title.length > 0 &&
          /^(today|yesterday|\d+(\.\d+)? (days?|months?|years) ago)/.test(r.meta) &&
          /^\d+$/.test(r.comments ?? '') &&
          r.labels.length >= 1,
      );
    check(
      `[${mode}] "Open for newcomers" lists unassigned labelled issues with links, age, comments and labels`,
      rowsOk && /^\d+\+?$/.test(nc.count ?? '') && /^https:\/\/github\.com\/.+\/issues\?q=/.test(nc.all ?? '') && /^Unassigned/.test(nc.note ?? ''),
      nc ? `${nc.rows.length} rows, count ${nc.count}; note: ${nc.note}` : 'section missing',
    );
    const colorMode = await page.evaluate(() => [document.documentElement.dataset.colorMode, getComputedStyle(document.body).backgroundColor]);
    check(`[${mode}] GitHub is in ${mode} mode`, (mode === 'dark') === /rgb\((1[0-9]|[0-9]),/.test(colorMode[1]), colorMode.join(' '));
    await settle();
    // Hero shot: the top of the repo page down to the bottom of the panel.
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle();
    const panelBox = await clipAround('#merge-odds-repo', { top: 0, right: 0, bottom: 24, left: 0 });
    await page.screenshot({ path: path.join(shots, `repo-${mode}.png`), clip: { x: 0, y: 0, width: 1280, height: panelBox.y + panelBox.height } });
    await page.screenshot({ path: path.join(shots, `panel-${mode}.png`), clip: await clipAround('#merge-odds-repo', { top: 4, right: 12, bottom: 4, left: 12 }) });
  }

  // ---------------------------------------------------------------- team rules screenshot
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await page.goto(`https://github.com/${TEAM_REPO}`, { waitUntil: 'domcontentloaded' });
  await waitForPanel('sidebar');
  const team = await panelText();
  check(`${TEAM_REPO} panel renders`, !!team && team.hosts === 1 && !!team.verdict, `${team?.verdict}; newcomers ${team?.newcomers ? team.newcomers.rows.length + ' rows' : 'fact line or off'}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await settle();
  await page.screenshot({ path: path.join(shots, 'panel-vscode-light.png'), clip: await clipAround('#merge-odds-repo', { top: 4, right: 12, bottom: 4, left: 12 }) });

  // ---------------------------------------------------------------- soft navigation
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
  await page.goto(`https://github.com/${REPO}`, { waitUntil: 'domcontentloaded' });
  await waitForPanel('sidebar');
  const navLink = await page.waitForSelector(`a[href="/${REPO}/pulls"]`, { timeout: TIMEOUT });
  const before = await page.evaluate(() => performance.getEntriesByType('navigation').length + ':' + (window.__moMarker = Math.random()));
  await navLink.click();
  await page.waitForFunction((repo) => location.pathname === `/${repo}/pulls`, { timeout: TIMEOUT }, REPO);
  await waitForPanel('floating');
  const softNav = await page.evaluate(() => typeof window.__moMarker === 'number');
  const afterPulls = await panelText();
  // GitHub sometimes soft-navigates to the Pull requests tab and sometimes does
  // a full load (it varied between runs in Dec 2026). Either way the panel must
  // end up rendered exactly once, which the next check asserts; this one reports.
  console.log(`INFO  navigation to /pulls was ${softNav ? 'soft (same document)' : 'a full page load'}  (${before})`);
  check('panel re-renders as a floating card after soft navigation, exactly once', afterPulls?.placement === 'floating' && afterPulls.hosts === 1, JSON.stringify(afterPulls));

  // Expand the floating card for a screenshot.
  await page.evaluate(() => document.getElementById('merge-odds-repo').shadowRoot.querySelector('.pill')?.click());
  await page.waitForFunction(() => !!document.getElementById('merge-odds-repo')?.shadowRoot?.querySelector('.float-card .rate-value'), { timeout: TIMEOUT });
  await settle();
  await page.screenshot({ path: path.join(shots, 'floating-light.png'), clip: await clipAround('#merge-odds-repo >>> .float-card', { top: 24, right: 16, bottom: 16, left: 220 }) });
  const expanded = await panelText();
  check('floating card expands with numbers', expanded?.rates.length === 2, JSON.stringify(expanded?.rates));
  // Minimize it again (the choice is remembered) so it doesn't cover later screenshots.
  await page.evaluate(() => document.getElementById('merge-odds-repo').shadowRoot.querySelector('.float-card .icon-btn')?.click());
  await page.waitForFunction(() => !!document.getElementById('merge-odds-repo')?.shadowRoot?.querySelector('.pill'), { timeout: TIMEOUT });
  check('floating card minimizes back to a pill', true);

  await page.goBack({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction((repo) => location.pathname === `/${repo}`, { timeout: TIMEOUT }, REPO);
  await waitForPanel('sidebar');
  await settle();
  const back = await panelText();
  const allHosts = await page.evaluate(() => document.querySelectorAll('[data-merge-odds]').length);
  check('back navigation returns the panel to the sidebar without duplicates', back?.placement === 'sidebar' && back.hosts === 1 && allHosts === 1, `hosts=${allHosts}`);

  // ---------------------------------------------------------------- issue page
  for (const mode of ['light', 'dark']) {
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: mode }]);
    await page.goto(`https://github.com/${ISSUE}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!document.getElementById('merge-odds-issue')?.shadowRoot?.querySelector('.banner'), {
      timeout: TIMEOUT,
      polling: 250,
    });
    const b = await page.evaluate(() => {
      const sr = document.getElementById('merge-odds-issue').shadowRoot;
      return {
        hosts: document.querySelectorAll('#merge-odds-issue').length,
        title: sr.querySelector('.banner-title')?.textContent,
        prs: [...sr.querySelectorAll('.pr a')].map((a) => a.getAttribute('href')),
        text: sr.querySelector('.banner')?.textContent.replace(/\s+/g, ' ').trim(),
      };
    });
    if (mode === 'light') console.log(JSON.stringify(b, null, 2));
    check(
      `[${mode}] issue banner warns about open PRs with links`,
      /^\d+ open pull requests? already referenc/.test(b.title ?? '') && b.prs.length > 0 && b.prs.every((h) => /\/pull\/\d+$/.test(h)) && b.hosts === 1,
      b.title,
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await settle();
    const clip = await clipAround('#merge-odds-issue', { top: 12, right: 16, bottom: 16, left: 16 }, { topExtend: 110 });
    await page.screenshot({ path: path.join(shots, `issue-${mode}.png`), clip });
  }
} catch (err) {
  check('e2e run completed without exceptions', false, err?.stack ?? String(err));
} finally {
  await browser.close();
  if (!process.env.E2E_PROFILE) await rm(profile, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
