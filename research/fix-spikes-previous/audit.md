# Volume spikes: the "One session on" view was blank (owner report 2026-12-27)

The view rendered only when the kept previous list ("spikes-prev") held rows from an earlier session, and otherwise drew
nothing at all, with no words. It now picks the list with `pickPreviousSpikeList` (src/lib/volume.ts): the kept previous
list when it has rows, otherwise the newest earlier session with rows in the kept spike history, taking that day's own
move from the stored scan (screen_days). When neither exists, the view says so in a sentence. Display only: no test,
register entry or score reads this view. Test: src/lib/volume.test.ts (fallback, empty days skipped, same-day list
skipped, nothing earlier gives null).

## Changelog lines
- fix: The Volume spikes tab's "One session on" view no longer shows a blank page: when the kept previous list is empty it shows the newest earlier session's list from the stored spike history, with each name's move one session on, and says in words when no earlier list is stored yet.
