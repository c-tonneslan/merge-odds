// Chrome Web Store images. Loads dist/ as an unpacked extension in Chrome for
// Testing, captures the real UI on live github.com, and frames the captures at
// the store's sizes (screenshots 1280x800, small promo tile 440x280, marquee
// 1400x560). Writes docs/store/.
//
//   MERGE_ODDS_TOKEN=$(gh auth token) npm run store-images
//
// The token is typed into the options page of a throwaway profile and never
// appears in an image: the options page screenshot comes from a second, fresh
// profile that has no token saved, and github.com is visited signed out.
import puppeteer from 'puppeteer';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const out = path.join(root, 'docs', 'store');
const REPO = process.env.E2E_REPO ?? 'quinn-rs/quinn';
const ISSUE = process.env.E2E_ISSUE ?? 'quinn-rs/quinn/issues/3006';
const TEAM_REPO = process.env.E2E_TEAM_REPO ?? 'microsoft/vscode';
const MODE = process.env.STORE_MODE ?? 'light';
const TIMEOUT = 90_000;

// Screenshot frame: a caption band on top, the browser viewport below. The page
// is zoomed a little so GitHub's 14px text stays readable at store size.
const W = 1280;
const H = 800;
const BAND = 88;
const ZOOM = 1.15;
const VIEW = { width: Math.round(W / ZOOM), height: Math.round((H - BAND) / ZOOM), deviceScaleFactor: 2 * ZOOM };

const icon = `data:image/svg+xml;base64,${(await readFile(path.join(root, 'assets', 'icon.svg'))).toString('base64')}`;
const FONT = `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif`;

await mkdir(out, { recursive: true });

async function launch(profile) {
  return puppeteer.launch({
    headless: process.env.E2E_HEADFUL ? false : true,
    enableExtensions: [dist],
    pipe: true,
    userDataDir: profile,
    args: ['--no-first-run', '--no-default-browser-check', '--lang=en-US'],
  });
}

async function extensionId(browser) {
  const worker = await browser.waitForTarget(
    (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://') && t.url().endsWith('/background.js'),
    { timeout: 15_000 },
  );
  return new URL(worker.url()).host;
}

const settle = (ms = 800) => new Promise((r) => setTimeout(r, ms));

async function shot(page) {
  return `data:image/png;base64,${await page.screenshot({ encoding: 'base64' })}`;
}

/** Page-coordinate box spanning the given elements inside the repo panel's (or issue banner's) shadow root. */
function boxOf(page, hostId, selectors, pad) {
  return page.evaluate(
    (hostId, selectors, pad) => {
      const sr = document.getElementById(hostId).shadowRoot;
      const rects = selectors.map((s) => {
        const el = sr.querySelector(s);
        if (!el) throw new Error(`missing ${s}`);
        return el.getBoundingClientRect();
      });
      const p = typeof pad === 'number' ? { top: pad, right: pad, bottom: pad, left: pad } : pad;
      const x = Math.min(...rects.map((r) => r.left)) - p.left + window.scrollX;
      const y = Math.min(...rects.map((r) => r.top)) - p.top + window.scrollY;
      const right = Math.max(...rects.map((r) => r.right)) + p.right + window.scrollX;
      const bottom = Math.max(...rects.map((r) => r.bottom)) + p.bottom + window.scrollY;
      return { x, y, width: right - x, height: bottom - y };
    },
    hostId,
    selectors,
    pad,
  );
}

/** Element crop at a README-like 1280px layout and a high pixel ratio, for the promo tiles. */
async function crop(page, hostId, selectors, pad, scale = 3) {
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: scale });
  await settle();
  const clip = await boxOf(page, hostId, selectors, pad);
  return { src: `data:image/png;base64,${await page.screenshot({ encoding: 'base64', clip })}`, width: clip.width, height: clip.height };
}

const waitForPanel = (page) =>
  page.waitForFunction(
    () => {
      const sr = document.getElementById('merge-odds-repo')?.shadowRoot;
      return !!sr && (!!sr.querySelector('.rate-value') || !!sr.querySelector('.notice'));
    },
    { timeout: TIMEOUT, polling: 250 },
  );

/**
 * Scroll so the element's top sits `offset` CSS pixels below the top of the
 * viewport, or with a negative offset, so its bottom sits that far above the
 * bottom of the viewport.
 */
