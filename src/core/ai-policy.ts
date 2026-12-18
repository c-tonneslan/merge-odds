import type { AiPolicyMatch } from './types';

/** Directories searched for contribution docs, in the order they are listed. */
export const SEARCH_DIRS = ['', '.github', 'docs'] as const;

/** At most this many files are downloaded per repo, to protect the rate limit. */
export const MAX_POLICY_FILES = 3;

const DOC_EXT = String.raw`(?:\.(?:md|markdown|mdx|rst|txt|adoc|org))?`;
const CONTRIBUTING_RE = new RegExp(`^contributing${DOC_EXT}$`, 'i');
const AI_FILE_RE = new RegExp(
  String.raw`^(?:ai|llm|genai|generative[-_]?ai)(?:[-_ ]?(?:policy|policies|usage|use|contributions?|contributing|guidelines?|disclosure))?` +
    DOC_EXT +
    '$',
  'i',
);

export interface DirEntry {
  name: string;
  path: string;
  type: string;
  html_url?: string | null;
}

export function isAiPolicyFileName(name: string): boolean {
  return AI_FILE_RE.test(name);
}

export function isContributingFileName(name: string): boolean {
  return CONTRIBUTING_RE.test(name);
}

function dirRank(path: string): number {
  const slash = path.lastIndexOf('/');
  const dir = slash === -1 ? '' : path.slice(0, slash).toLowerCase();
  const i = (SEARCH_DIRS as readonly string[]).indexOf(dir);
  return i === -1 ? SEARCH_DIRS.length : i;
}

/**
 * From directory listings of /, .github/ and docs/, choose which files to
 * download: dedicated AI-policy files first, then CONTRIBUTING files.
 */
export function pickPolicyFiles(entries: readonly DirEntry[], max = MAX_POLICY_FILES): DirEntry[] {
  const scored = entries
    .filter((e) => e.type === 'file')
    .map((e) => ({
      e,
      kind: isAiPolicyFileName(e.name) ? 0 : isContributingFileName(e.name) ? 1 : -1,
    }))
    .filter((x) => x.kind !== -1);
  scored.sort((a, b) => a.kind - b.kind || dirRank(a.e.path) - dirRank(b.e.path) || a.e.path.localeCompare(b.e.path));
  return scored.slice(0, max).map((x) => x.e);
}

/** Phrases that name AI tooling. `AI` itself is matched case-sensitively to avoid words like "ai" in other languages. */
const AI_TERMS: readonly RegExp[] = [
  /\bA\.?I\b/,
  /\bLLMs?\b/i,
  /\blarge language models?\b/i,
  /\bartificial intelligence\b/i,
  /\bgenerative ai\b/i,
  /\bcopilot\b/i,
  /\bchat-?gpt\b/i,
  /\bclaude code\b/i,
  /\bvibe[- ]?cod(?:e|ed|ing)\b/i,
  /\bcoding agents?\b/i,
  /\b(?:ai|llm|machine|model|tool)[- ](?:generated|assisted|written|authored)\b/i,
  /\bgenerated (?:by|with|using) (?:an? )?(?:ai|llms?|tools?|models?|chatbots?|assistants?)\b/i,
];

/** Words that make a line about AI read like a rule rather than a passing mention. */
const POLICY_WORDS =
  /\b(?:polic(?:y|ies)|use|uses|using|used|usage|tools?|assist(?:ed|ance|ant|ants)?|generat(?:e|ed|es|ing|ion)|disclos(?:e|ed|ure)|contribut(?:e|ed|ion|ions|ors?)|submi(?:t|ts|tted|ssions?)|pull requests?|prs?|patch(?:es)?|accept(?:ed|able)?|allow(?:ed)?|permitted|prohibit(?:ed)?|ban(?:ned)?|forbid(?:den)?|reject(?:ed)?|written|write|welcome)\b/i;

