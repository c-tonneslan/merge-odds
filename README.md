<p align="center">
  <img src="assets/icon.svg" width="88" height="88" alt="Merge Odds icon">
</p>

<h1 align="center">Merge Odds</h1>

<p align="center">
  <b>Know whether a GitHub repo merges outside contributions before you spend a weekend on the PR.</b>
</p>

<p align="center">
  <a href="https://github.com/c-tonneslan/merge-odds/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/c-tonneslan/merge-odds/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/c-tonneslan/merge-odds/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/c-tonneslan/merge-odds"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/manifest-v3-4c1">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

Merge Odds is a Chrome extension that adds a small panel to every GitHub repository page. It shows how often pull requests from people outside the team actually get merged, how long they wait, whether the project is still alive, and whether the maintainers have an AI-contribution policy. It also lists a few open issues labelled for newcomers that nobody seems to have claimed yet. On issue pages it tells you when someone is already working on the issue.

![Merge Odds panel in the sidebar of quinn-rs/quinn](docs/screenshots/repo-light.png)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/panel-light.png" alt="Panel in light mode"></td>
    <td width="50%"><img src="docs/screenshots/panel-dark.png" alt="Panel in dark mode"></td>
  </tr>
  <tr>
    <td align="center"><sub>Light theme</sub></td>
    <td align="center"><sub>Dark theme, picked up from GitHub's own color mode</sub></td>
  </tr>
</table>

![Issue banner warning that three open PRs already reference the issue](docs/screenshots/issue-light.png)

<sub>All screenshots are real: they were captured by the end-to-end test (`npm run e2e`) with the unpacked extension loaded in headless Chrome for Testing, against live github.com, on 2026-12-19.</sub>

## Why this exists

