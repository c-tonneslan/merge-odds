/**
 * "Open for newcomers": find open issues labelled for first-time contributors
 * that nobody seems to have claimed. Pure logic only; the API calls live in
 * findNewcomerIssues in reports.ts.
 */
import { extractLinkedPulls, type TimelineEvent } from './timeline';
import type { IssueLabel, NewcomerIssue } from './types';

/**
 * Label names that mark an issue as suitable for newcomers, in priority order.
 * Matching is case-insensitive and tolerant of separators, emoji and a
 * category prefix (see matchNewcomerLabel).
 */
export const NEWCOMER_LABELS = [
  'good first issue',
  'first-timers-only',
  'beginner',
  'easy',
  'up-for-grabs',
  'help wanted',
] as const;

export type NewcomerLabel = (typeof NEWCOMER_LABELS)[number];

/**
 * GitHub creates these two labels in every new repository, so they are the
 * names worth probing directly when a repo has too many labels to list.
 */
export const DEFAULT_PROBES: readonly NewcomerLabel[] = ['good first issue', 'help wanted'];

/** Request and display limits. The tests pin these and the README documents them. */
export const NEWCOMER_LIMITS = {
  /** Pages of 100 labels listed before falling back to probing DEFAULT_PROBES. */
  labelPages: 2,
  /** Issue queries made at most (one per matched label; the API ANDs labels). */
  labelQueries: 4,
  /** Issues requested per label query. */
  issuesPerLabel: 30,
  /** Rows shown in the panel. */
  shown: 5,
  /** Issue timelines read at most (one request each) to look for open PRs. */
  timelineChecks: 5,
  /** Timelines are only read when at least this many API requests are left this hour. */
  timelineMinRemaining: 30,
} as const;