function scrollTo(page, hostId, selector, offset) {
  return page.evaluate(
    (hostId, selector, offset) => {
      const host = document.getElementById(hostId);
      const el = selector ? host.shadowRoot.querySelector(selector) : host;
      const r = el.getBoundingClientRect();
      const y = offset >= 0 ? r.top - offset : r.bottom - window.innerHeight - offset;
      window.scrollTo(0, Math.max(0, y + window.scrollY));
    },
    hostId,
    selector,
    offset,
  );
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function screenshotHtml(img, title, sub) {
  return `<!doctype html><html><head><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #fff; font-family: ${FONT}; }
    .band { height: ${BAND}px; display: flex; align-items: center; gap: 20px; padding: 0 36px;
      background: linear-gradient(100deg, #5b2fb0 0%, #7445d4 60%, #8a5ce6 100%); color: #fff; position: relative; z-index: 1;
      box-shadow: 0 1px 0 rgba(0,0,0,.08), 0 4px 14px rgba(40,10,90,.18); }
    .band img { width: 48px; height: 48px; flex: none; filter: drop-shadow(0 2px 4px rgba(0,0,0,.18)); }
    .text { flex: 1; min-width: 0; }
    .title { font-size: 27px; font-weight: 650; letter-spacing: -0.2px; line-height: 1.15; }
    .sub { font-size: 16px; opacity: .88; margin-top: 4px; line-height: 1.3; }
    .name { font-size: 15px; font-weight: 600; opacity: .8; white-space: nowrap; }
    .shot { display: block; width: ${W}px; height: ${H - BAND}px; object-fit: cover; object-position: top left; }
  </style></head><body>
    <div class="band"><img src="${icon}" alt=""><div class="text"><div class="title">${esc(title)}</div><div class="sub">${esc(sub)}</div></div><div class="name">Merge Odds</div></div>
    <img class="shot" src="${img}" alt="">
  </body></html>`;
}

function cardImg(c, width) {
  return `<img src="${c.src}" alt="" style="display:block;width:${width}px;height:${Math.round((c.height * width) / c.width)}px">`;
}

function promoHtml(rates) {
  return `<!doctype html><html><head><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 440px; height: 280px; overflow: hidden; font-family: ${FONT}; }
    body { background: linear-gradient(135deg, #8457e6 0%, #6235bd 55%, #4c2497 100%); display: flex; align-items: center; padding: 0 22px 0 26px; gap: 20px; color: #fff; }
    .left { width: 150px; flex: none; }
    .left img { width: 64px; height: 64px; display: block; filter: drop-shadow(0 3px 6px rgba(0,0,0,.25)); }
    h1 { margin: 14px 0 8px; font-size: 30px; line-height: 1.02; font-weight: 700; letter-spacing: -0.5px; }
    p { margin: 0; font-size: 14px; line-height: 1.3; opacity: .9; }
    .card { background: #fff; border-radius: 12px; padding: 4px; box-shadow: 0 10px 30px rgba(20,0,60,.35); }
  </style></head><body>
    <div class="left"><img src="${icon}" alt=""><h1>Merge<br>Odds</h1><p>Will your pull request get merged?</p></div>
    <div class="card">${cardImg(rates, 224)}</div>
  </body></html>`;
}

function marqueeHtml(panel, newcomers) {
  return `<!doctype html><html><head><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; width: 1400px; height: 560px; overflow: hidden; font-family: ${FONT}; }
    body { background: linear-gradient(120deg, #8457e6 0%, #6235bd 50%, #48228f 100%); color: #fff; position: relative; }
    .copy { position: absolute; left: 72px; top: 0; bottom: 0; width: 560px; display: flex; flex-direction: column; justify-content: center; }
    .brand { display: flex; align-items: center; gap: 18px; }
    .brand img { width: 76px; height: 76px; filter: drop-shadow(0 3px 8px rgba(0,0,0,.25)); }
    h1 { margin: 0; font-size: 52px; font-weight: 700; letter-spacing: -1px; }
    .tag { margin: 26px 0 22px; font-size: 27px; line-height: 1.3; font-weight: 500; }
    ul { margin: 0; padding: 0; list-style: none; font-size: 18px; line-height: 1.4; opacity: .92; }
    li { padding-left: 26px; position: relative; margin: 7px 0; }
    li::before { content: ""; position: absolute; left: 4px; top: 9px; width: 8px; height: 8px; border-radius: 50%; background: #c9b3ff; }
    .card { position: absolute; background: #fff; border-radius: 14px; padding: 6px; box-shadow: 0 16px 40px rgba(20,0,60,.4); }
    .panel { right: 384px; top: 70px; }
    .newcomers { right: 70px; top: 114px; }
  </style></head><body>
    <div class="copy">
      <div class="brand"><img src="${icon}" alt=""><h1>Merge Odds</h1></div>
      <div class="tag">See if a GitHub repo merges outside pull requests before you write one.</div>
      <ul>
        <li>Outside vs insider merge rates on every repo page</li>
        <li>Warns when an issue already has an open pull request</li>
        <li>Unclaimed newcomer issues, checked for open PRs</li>
      </ul>
    </div>
    <div class="card panel">${cardImg(panel, 290)}</div>
    <div class="card newcomers">${cardImg(newcomers, 290)}</div>
  </body></html>`;
}

async function render(browser, html, width, height, file) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path: path.join(out, file), type: 'png' });
  await page.close();
  console.log(`wrote docs/store/${file}`);
}

