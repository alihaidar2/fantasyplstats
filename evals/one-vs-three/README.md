# One gameweek or three

The test in `docs/transfer-solver.md` ("One gameweek or three") of how far ahead the squad planner's Best plan should look by default.

| File | What it does |
| --- | --- |
| `fit.py` | Fits the minutes trees and the priors again for each past season without that season. It reads the minutes study's tables (`evals/minutes-model/README.md`), which are not in this repository. |
| `../../scripts/eval-horizon.ts` | Prepares each season's deadlines, follows the policies and adds them up. |
| `summary.json` | What it came to. The figures on the page are tested against it. |

The seasons' files are the public vaastav archive in the shape of the site's snapshot (`bootstrap.elements`, `events`, `fixtures` and each player's match rows). They are not in this repository either.
