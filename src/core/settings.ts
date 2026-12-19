/**
 * User settings. The token lives under its own key so content scripts, which
 * only need the feature toggles, never read it.
 */

export interface Features {
  /** Merge-odds panel on repository pages. */
  repoPanel: boolean;
  /** "Already being worked on" banner on issue pages. */
  issueBanner: boolean;
  /** Fetch CONTRIBUTING/AI policy files (costs 2-6 extra API calls per repo). */
  aiPolicy: boolean;
  /** Floating card on repo subpages that have no sidebar. */
  floatingCard: boolean;
  /** "Open for newcomers" issue list in the repo panel (costs 1-11 extra API calls per repo). */
  newcomers: boolean;
}

export const DEFAULT_FEATURES: Features = {
  repoPanel: true,
  issueBanner: true,
  aiPolicy: true,
  floatingCard: true,
  newcomers: true,
};

export const FEATURES_KEY = 'features';
export const TOKEN_KEY = 'token';
/** Per-viewer UI state for the floating card. */
export const FLOATING_OPEN_KEY = 'ui:floatingOpen';

export function normalizeFeatures(raw: unknown): Features {
  const out = { ...DEFAULT_FEATURES };
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(DEFAULT_FEATURES) as Array<keyof Features>) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === 'boolean') out[k] = v;
    }
  }
  return out;
}

/** Rough shape check so an obviously pasted-wrong value is caught before saving. */
export function looksLikeToken(token: string): boolean {
  return /^(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|[0-9a-f]{40})$/.test(token.trim());
}
