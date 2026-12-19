# Changelog

## 0.3.0

- **Open for newcomers.** The repo panel lists up to 5 open, unassigned issues labelled "good first issue", "help wanted", "beginner", "easy", "first-timers-only" or "up-for-grabs" (any case or spelling variant the repo uses), with age, comment count and labels, plus a "View all" link to the same search on GitHub. See [Open for newcomers](README.md#open-for-newcomers).
- The newest 5 candidates are checked for an open PR that already references them (one timeline request each, only while at least 30 API requests are left this hour). Issues with one are hidden; the panel says which rows were checked and which weren't, and reminds you that comments weren't read.
- New option to turn the section off (on by default). It costs 1 to 11 extra API requests per repo, cached for 12 hours with the rest of the panel.
- Cached results from 0.2 are dropped on update, since reports gained the new section.
- Fixed "1 months ago" in relative dates.
- The e2e test now checks the newcomer section, re-captures the microsoft/vscode screenshot, and no longer doubles a token already saved in a reused profile.

## 0.2.0

- **More accurate outside merge rate.** A PR GitHub labels as outside now counts as team when it was opened from a branch in the repo itself (that needs write access) or when its author has 3+ merged PRs in the sample. Company repos where employees' org membership is private no longer look like they welcome outside PRs: microsoft/vscode goes from 91% "outside" merges to "Not enough data: only 3 of the last 100 PRs came from outside the team." See [Who counts as the team](README.md#who-counts-as-the-team).
- The panel footer says how many PRs were counted as team.
- The "Not enough data" summary now says how many of the sampled PRs came from outside.
- Cached results from 0.1 are dropped on update, so no numbers computed the old way are shown.

## 0.1.0

- First release: repo panel, issue banner, options page.