const FENCE_RE = /^\s{0,3}(```|~~~)/;
const ATX_HEADING_RE = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const UNDERLINE_RE = /^\s{0,3}([=\-~^"'`#*+])\1{2,}\s*$/;

export function mentionsAi(text: string): boolean {
  return AI_TERMS.some((re) => re.test(text));
}

/** Strip the Markdown/RST noise that would look odd in a one-line excerpt. */
export function cleanLine(text: string): string {
  return text
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/^\s*(?:>\s*)+/, '')
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(text: string, max = 240): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

interface Line {
  /** 0-based index into the file. */
  index: number;
  raw: string;
  heading: string | null;
  inFence: boolean;
}

function scanLines(text: string): Line[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  const lines: Line[] = [];
  let inFence = false;
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i]!;
    if (FENCE_RE.test(r)) {
      inFence = !inFence;
      lines.push({ index: i, raw: r, heading: null, inFence: true });
      continue;
    }
    let heading: string | null = null;
    if (!inFence) {
      const atx = ATX_HEADING_RE.exec(r);
      if (atx) heading = atx[1]!;
      else if (r.trim() !== '' && UNDERLINE_RE.test(raw[i + 1] ?? '') && !UNDERLINE_RE.test(r)) heading = r.trim();
    }
    lines.push({ index: i, raw: r, heading, inFence });
  }
  return lines;
}

function isBlank(line: Line): boolean {
  return line.raw.trim() === '' || UNDERLINE_RE.test(line.raw);
}

/** Join a paragraph (or list item run) starting at `start` into one cleaned string. */
function paragraphFrom(lines: readonly Line[], start: number): string {
  const parts: string[] = [];
  for (let i = start; i < lines.length && parts.length < 8; i++) {
    const l = lines[i]!;
    if (l.inFence || l.heading !== null) break;
    if (isBlank(l)) break;
    parts.push(cleanLine(l.raw));
  }
  return parts.join(' ').trim();
}

/** First paragraph after a heading, skipping blank lines but not crossing into the next heading. */
function firstParagraphAfter(lines: readonly Line[], headingIdx: number): { text: string; index: number } | null {
  for (let i = headingIdx + 1; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.heading !== null) return null;
    if (l.inFence || isBlank(l)) continue;
    const text = paragraphFrom(lines, i);
    if (text) return { text, index: l.index };
  }
  return null;
}

export interface FileRef {
  owner: string;
  repo: string;
  path: string;
  /** Rendered-file URL from the contents API, if known. */
  htmlUrl?: string | null;
}

export function lineUrl(ref: FileRef, line: number): string {
  const base = ref.htmlUrl ?? `https://github.com/${ref.owner}/${ref.repo}/blob/HEAD/${ref.path}`;
  return `${base.split('#')[0]!.split('?')[0]}?plain=1#L${line}`;
}

/**
 * Find the most policy-like mention of AI tooling in a contribution doc.
 *
 * Scoring, highest wins (ties go to the earliest line):
 *  4 - a heading that names AI and a policy word ("## AI policy")
 *  3 - a heading that names AI
 *  2 - a body line that names AI next to a policy word ("Do not submit AI-generated code")
 * Body lines that mention AI without any policy word are ignored, which keeps
 * "this library wraps an LLM API" from counting as a policy.
 */
export function findAiPolicy(text: string, ref: FileRef): AiPolicyMatch | null {
  const lines = scanLines(text);
  let best: { score: number; line: Line } | null = null;

  for (const line of lines) {
    if (line.inFence) continue;
    const content = line.heading ?? line.raw;
    if (!mentionsAi(content)) continue;
    const policyish = POLICY_WORDS.test(content);
    let score: number;
    if (line.heading !== null) score = policyish ? 4 : 3;
    else if (policyish) score = 2;
    else continue;
    if (!best || score > best.score) best = { score, line };
  }
  if (!best) return null;

  const { line } = best;
  if (line.heading !== null) {
    const after = firstParagraphAfter(lines, line.index);
    return {
      path: ref.path,
      line: line.index + 1,
      heading: cleanLine(line.heading),
      excerpt: truncate(after?.text ?? cleanLine(line.heading)),
      url: lineUrl(ref, line.index + 1),
    };
  }

  // Back up to the start of the paragraph only if the match is a wrapped
  // continuation line; list items start their own paragraph.
  let start = line.index;
  const isListItem = (l: Line) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l.raw);
  while (
    start > 0 &&
    !isListItem(lines[start]!) &&
    !isBlank(lines[start - 1]!) &&
    lines[start - 1]!.heading === null &&
    !lines[start - 1]!.inFence &&
    line.index - start < 3
  ) {
    start--;
  }
  return {
    path: ref.path,
    line: line.index + 1,
    heading: null,
    excerpt: truncate(paragraphFrom(lines, start)),
    url: lineUrl(ref, line.index + 1),
  };
}
