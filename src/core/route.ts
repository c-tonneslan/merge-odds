/** Which Merge Odds UI, if any, belongs on a github.com path. */
export type Route =
  | { kind: 'repo'; owner: string; repo: string; home: boolean }
  | { kind: 'issue'; owner: string; repo: string; number: number };

/**
 * First path segments that are GitHub features rather than users or orgs.
 * Not exhaustive; anything that slips through just gets a 404 from the API and
 * renders nothing.
 */
const RESERVED_OWNERS = new Set([
  'about',
  'account',
  'apps',
  'blog',
  'bounty',
  'codespaces',
  'collections',
  'contact',
  'copilot',
  'customer-stories',
  'dashboard',
  'enterprise',
  'events',
  'explore',
  'features',
  'gist',
  'github-copilot',
  'issues',
  'join',
  'login',
  'logout',
  'marketplace',
  'new',
  'notifications',
  'orgs',
  'organizations',
  'pricing',
  'pulls',
  'readme',
  'search',
  'security',
  'sessions',
  'settings',
  'signup',
  'site',
  'sponsors',
  'stars',
  'team',
  'topics',
  'trending',
  'users',
  'watching',
]);

const NAME_RE = /^[A-Za-z0-9_.-]+$/;

export function parseRoute(pathname: string): Route | null {
  const parts = pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length < 2) return null;
  const [owner, repo, section, id] = parts as [string, string, string?, string?];
  if (RESERVED_OWNERS.has(owner.toLowerCase())) return null;
  if (!NAME_RE.test(owner) || !NAME_RE.test(repo) || repo === '.' || repo === '..') return null;
  const cleanRepo = repo.replace(/\.git$/, '');

  if (section === 'issues' && id && /^\d+$/.test(id)) {
    return { kind: 'issue', owner, repo: cleanRepo, number: Number(id) };
  }
  return { kind: 'repo', owner, repo: cleanRepo, home: section === undefined };
}

/** Stable identity of a route, used to avoid re-rendering the same page. */
export function routeKey(route: Route | null): string {
  if (!route) return '';
  const base = `${route.owner}/${route.repo}`.toLowerCase();
  return route.kind === 'issue' ? `${base}#${route.number}` : `${base}${route.home ? '' : '/*'}`;
}
