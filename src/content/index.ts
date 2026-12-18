/**
 * Content script for github.com. Figures out which Merge Odds UI belongs on
 * the current page, mounts it in a shadow root, and keeps it mounted across
 * GitHub's soft navigations (Turbo, React router, history.pushState).
 */
import type { Request, Result } from '../core/messages';
import { parseRoute, routeKey, type Route } from '../core/route';
import { DEFAULT_FEATURES, FEATURES_KEY, FLOATING_OPEN_KEY, normalizeFeatures, type Features } from '../core/settings';
import type { IssueReport, RepoReport } from '../core/types';
import { h, icon } from './dom';
import { STYLES } from './styles';
import { issueBannerBody, repoPanelBody, verdictLabel, type Actions, type LoadState } from './views';

const REPO_HOST_ID = 'merge-odds-repo';
const ISSUE_HOST_ID = 'merge-odds-issue';
const HOST_ATTR = 'data-merge-odds';

type Placement = 'sidebar' | 'floating';

let features: Features = { ...DEFAULT_FEATURES };
let floatingOpen = false;
let alive = true;

/** Latest load state per data key, so re-mounts after GitHub re-renders don't flash a spinner. */
const states = new Map<string, LoadState<RepoReport> | LoadState<IssueReport>>();
const pending = new Set<string>();

// ---------------------------------------------------------------- messaging

