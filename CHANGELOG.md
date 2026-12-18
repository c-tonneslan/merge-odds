# Changelog

## 0.2.0

- **More accurate outside merge rate.** A PR GitHub labels as outside now counts as team when it was opened from a branch in the repo itself (that needs write access) or when its author has 3+ merged PRs in the sample. Company repos where employees' org membership is private no longer look like they welcome outside PRs: microsoft/vscode goes from 91% "outside" merges to "Not enough data: only 3 of the last 100 PRs came from outside the team." See [Who counts as the team](README.md#who-counts-as-the-team).
- The panel footer says how many PRs were counted as team.
- The "Not enough data" summary now says how many of the sampled PRs came from outside.
- Cached results from 0.1 are dropped on update, so no numbers computed the old way are shown.

## 0.1.0

- First release: repo panel, issue banner, options page.