/** "Status: Help-Wanted :wave:" -> "status: help wanted". Keeps ':' and '/' so a prefix can be split off. */
export function normalizeLabel(name: string): string {
  return name
    .toLowerCase()
    .replace(/:[a-z0-9_+-]+:/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ')
    .replace(/[-_.]+/g, ' ')
    .replace(/[^\p{L}\p{N}:/ ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TARGETS = new Map(NEWCOMER_LABELS.map((l) => [normalizeLabel(l), l] as const));

/**
 * Which newcomer label a repo label stands for, or null. Accepts the exact
 * name in any case, with `-`/`_` for spaces, with emoji or `:shortcode:`
 * decoration, or behind a category prefix (`status: help wanted`,
 * `difficulty/easy`). It does not accept longer phrases such as `easy fix`.
 */
export function matchNewcomerLabel(name: string): NewcomerLabel | null {
  const n = normalizeLabel(name);
  const direct = TARGETS.get(n);
  if (direct) return direct;
  const tail = n.split(/[:/]/).pop()!.trim();
  return TARGETS.get(tail) ?? null;
}

export function labelPriority(name: string): number {
  const m = matchNewcomerLabel(name);
  return m === null ? NEWCOMER_LABELS.length : NEWCOMER_LABELS.indexOf(m);
}

/** Repo labels that count as newcomer labels, highest priority first. */
export function pickNewcomerLabels(labels: ReadonlyArray<{ name: string }>): string[] {
  return labels
    .map((l) => l.name)
    .filter((n) => matchNewcomerLabel(n) !== null)
    .sort((a, b) => labelPriority(a) - labelPriority(b) || a.localeCompare(b));
}

/** The parts of a `GET /repos/{o}/{r}/issues` item Merge Odds reads. */
export interface ApiIssue {
  number: number;
  title: string;
  html_url: string;
  state?: string;
  created_at: string;
  comments: number;
  labels: Array<{ name: string; color?: string } | string>;
  assignee?: { login: string } | null;
  assignees?: Array<{ login: string }> | null;
  /** Present on pull requests, which the issues endpoint also returns. */
  pull_request?: unknown;
}

export interface ApiLabel {
  name: string;
  color?: string;
}

export function trimIssue(i: ApiIssue): ApiIssue {
  return {
    number: i.number,
    title: i.title,
    html_url: i.html_url,
    state: i.state,
    created_at: i.created_at,
    comments: i.comments,
    labels: i.labels.map((l) => (typeof l === 'string' ? l : { name: l.name, color: l.color })),
    assignee: i.assignee ? { login: i.assignee.login } : null,
    assignees: (i.assignees ?? []).map((a) => ({ login: a.login })),
    ...(i.pull_request ? { pull_request: {} } : {}),
  };
}

export function trimLabel(l: ApiLabel): ApiLabel {
  return { name: l.name, color: l.color };
}

function issueLabels(i: ApiIssue): IssueLabel[] {
  const labels = i.labels.map((l) => (typeof l === 'string' ? { name: l, color: '' } : { name: l.name, color: l.color ?? '' }));
  return labels.sort((a, b) => labelPriority(a.name) - labelPriority(b.name));
}

export interface Candidate {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  comments: number;
  labels: IssueLabel[];
}

/**
 * Merge the issue lists returned for each label: drop pull requests,
 * assigned and closed issues, de-duplicate, and rank. Issues with a label
 * other than "help wanted" come first (that label alone often marks hard
 * work), newest first within each group.
 */
export function collectCandidates(pages: ReadonlyArray<readonly ApiIssue[]>): Candidate[] {
  const byNumber = new Map<number, ApiIssue>();
  for (const page of pages) {
    for (const i of page) {
      if (i.pull_request) continue;
      if (i.state && i.state !== 'open') continue;
      if (i.assignee || (i.assignees && i.assignees.length > 0)) continue;
      byNumber.set(i.number, i);
    }
  }
  const tier = (i: Candidate) => (i.labels.some((l) => { const m = matchNewcomerLabel(l.name); return m !== null && m !== 'help wanted'; }) ? 0 : 1);
  return [...byNumber.values()]
    .map((i) => ({ number: i.number, title: i.title, url: i.html_url, createdAt: i.created_at, comments: i.comments, labels: issueLabels(i) }))
    .sort((a, b) => tier(a) - tier(b) || b.createdAt.localeCompare(a.createdAt) || b.number - a.number);
}

/** true when an open pull request in the same repository references the issue. */
export function hasOpenPull(events: readonly TimelineEvent[], owner: string, repo: string): boolean {
  const full = `${owner}/${repo}`.toLowerCase();
  return extractLinkedPulls(events).some((p) => p.state === 'open' && p.repo.toLowerCase() === full);
}

export type CheckOutcome = 'clear' | 'open-pr' | 'unchecked';

/** Drop issues known to have an open PR and keep the first `shown`. */
export function pickShown(candidates: readonly Candidate[], outcomes: ReadonlyMap<number, CheckOutcome>, shown: number = NEWCOMER_LIMITS.shown): NewcomerIssue[] {
  return candidates
    .filter((c) => outcomes.get(c.number) !== 'open-pr')
    .slice(0, shown)
    .map((c) => ({ ...c, linkedPr: outcomes.get(c.number) === 'clear' ? 'clear' : 'unchecked' }));
}

/** github.com issue search for open, unassigned issues with any of the labels. */
export function issueSearchUrl(owner: string, repo: string, labels: readonly string[]): string | null {
  if (labels.length === 0) return null;
  const quoted = labels.map((l) => (/[\s,"]/.test(l) ? `"${l.replace(/"/g, '')}"` : l));
  const q = `is:issue state:open no:assignee label:${quoted.join(',')}`;
  return `https://github.com/${owner}/${repo}/issues?q=${encodeURIComponent(q)}`;
}

/** Whether a `Link` header advertises another page. */
export function hasNextPage(link: string | null | undefined): boolean {
  return !!link && /rel="next"/.test(link);
}