function contextAlive(): boolean {
  // After the extension is reloaded or updated, old content scripts lose their runtime.
  try {
    return alive && !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

async function send<T>(msg: Request): Promise<T> {
  if (!contextAlive()) throw new Error('Extension context invalidated');
  return (await chrome.runtime.sendMessage(msg)) as T;
}

function load(key: string, msg: Request, force = false): void {
  if (pending.has(key)) return;
  if (!force && states.has(key) && states.get(key)!.status !== 'loading') return;
  pending.add(key);
  if (force || !states.has(key)) states.set(key, { status: 'loading' });
  send<Result<RepoReport | IssueReport>>({ ...msg, force } as Request)
    .then((res) => {
      states.set(
        key,
        res && res.ok
          ? { status: 'ok', data: res.data as never, storedAt: res.storedAt }
          : { status: 'error', error: res?.error ?? { kind: 'network', message: 'No response from extension' } },
      );
    })
    .catch((err: unknown) => {
      if (!contextAlive()) return teardown();
      states.set(key, { status: 'error', error: { kind: 'network', message: String(err) } });
    })
    .finally(() => {
      pending.delete(key);
      rerender(key);
    });
}

// ---------------------------------------------------------------- hosts

interface HostEl extends HTMLElement {
  _render?: () => void;
}

function colorMode(): 'light' | 'dark' {
  const root = document.documentElement;
  const mode = root.getAttribute('data-color-mode');
  if (mode === 'dark' || mode === 'light') return mode;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function createHost(id: string, key: string, placement: string): { host: HostEl; root: ShadowRoot } {
  const host = document.createElement('div') as HostEl;
  host.id = id;
  host.setAttribute(HOST_ATTR, '');
  host.dataset.key = key;
  host.dataset.placement = placement;
  host.dataset.mode = colorMode();
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = STYLES;
  root.appendChild(style);
  return { host, root };
}

function setContent(root: ShadowRoot, el: Node | null): void {
  while (root.childNodes.length > 1) root.lastChild!.remove();
  if (el) root.appendChild(el);
}

function removeHost(id: string): void {
  document.querySelectorAll(`#${id}`).forEach((el) => el.remove());
}

function rerender(key: string): void {
  document.querySelectorAll<HostEl>(`[${HOST_ATTR}]`).forEach((el) => {
    if (el.dataset.key === key) el._render?.();
  });
}

// ---------------------------------------------------------------- placement

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

interface SidebarSlot {
  insert(host: HTMLElement): void;
  /** Whether the host should draw its own top border to match neighbours. */
  separator: boolean;
  /** GitHub's own section class, copied so spacing matches exactly. */
  sectionClass?: string;
}

/** Find where the panel goes in the repo home sidebar, under "About". */
function findSidebarSlot(): SidebarSlot | null {
  // Current React layout (2025+): Primer PageLayout pane with sidebar sections.
  const panes = Array.from(document.querySelectorAll('[class*="PageLayout-Pane-"]')).filter(visible);
  for (const pane of panes) {
    const sections = Array.from(pane.querySelectorAll('[class*="sidebarSection"]')).filter(visible);
    if (sections.length === 0) continue;
    const about =
      sections.find((s) => s.querySelector('h2')?.textContent?.trim() === 'About') ?? sections[0]!;
    const sibling = sections.find((s) => s !== about);
    return {
      insert: (host) => about.after(host),
      separator: true,
      sectionClass: sibling?.className,
    };
  }
  // Classic layout: .Layout-sidebar > .BorderGrid > .BorderGrid-row.
  const grid = document.querySelector('.Layout-sidebar .BorderGrid');
  if (grid && visible(grid)) {
    const first = grid.querySelector(':scope > .BorderGrid-row');
    return {
      insert: (host) => (first ? first.after(host) : grid.prepend(host)),
      separator: true,
    };
  }
  return null;
}

/** Where the issue banner goes: right under the issue title. */
function findIssueSlot(): ((host: HTMLElement) => void) | null {
  const header = document.querySelector('[data-testid="issue-header"]');
  if (header) return (host) => header.after(host);
  const classic = document.querySelector('#partial-discussion-header');
  if (classic) return (host) => classic.after(host);
  return null;
}

// ---------------------------------------------------------------- mounts

function actionsFor(key: string, msg: Request): Actions {
  return {
    refresh: () => load(key, msg, true),
    openOptions: () => void send({ type: 'open-options' }).catch(() => undefined),
  };
}

function mountRepo(route: Extract<Route, { kind: 'repo' | 'issue' }>): void {
  const key = `repo:${route.owner}/${route.repo}`.toLowerCase();
  const msg: Request = { type: 'repo-report', owner: route.owner, repo: route.repo };

  const slot = route.kind === 'repo' && route.home ? findSidebarSlot() : null;
  // On the repo home page, wait for the React sidebar before falling back.
  if (!slot && route.kind === 'repo' && route.home && !homeSettled()) return;
  const placement: Placement | null = slot ? 'sidebar' : features.floatingCard ? 'floating' : null;

  const existing = document.getElementById(REPO_HOST_ID) as HostEl | null;
  if (existing && existing.isConnected && existing.dataset.key === key && existing.dataset.placement === placement) {
    return;
  }
  removeHost(REPO_HOST_ID);
  if (!placement) return;

  const { host, root } = createHost(REPO_HOST_ID, key, placement);
  const actions = actionsFor(key, msg);

  if (placement === 'sidebar') {
    // Borrow GitHub's own section class for identical spacing and borders;
    // without one, draw our own separator.
    if (slot!.sectionClass) host.className = slot!.sectionClass;
    else if (slot!.separator) host.setAttribute('data-separator', '');
    host._render = () => {
      const state = (states.get(key) as LoadState<RepoReport>) ?? { status: 'loading' };
      if (state.status === 'error' && state.error.kind === 'not_found') return setContent(root, null);
      setContent(root, repoPanelBody(state, actions, Date.now()));
    };
    slot!.insert(host);
  } else {
    host._render = () => {
      const state = (states.get(key) as LoadState<RepoReport>) ?? { status: 'loading' };
      if (state.status === 'error' && state.error.kind === 'not_found') return setContent(root, null);
      setContent(root, floatingCard(state, actions));
    };
    document.body.appendChild(host);
  }
  host._render();
  load(key, msg);
}

function setFloatingOpen(open: boolean): void {
  floatingOpen = open;
  void chrome.storage.local.set({ [FLOATING_OPEN_KEY]: open }).catch(() => undefined);
  document.querySelectorAll<HostEl>(`[${HOST_ATTR}][data-placement="floating"]`).forEach((el) => el._render?.());
}

function floatingCard(state: LoadState<RepoReport>, actions: Actions): HTMLElement {
  if (!floatingOpen) {
    return h(
      'div',
      { class: 'float' },
      h(
        'button',
        { class: 'pill', type: 'button', onclick: () => setFloatingOpen(true), 'aria-expanded': 'false', title: 'Show merge odds for this repository' },
        icon('git-merge'),
        'Merge odds',
        state.status === 'ok' ? verdictLabel(state.data) : state.status === 'loading' ? h('span', { class: 'label neutral' }, '…') : h('span', { class: 'label neutral' }, '!'),
      ),
    );
  }
  const close = h(
    'button',
    { class: 'icon-btn', type: 'button', onclick: () => setFloatingOpen(false), 'aria-label': 'Minimize merge odds', title: 'Minimize' },
    icon('chevron-down'),
  );
  return h('div', { class: 'float' }, h('div', { class: 'float-card', role: 'dialog', 'aria-label': 'Merge odds' }, repoPanelBody(state, actions, Date.now(), close)));
}

function mountIssue(route: Extract<Route, { kind: 'issue' }>): void {
  const key = `issue:${route.owner}/${route.repo}#${route.number}`.toLowerCase();
  const msg: Request = { type: 'issue-report', owner: route.owner, repo: route.repo, number: route.number };

  const existing = document.getElementById(ISSUE_HOST_ID) as HostEl | null;
  if (existing && existing.isConnected && existing.dataset.key === key) return;

  const slot = findIssueSlot();
  if (!slot) return; // The React issue view renders late; the observer calls us again.
  removeHost(ISSUE_HOST_ID);

  const { host, root } = createHost(ISSUE_HOST_ID, key, 'banner');
  const actions = actionsFor(key, msg);
  host._render = () => {
    const state = (states.get(key) as LoadState<IssueReport>) ?? { status: 'loading' };
    setContent(root, issueBannerBody(state, actions));
  };
  slot(host);
  host._render();
  load(key, msg);
}

// ---------------------------------------------------------------- lifecycle

let lastPath = '';
let pathChangedAt = 0;

/** Give a freshly navigated repo home page a moment to render its sidebar before falling back to the floating card. */
function homeSettled(): boolean {
  const age = Date.now() - pathChangedAt;
  return age > 2500 || (document.readyState === 'complete' && age > 1500);
}

function ensure(): void {
  if (!contextAlive()) return teardown();
  if (location.pathname !== lastPath) {
    lastPath = location.pathname;
    pathChangedAt = Date.now();
  }
  const route = parseRoute(location.pathname);
  document.documentElement.dataset.mergeOddsRoute = routeKey(route);

  if (route && features.repoPanel) mountRepo(route);
  else removeHost(REPO_HOST_ID);

  if (route?.kind === 'issue' && features.issueBanner) mountIssue(route);
  else removeHost(ISSUE_HOST_ID);

  // Keep shadow-root fallbacks in step with GitHub's theme.
  const mode = colorMode();
  document.querySelectorAll<HTMLElement>(`[${HOST_ATTR}]`).forEach((el) => {
    if (el.dataset.mode !== mode) el.dataset.mode = mode;
  });
}

let scheduled = 0;
function schedule(delay = 120): void {
  if (scheduled) return;
  scheduled = window.setTimeout(() => {
    scheduled = 0;
    ensure();
  }, delay);
}

const observer = new MutationObserver(() => schedule());
const onNav = () => schedule(0);
const NAV_EVENTS = ['turbo:load', 'turbo:render', 'turbo:frame-load', 'pjax:end', 'popstate', 'pageshow'] as const;
let fallbackTimer = 0;
let colorQuery: MediaQueryList | null = null;
const navigationApi = (window as unknown as { navigation?: EventTarget }).navigation;

function teardown(): void {
  if (!alive) return;
  alive = false;
  observer.disconnect();
  NAV_EVENTS.forEach((e) => document.removeEventListener(e, onNav));
  window.removeEventListener('popstate', onNav);
  colorQuery?.removeEventListener('change', onNav);
  navigationApi?.removeEventListener('currententrychange', onNav);
  window.clearInterval(fallbackTimer);
}

async function start(): Promise<void> {
  // A previous copy of this script (from before an extension reload) may have
  // left hosts behind. Take them over by removing them; ensure() rebuilds.
  document.querySelectorAll(`[${HOST_ATTR}]`).forEach((el) => el.remove());

  try {
    const got = await chrome.storage.local.get([FEATURES_KEY, FLOATING_OPEN_KEY]);
    features = normalizeFeatures(got[FEATURES_KEY]);
    floatingOpen = got[FLOATING_OPEN_KEY] === true;
  } catch {
    // Defaults are fine.
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !contextAlive()) return;
    if (FEATURES_KEY in changes) {
      features = normalizeFeatures(changes[FEATURES_KEY]!.newValue);
      states.clear();
      document.querySelectorAll(`[${HOST_ATTR}]`).forEach((el) => el.remove());
      ensure();
    }
    if ('token' in changes) {
      // A new token may fix a rate-limit or auth error; reload anything that failed.
      for (const [key, st] of states) if (st.status === 'error') states.delete(key);
      document.querySelectorAll(`[${HOST_ATTR}]`).forEach((el) => el.remove());
      ensure();
    }
  });

  NAV_EVENTS.forEach((e) => document.addEventListener(e, onNav));
  window.addEventListener('popstate', onNav);
  // The Navigation API sees pushState from GitHub's React router as well.
  navigationApi?.addEventListener('currententrychange', onNav);
  colorQuery = window.matchMedia('(prefers-color-scheme: dark)');
  colorQuery.addEventListener('change', onNav);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-color-mode'],
  });
  // Belt and braces for navigations that change the URL without touching the DOM.
  fallbackTimer = window.setInterval(() => {
    if (location.pathname !== lastPath) ensure();
  }, 1000);

  ensure();
}

void start();
