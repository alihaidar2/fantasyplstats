# fantasyplstats data

Data kept by workflows, not code. This branch shares no history with `master`, is never merged and is never deployed.

- `deadlines/<season>/gw<NN>.json`: what FPL showed before each gameweek's deadline, written by the Deadline archive workflow. See `docs/deadline-archive.md` on `master`.
- `prices/<season>/<YYYY-MM>.json`: every player's price after each night's changes, written by the Price record workflow.
- `top-managers/<season>/gw<NN>.json`: how many of the top 1,000 and proven managers own, start, captain, buy and sell each player, written by the Top managers workflow. Counts only.
- `creator-calls/<season>/gw<NN>.json`: what FPL creators said before each deadline, written by the Creator calls workflow. The site publishes the newer of this and `content/creator-calls/` on `master`.
- `recaps/<season>/gw<NN>.json`: the AI recap of each gameweek, written by the Recap workflow. The site publishes the newer of this and `content/recaps/` on `master`.

`docs/data-branch.md` on `master` describes everything here. Don't edit these files by hand or rewrite this branch's history: each commit is one capture.