const profiles = [];
const browsers = [];
try {
  // ------------------------------------------------ browser with a token: github.com captures
  profiles.push(await mkdtemp(path.join(tmpdir(), 'merge-odds-store-')));
  const browser = await launch(profiles[0]);
  browsers.push(browser);
  const extId = await extensionId(browser);
  const page = await browser.newPage();
  await page.setViewport(VIEW);
  if (process.env.MERGE_ODDS_TOKEN) {
    await page.goto(`chrome-extension://${extId}/options.html`);
    await page.waitForSelector('#token');
    await page.type('#token', process.env.MERGE_ODDS_TOKEN);
    await page.click('button[type=submit]');
    await page.waitForFunction(() => /Token works|rejected|Could not/.test(document.querySelector('#token-status')?.textContent ?? ''), { timeout: TIMEOUT });
    console.log(await page.$eval('#token-status', (e) => e.textContent));
  }
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: MODE }]);

  const raw = {};
  // 1 + 4: the welcoming repo, panel and newcomer list.
  await page.goto(`https://github.com/${REPO}`, { waitUntil: 'domcontentloaded' });
  await waitForPanel(page);
  await settle(1500);
  await scrollTo(page, 'merge-odds-repo', '.facts', -8);
  await settle();
  raw.repo = await shot(page);
  await scrollTo(page, 'merge-odds-repo', '.facts .fact:last-of-type', 4);
  await settle();
  raw.newcomers = await shot(page);
  // Crops for the promo tile and marquee, at a wide viewport like the README shots.
  const ratesCrop = await crop(page, 'merge-odds-repo', ['.head', '.rates'], 12);
  const panelCrop = await crop(page, 'merge-odds-repo', ['.head', '.facts'], { top: 14, right: 14, bottom: 4, left: 14 });
  const newcomerCrop = await crop(page, 'merge-odds-repo', ['.nc'], { top: -1, right: 14, bottom: 14, left: 14 });
  await page.setViewport(VIEW);

  // 2: a company repo where almost every PR comes from the team.
  await page.goto(`https://github.com/${TEAM_REPO}`, { waitUntil: 'domcontentloaded' });
  await waitForPanel(page);
  await settle(1500);
  await scrollTo(page, 'merge-odds-repo', '.facts', -8);
  await settle();
  raw.team = await shot(page);

  // 3: the issue banner.
  await page.goto(`https://github.com/${ISSUE}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!document.getElementById('merge-odds-issue')?.shadowRoot?.querySelector('.banner'), { timeout: TIMEOUT, polling: 250 });
  await settle(1500);
  await scrollTo(page, 'merge-odds-issue', null, 150);
  await settle();
  raw.issue = await shot(page);

  // ------------------------------------------------ fresh profile, no token: options page
  profiles.push(await mkdtemp(path.join(tmpdir(), 'merge-odds-store-')));
  const clean = await launch(profiles[1]);
  browsers.push(clean);
  const cleanId = await extensionId(clean);
  const opt = await clean.newPage();
  await opt.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: MODE }]);
  await opt.setViewport({ width: W, height: H - BAND, deviceScaleFactor: 2 });
  await opt.goto(`chrome-extension://${cleanId}/options.html`);
  await opt.waitForFunction(() => /No token saved/.test(document.querySelector('#token-status')?.textContent ?? ''));
  const tokenValue = await opt.$eval('#token', (e) => e.value);
  if (tokenValue) throw new Error('options page has a token in it; refusing to screenshot');
  await settle();
  raw.options = await shot(opt);

  // ------------------------------------------------ frames
  const suffix = MODE === 'light' ? '' : `-${MODE}`;
  await render(clean, screenshotHtml(raw.repo, 'Know your odds before you open a pull request', 'Outside vs insider merge rates, review speed and AI policy, right in the repo sidebar'), W, H, `1-repo-panel${suffix}.png`);
  await render(clean, screenshotHtml(raw.team, 'Honest when the data is thin', 'Company repos where nearly every PR comes from the team get "Not enough data", not a made-up score'), W, H, `2-not-enough-data${suffix}.png`);
  await render(clean, screenshotHtml(raw.issue, "Don't duplicate someone else's work", 'Issue pages warn when open pull requests already reference the issue'), W, H, `3-issue-banner${suffix}.png`);
  await render(clean, screenshotHtml(raw.newcomers, 'Find issues that are actually free', 'Unassigned "good first issue" and "help wanted" issues, checked for open pull requests'), W, H, `4-newcomers${suffix}.png`);
  await render(clean, screenshotHtml(raw.options, 'Private by design', 'Optional token stays on your device and only goes to api.github.com. No analytics, no tracking.'), W, H, `5-options${suffix}.png`);
  if (MODE === 'light') {
    await render(clean, promoHtml(ratesCrop), 440, 280, 'promo-small-440x280.png');
    await render(clean, marqueeHtml(panelCrop, newcomerCrop), 1400, 560, 'promo-marquee-1400x560.png');
  }
} finally {
  for (const b of browsers) await b.close();
  for (const p of profiles) await rm(p, { recursive: true, force: true });
}