I analyzed 4,750 pull requests across 24 open-source repositories in [pr-pulse](https://github.com/c-tonneslan/pr-pulse) to find out what predicts whether a PR gets merged. One signal dominated: the author's relationship to the project, which GitHub exposes as `author_association`.

| Who opened the PR | Merge rate |
| --- | ---: |
| Org members | **87%** |
| Prior contributors | **69%** |
| First-time strangers | **2%** |

In that sample, a first PR from a stranger was close to hopeless. But the average hides huge differences between projects: some maintainers merge most outside work within days, others close nearly everything. That difference is visible in GitHub's public API, it just isn't shown anywhere. Merge Odds puts it on the page where you decide whether to contribute.

## What it shows

**On a repository page** (in the sidebar under "About", or as a small floating card on pages without a sidebar):

- **Outside vs insider merge rate**, side by side, over the last 100 closed PRs, with raw counts.
- **Median time to merge** for outside PRs.
- **Open PR backlog** and **when the last PR was merged**, with a `dormant` tag after 180 quiet days.
- **AI policy**: if the repo's CONTRIBUTING file or a dedicated AI policy file says anything about AI tools, LLMs, Copilot or AI-generated code, you get the relevant sentence and a link to the exact line.
- **Open for newcomers**: up to 5 open, unassigned issues labelled "good first issue", "help wanted" or similar, each with its age, comment count and labels. The newest few are checked for an open PR that already references them, and the panel says which ones were checked. See [Open for newcomers](#open-for-newcomers).
- **A one-line verdict**: *Good bet*, *Worth a shot*, *Long shot*, *Likely dormant* or *Not enough data*, computed from the thresholds below.

**On an issue page**: a banner saying how many open PRs already reference the issue (with links), whether it is assigned, and any earlier attempts that were closed or merged.

**Options page**: an optional GitHub token for higher rate limits, a per-feature toggle, and a cache reset.

<p><img src="docs/screenshots/options.png" width="520" alt="Options page"></p>

## What the numbers mean

Everything comes from GitHub's REST API. Nothing is estimated or scraped.

| Number | Source | Definition |
| --- | --- | --- |
| Outside merge rate | `GET /repos/{o}/{r}/pulls?state=closed&per_page=100` | Merged ÷ closed, for PRs whose `author_association` is `NONE`, `FIRST_TIME_CONTRIBUTOR`, `FIRST_TIMER` or `CONTRIBUTOR`, **minus** the team PRs described in [Who counts as the team](#who-counts-as-the-team). |
| Insider merge rate | same request | Same, for `OWNER`, `MEMBER` or `COLLABORATOR`, plus those team PRs. |
| Median time to merge | same request | Median of `merged_at − created_at` over merged outside PRs. |
| Open PRs waiting | `GET …/pulls?state=open&per_page=1` | Total count, read from the `Link` header's last page. Includes drafts. |
| Last merge | closed-PR sample | Newest `merged_at` in the sample (bot merges count as activity here). |
| AI policy | `GET …/contents/`, `…/contents/.github`, `…/contents/docs`, then up to 3 files | See [AI policy detection](#ai-policy-detection). |
| Open for newcomers | `GET …/labels`, `GET …/issues?labels=…&state=open&assignee=none`, `GET …/issues/{n}/timeline` | See [Open for newcomers](#open-for-newcomers). |
| Issue banner | `GET …/issues/{n}` and `GET …/issues/{n}/timeline` | `cross-referenced` timeline events whose source is a pull request in the same repo, de-duplicated. |

Bot accounts (`type: "Bot"` or a login ending in `[bot]`) are left out of both merge rates, so Dependabot and Renovate don't make a repo look more welcoming than it is.

### Who counts as the team

GitHub's `author_association` can't be trusted on its own. People whose org membership is private show up as `CONTRIBUTOR` to anyone outside the org. In v0.1 that made microsoft/vscode look like it merged 91% of outside PRs, when nearly all of those "outside" PRs came from Microsoft employees. Since v0.2, a PR labelled as outside counts as **team** when either of these holds:

1. **It was opened from a branch in the repo itself**, not from a fork (`head.repo == base.repo`). Pushing a branch there needs write access, so the author is on the team. This is the main signal for company repos.
2. **Its author has 3 or more merged PRs in the sample.** Regulars merge at insider rates. The outside number is meant to answer "what are my odds as a newcomer?", and including regulars would inflate it.

<p><img src="docs/screenshots/panel-vscode-light.png" width="300" alt="Merge Odds on microsoft/vscode: Not enough data, only 3 of the last 100 PRs came from outside the team"></p>

Both signals come from the same single API request, so the fix costs no extra rate limit. The panel footer says how many PRs were moved to the team. On the recorded fixtures:

| Repo | v0.1 outside | v0.2 outside | Moved to team |
| --- | --- | --- | --- |
| microsoft/vscode | 43 / 47 (91%) | 1 / 3, so **Not enough data**: "Only 3 of the last 100 PRs came from outside the team." | 44 from repo branches |
| quinn-rs/quinn | 55 / 68 (81%) | 46 / 57 (81%) | 11 from regulars |
| request/request | 12 / 99 (12%) | 6 / 93 (6%) | 6 from regulars |

### Open for newcomers

A short list of issues a first-time contributor could pick up, with an honest note about how sure Merge Odds is that nobody has claimed them.

1. **Find the repo's newcomer labels.** List the repo's labels (one request per 100, at most 2 pages) and keep those that match `good first issue`, `first-timers-only`, `beginner`, `easy`, `up-for-grabs` or `help wanted`. Matching ignores case, `-`/`_` instead of spaces, emoji and `:shortcode:` decoration, and a category prefix (`status: help wanted`, `difficulty/easy`). Longer phrases such as `easy fix` don't match. If a repo has more than 200 labels (microsoft/vscode has over 700), Merge Odds stops listing and asks for GitHub's two default labels, `good first issue` and `help wanted`, by name instead; a probed label is only reported if it returned issues.
2. **Fetch candidates.** One request per matched label, at most 4, highest priority first: `GET …/issues?labels=<name>&state=open&assignee=none&sort=created&direction=desc&per_page=30`. The API ANDs labels, so they can't share a request. Pull requests (which this endpoint also returns) and anything with an assignee are dropped and duplicates merged.
3. **Rank.** Issues with a label other than `help wanted` come first, since that label alone often marks work that isn't beginner-sized. Newest first within each group.
4. **Check for an open PR.** For the first **5** candidates only, read the issue timeline (one request each) and drop the issue if an open PR in the same repo cross-references it. This only happens when the `x-ratelimit-remaining` header from step 2 shows **at least 30** requests left this hour; otherwise nothing is checked.
5. **Show** up to 5 of the rest. Issues that were checked come first; if unchecked ones are also shown, they sit under a "Not checked for open PRs" divider. The note under the list says how many were checked, how many were hidden for having an open PR, and that comments weren't read.

| Shown | Meaning |
| --- | --- |
| Counter next to the title | Open, unassigned issues found with those labels, minus the ones found to have an open PR. A `+` means a label query returned a full page of 30, so there are probably more. |
| Age | Time since the issue was opened. |
| Comment count | From the issue list. Comments aren't read, so "I'm working on this" in a comment isn't detected: that's what the "check the comments" hint is for. |
| Labels | The highest-priority newcomer label; hover `+N` for the rest. |
| "View all" | The same search on github.com: `is:issue state:open no:assignee label:"good first issue","help wanted"`. |

Cost: 1 to 11 extra requests per repo (labels 1–2, label queries 0–4, timelines 0–5), cached with the rest of the panel for 12 hours. With nothing to list, the panel shows one line instead ("No newcomer labels in this repo", "No unassigned open issues labelled …", or "2 newcomer issues found, all with an open PR already"). It can be turned off in the options.

On the recorded fixtures (2026-12-19):

| Repo | Labels used | Candidates | Timelines checked | Hidden (open PR) | Shown |
| --- | --- | ---: | ---: | ---: | --- |
| quinn-rs/quinn | good first issue, help wanted | 20 | 5 | 2 (#2650, #2422) | 3 checked + 2 unchecked |
| astral-sh/ruff | good first issue, help wanted | 2 | 2 | 2 | none: "2 newcomer issues found, all with an open PR already" |
| microsoft/vscode | help wanted (probed; 700+ labels) | 14 | 5 | 5 | 5 unchecked |

### Verdict thresholds

Checked in this order; the first rule that matches wins. The values live in [`src/core/verdict.ts`](src/core/verdict.ts) and the tests pin them.

| Verdict | Rule |
| --- | --- |
| **Likely dormant** | Newest merge in the sample is more than **180 days** old, or nothing was merged and nothing was closed in 180 days. |
| **Long shot** | Nothing in the sample was merged but PRs are still being closed (the project probably lands changes outside GitHub). |
| **Not enough data** | Fewer than **5** closed outside PRs in the sample. |
| **Good bet** | Outside merge rate **≥ 50%**. |
| **Worth a shot** | Outside merge rate **≥ 20%** and < 50%. |
| **Long shot** | Outside merge rate **< 20%**. |

If the median time to merge is over **30 days**, the summary line says reviews are slow, but the label doesn't change.

### Real examples

These are the repos used for the test fixtures, recorded anonymously from the public API on 2026-12-18 (numbers use the v0.2 team rules):

| Repo | Outside merged | Insider merged | Median wait | Open PRs | Last merge | AI policy | Verdict |
| --- | --- | --- | --- | ---: | --- | --- | --- |
| [quinn-rs/quinn](https://github.com/quinn-rs/quinn) | 46 / 57 (81%) | 23 / 26 (88%) | 1.5 days | 99 | same day | Found: "Using AI (LLMs) as tools for coding is welcome…" | **Good bet** |
| [request/request](https://github.com/request/request) (archived) | 6 / 93 (6%) | 7 / 7 | 0.3 days | 25 | 2020-02-11 | none | **Likely dormant** |
| [golang/go](https://github.com/golang/go) | 0 / 100 (0%) | 0 / 0 | n/a | 889 | none in sample | none | **Long shot** (GitHub PRs are imported into Gerrit and closed) |

### Limitations

Read these before trusting a number.

- **Only the last 100 closed PRs are sampled** (the API's maximum page size, and one request). That is a few weeks of history for a busy repo and several years for a quiet one. The panel prints the date the window starts.
- **Open PRs are not in the merge rate.** A repo that leaves outside PRs open for months instead of closing them looks better than it is. The open-PR count and median wait are there to help you spot that.
- **`author_association` is GitHub's label, with GitHub's quirks.**
  - Private org membership is invisible to outsiders, so employees can look like `CONTRIBUTOR`. The [team rules](#who-counts-as-the-team) catch employees who push branches to the repo, which is the usual company workflow. Employees who work from personal forks and have fewer than 3 merges in the sample still count as outside.
  - The label appears to reflect the author's relationship to the repo *now*, not when the PR was opened, so a first-timer whose PR was merged later shows up as `CONTRIBUTOR`. That is why first-timers and returning contributors are grouped together as "outside" instead of being shown separately.
  - Someone given write access after a few PRs moves from "outside" to "insider" retroactively.
- **Projects that merge outside GitHub** (Gerrit, mailing lists, maintainers re-committing patches) show near-zero merge rates even when contributions are welcome. The verdict says so when *nothing* is merged, but partial cases can't be detected.
- **AI policy detection is keyword-based and English-only.** It reads at most three files from `/`, `.github/` and `docs/`. It deliberately ignores phrases like "generated code" without an AI word next to them, because that usually means protobuf output. It can still miss a policy that lives in a wiki or website, or flag a passing mention.
- **"Open for newcomers" is a starting point, not a guarantee.**
  - "Unclaimed" means no assignee and, for checked issues, no open PR in the same repo that cross-references the issue. Claims made in comments ("can I take this?"), PRs linked only through the "Development" sidebar without a mention, PRs in forks or other repos, and work with no PR yet are not detected.
  - An open PR that merely mentions the issue ("related to #123") also hides it, so a few genuinely free issues may be dropped.
  - Only the first 5 candidates are checked, only the first 100 timeline events of each are read, and nothing is checked when fewer than 30 API requests are left (typical after browsing a dozen repos without a token). The panel always says which rows were checked.
  - Only 4 labels and 30 issues per label are queried, newest first, so older issues in a large backlog won't appear. Repos with over 200 labels are only searched for `good first issue` and `help wanted`. Label names outside the list above (`E-easy`, `beginner-friendly`, `low-hanging-fruit`) aren't recognised.
  - Results are cached for 12 hours, so an issue claimed in the meantime still shows until you click Refresh. If the newcomer requests fail (for example, the rate limit runs out partway), the section says it was skipped and that result is cached with the rest of the panel; Refresh retries.
- **The issue banner only sees PRs that mention the issue.** A PR attached through the "Development" sidebar without a mention, or work happening in a fork with no PR, won't show up. Timelines longer than 300 events are truncated.
- **GitHub's page structure changes.** The sidebar is found by GitHub's Primer class names and the "About" heading. If that ever fails, the panel falls back to the floating card instead of disappearing.

### AI policy detection

1. List `/`, and `.github/` and `docs/` if they exist.
2. Pick up to three files: dedicated AI policy files first (`AI_POLICY.md`, `ai-policy.md`, `AI.md`, `LLM_POLICY.md`, `AI_CONTRIBUTIONS.md`, …), then `CONTRIBUTING*` in `/`, `.github/`, `docs/`.
3. Score each line outside code blocks. A heading that names AI and a policy word ("## AI policy") beats a heading that names AI, which beats a body sentence that names AI next to a policy word ("Do not submit AI-generated code"). A sentence that mentions AI with no policy wording ("this library wraps an LLM API") is ignored. The bare word `AI` is matched case-sensitively.
4. Show the paragraph under the best match, truncated, with a link to `file?plain=1#L<line>`.

## Install

### From a release (no build tools needed)

1. Download `merge-odds-v*.zip` from the [latest release](https://github.com/c-tonneslan/merge-odds/releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder.
4. Visit any repository on github.com.

Requires Chrome 116 or newer. Other Chromium browsers that support Manifest V3 should work but are untested.

### From source

```sh
git clone https://github.com/c-tonneslan/merge-odds.git
cd merge-odds
npm ci
npm run build        # outputs dist/
```

Then **Load unpacked** the `dist/` folder as above. `npm run watch` rebuilds on save; click the reload icon on `chrome://extensions` to pick up changes.

### Optional: add a token

Anonymous API access allows 60 requests an hour per IP. A repo costs 4 to 19 requests the first time (3 to 8 with the newcomer list turned off) and nothing for the next 12 hours, so casual browsing is fine without a token. If you browse a lot of repos, click the toolbar icon to open the options and paste a token:

- a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with "Public repositories (read-only)" access, or
- a classic token with **no scopes ticked**.

That raises the limit to 5,000 an hour. When you do hit the limit, the panel says so and shows when it resets.

## Privacy

- **No analytics, no tracking, no remote code.** The extension has no server. Everything it loads is in the package.
- **API calls go only to `api.github.com`**, from the background service worker. The GitHub client rejects any other origin, so the token cannot be sent elsewhere (there is a test for this).
- **The token is stored in `chrome.storage.local`** on your device. It is not synced to your Google account, and the content script never requests it; only the background worker reads it.
- **Cached results** (aggregate numbers, not raw API responses) are kept in `chrome.storage.local` for 12 hours per repo and 15 minutes per issue. "Clear cached results" in the options deletes them.
- **Permissions**: `storage`, and host access to `https://api.github.com/*` and `https://github.com/*`. Nothing else. See [docs/STORE_LISTING.md](docs/STORE_LISTING.md) for the justification of each.

## Architecture

```mermaid
flowchart LR
  subgraph Tab["github.com tab"]
    CS["Content script<br/>route detection, soft-nav handling,<br/>shadow-DOM UI"]
  end
  subgraph Ext["Extension"]
    SW["Service worker<br/>message router, in-flight de-dup"]
    Core["src/core (pure TypeScript)<br/>metrics · verdict · AI policy · timeline · newcomers"]
    Cache[("chrome.storage.local<br/>12h repo / 15m issue cache<br/>token · feature toggles")]
    Opt["Options page"]
  end
  API[("api.github.com")]

  CS -- "runtime.sendMessage<br/>{repo-report | issue-report}" --> SW
  SW -- "result or typed error<br/>(rate_limit + reset time)" --> CS
  SW <--> Cache
  SW --> Core
  SW -- "fetch (token, if set)" --> API
  Opt -- "save token / toggles" --> Cache
  Opt -- "rate-limit check, clear cache" --> SW
```

- **`src/core/`** holds all logic and has no `chrome.*` dependency. The background worker, the fixture recorder and the tests all use it.
- **`src/background/`** is the only place that talks to the network.
- **`src/content/`** finds where to mount, renders into a shadow root, and re-checks on Turbo events, `popstate`, the Navigation API and a throttled `MutationObserver`. Mounting is idempotent: each UI has one fixed host id, a host is only replaced when its key or placement changes, and leftovers from a previous extension version are removed on start. The e2e test checks for exactly one host after soft navigation and back.
- **Styling** uses GitHub's Primer CSS variables (`--fgColor-default`, `--bgColor-muted`, …). Custom properties inherit through shadow roots, so the panel follows light, dark, dimmed and high-contrast themes automatically.

**Bundler: esbuild.** Three entry points need no plugin layer, the build takes about 10 ms, and esbuild emits the IIFE bundles MV3 content scripts require without extra configuration (see [`scripts/build.mjs`](scripts/build.mjs)).

## Development

| Command | What it does |
| --- | --- |
| `npm run build` | Bundle into `dist/` |
| `npm run watch` | Rebuild on change |
| `npm test` | Vitest unit tests (fixtures, no network) |
| `npm run lint` / `npm run typecheck` | ESLint, `tsc --noEmit` |
| `npm run e2e` | Build, launch Chrome for Testing in new headless mode with the extension loaded, visit real GitHub pages, assert on rendered numbers, test soft navigation, and write the screenshots in `docs/screenshots/` |
| `npm run store-images` | Build, then capture the Chrome Web Store screenshots and promo tiles into `docs/store/` from live github.com (see [docs/STORE_LISTING.md](docs/STORE_LISTING.md#images)) |
| `npm run record-fixtures` | Re-record `test/fixtures/` from the live API, anonymously (about 45 requests; `npm run record-fixtures -- --newcomers` records only the 22 newcomer ones) |
| `npm run zip` | Package `dist/` as `merge-odds-v<version>.zip` |

The e2e run visits quinn-rs/quinn, microsoft/vscode and one issue page, which costs about 35 API calls (too many to run twice an hour anonymously). Set `MERGE_ODDS_TOKEN` to have it save a token through the options page first, or `E2E_PROFILE=/some/dir` to reuse a browser profile (and its cache) between runs.

**Tests.** The unit tests run on real API responses recorded from quinn-rs/quinn, request/request and golang/go, plus issue timelines from quinn-rs/quinn#3006, quinn-rs/quinn#2957 and astral-sh/ruff#28063, and the newcomer requests (labels, label queries, timelines) for quinn-rs/quinn, astral-sh/ruff and microsoft/vscode. Responses are trimmed to the fields Merge Odds reads (a full closed-PR page is about 2 MB). The recorder runs the same report builders the extension uses, so the fixtures contain exactly the requests the extension makes.

**CI** runs lint, typecheck, tests and build on every push and PR. Pushing a `v*` tag runs the same checks, zips `dist/` and attaches it to a GitHub Release.

## Contributing

Issues and PRs are welcome, and yes, this repo's own outside merge rate is something I'd like to keep high.

1. Open an issue first for anything bigger than a bug fix, so we can agree on the approach.
2. Keep logic in `src/core/` and cover it with a test. If it depends on API data, add or re-record a fixture rather than hand-writing JSON.
3. Run `npm run check` (lint, typecheck, tests, build) before pushing. If you touch the content script, run `npm run e2e` too.
4. Changing a verdict threshold means updating the table above and the threshold test in the same PR.

AI-assisted contributions are fine. Please read and test what you submit, and be ready to explain it in your own words.

## License

[MIT](LICENSE). Octicons are © GitHub, Inc., used under the MIT license.
