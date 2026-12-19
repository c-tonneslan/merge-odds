# Chrome Web Store listing

Copy-paste material for the Chrome Web Store developer dashboard. Upload the zip from the GitHub Release (`merge-odds-v<version>.zip`), which is `dist/` with `manifest.json` at the root.

## Store listing tab

**Name**

```
Merge Odds
```

**Summary** (132 characters max; this is 121)

```
See if a GitHub repo actually merges outside pull requests, and whether an issue is already taken, before you contribute.
```

**Category**: Developer Tools

**Language**: English

**Description**

```
Before you spend a weekend on a pull request, find out whether the project merges work from people like you.

Merge Odds adds a small panel to every GitHub repository page, styled to match GitHub in light and dark mode:

• Outside vs insider merge rate: how many of the last 100 closed pull requests from non-members were merged, next to the rate for maintainers and members.
• Median time to merge for outside pull requests.
• Open pull request backlog and the date of the last merge, with a "dormant" flag after 180 quiet days.
• AI contribution policy: if the CONTRIBUTING file or an AI policy file mentions AI tools, LLMs, Copilot or AI-generated code, you see the sentence and a link to the exact line.
• Open for newcomers: up to 5 unassigned issues labelled "good first issue", "help wanted" and similar, with age, comment count and labels. The newest ones are checked for an open pull request that already references them, and the panel tells you exactly which were checked.
• A one-line verdict (Good bet, Worth a shot, Long shot, Likely dormant) with thresholds published in the project README.

On issue pages, a banner warns when open pull requests already reference the issue (with links) or when someone is assigned, so you don't duplicate work.

Why: an analysis of 4,750 pull requests across 24 popular repositories found that the author's relationship to the project was the strongest predictor of a merge. Org members merged at 87%, prior contributors at 69%, and first-time contributors at 2%. That varies hugely between projects, and the numbers are public, but GitHub doesn't show them. Merge Odds does.

Private by design:
• No analytics, no tracking, no ads, no remote code.
• It only talks to api.github.com, from the extension's background worker.
• An optional GitHub token (for higher rate limits) is stored only on your device and only sent to api.github.com. Public repos need a token with no scopes.
• Results are cached on your device for 12 hours.

Open source under the MIT license: https://github.com/c-tonneslan/merge-odds
```

### Images

All in [`docs/store/`](store/), at the exact sizes the store asks for, as 24-bit PNG with no alpha channel. The screenshots are real captures of the unpacked extension in Chrome for Testing on live github.com (signed out), with a caption band added on top; the promo tiles are built from crops of the same real panel. Regenerate them with `MERGE_ODDS_TOKEN=$(gh auth token) npm run store-images` (`e2e/store.mjs`). The token goes into a throwaway profile only; the options page screenshot comes from a second, fresh profile with no token saved.

| Store slot | File | Size | Shows |
| --- | --- | --- | --- |
| Screenshot 1 | `store/1-repo-panel.png` | 1280×800 | quinn-rs/quinn: the panel in the repo sidebar, "Good bet", outside vs insider merge rates, AI policy quote |
| Screenshot 2 | `store/2-not-enough-data.png` | 1280×800 | microsoft/vscode: "Not enough data: only N of the last 100 PRs came from outside the team" |
| Screenshot 3 | `store/3-issue-banner.png` | 1280×800 | quinn-rs/quinn#3006: the banner listing open PRs that already reference the issue |
| Screenshot 4 | `store/4-newcomers.png` | 1280×800 | quinn-rs/quinn: "Open for newcomers" with checked and unchecked issues |
| Screenshot 5 | `store/5-options.png` | 1280×800 | The options page, no token saved |
| Small promo tile | `store/promo-small-440x280.png` | 440×280 | Icon, name, and the real verdict and rate cards |
| Marquee promo tile | `store/promo-marquee-1400x560.png` | 1400×560 | Icon, name, tagline, and the real panel and newcomer list |

Upload the screenshots in that order. The numbers in them are whatever GitHub returned on the day they were captured (2026-12-19).

**Icon**: `public/icons/icon-128.png`

**Homepage URL**: `https://github.com/c-tonneslan/merge-odds`

**Support URL**: `https://github.com/c-tonneslan/merge-odds/issues`

## Privacy practices tab

**Single purpose description**

```
Merge Odds shows, on GitHub repository and issue pages, whether a repository is likely to accept a pull request from an outside contributor whether an issue is already being worked on, and which beginner-labelled issues look free to pick up, using data from GitHub's public API.
```

**Permission justifications**

`storage`

```
Stores the user's settings (which features are on), an optional GitHub personal access token the user enters on the options page, and a 12-hour cache of computed per-repository statistics so the extension doesn't repeat GitHub API requests. All data stays in chrome.storage.local on the user's device.
```

Host permission `https://api.github.com/*`

```
The extension's only data source is the GitHub REST API. The background service worker requests a repository's closed and open pull requests, its CONTRIBUTING and AI-policy files, its labels and open issues with newcomer labels, and issue timelines, to compute the statistics shown on the page. If the user saved a token, it is sent only to this host.
```

Host permission `https://github.com/*`

```
Needed to run the content script that displays the statistics panel on GitHub repository pages and the banner on GitHub issue pages. The content script reads the page URL to know which repository or issue is open and inserts its UI; it does not read or send page content.
```

**Remote code**

```
No, I am not using remote code. All JavaScript is bundled in the package. The extension makes JSON requests to api.github.com and never executes code from them.
```

**Data usage**. Tick these:

- [x] **Authentication information**: the optional GitHub personal access token the user enters. Stored locally and sent only to api.github.com to authenticate API requests.
- [x] **Website content**: the extension reads public data from the GitHub API (pull request metadata, contribution docs, labels, open issues, issue timelines) for the repository the user is viewing. Only the URL of the current github.com page is used to decide what to fetch.

Leave every other category unticked (no personally identifiable information, health, financial, personal communications, location, web history or user activity is collected).

Then certify all three statements:

- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL**: `https://github.com/c-tonneslan/merge-odds#privacy`

## Distribution tab

- Visibility: Public
- Regions: All regions
- Pricing: Free
