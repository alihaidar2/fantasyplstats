# What the recap checker checks, and what it can't

Every recap passes `checkRecap` (`src/lib/recap/checker.ts`) before it is published. It uses no AI. A second model then reads the wording, because the checker can't see all of it. Nobody has to read a recap for it to go live, so the list of what the checker can't see is also what to look at if one seems wrong.

## What it checks

1. **Fields** (`card-fields.ts`). Each figure on a card must be the same field in the results that card cites.
   - matches: home club, away club and each side's goals
   - transfers: net transfers with their direction, minutes, and a run of that very kind and length
   - every card: the player's own points this gameweek with their sign, never a captain's doubled score; ownership at this gameweek's deadline
   - captaincy: the player FPL names as most captained; tiles "as captain" and "as Triple Captain" are two and three times that player's points
   - numbers: the average, highest score, top score, goals, matches, hauls, defensive contributions, transfers and chips are matched to their label
2. **Numbers in text.** Each must be in a cited result, be a figure of the stat named beside it, belong to the player named, and be from the gameweek the sentence means. It must also mean the same: a scoring run isn't a run of blanks, transfers in aren't out, a price rise isn't a fall. Number words count up to the hundreds.
3. **Words** (`claims.ts`), refused only when the results say otherwise:
   - who blanked (2 points or fewer), hauled (8 or more), scored, assisted or didn't play, when the word follows the name
   - which club won, lost or drew, and who beat whom
   - who was the most or the most vice-captained, and "his best score of the season"
   - "blanked" or "hauled" in a players card's title, for everyone on it
4. **The tracked managers and the creators** (`pick-claims.ts`). A sentence about either must be in one of its fixed forms, with the count, total, action and player of one row of a result. What it adds about the player ("and blanked", "and got an assist") must not be contradicted. Claims about managers that no result can back are refused: "everyone else captained him", "six of them sold him", "top managers avoided him", "most managers captained him". The verb needs a player straight after it, so "both kept clean sheets" and "every side dropped points" are football. "Many sold him" (or "bought") is held against his net transfers: they must go that way, by 100,000 or more. With no player named in the sentence, or no net transfers in the results, it passes.
5. **Names**, length, betting words, links and quotations, as before. A name in capitals is refused.

## How it is tested

`test/recap/mutations.test.ts` takes the 16 published recaps and the sample and changes one field at a time: about 3,700 changes, such as sides swapped, signs, directions, another player or a neighbour's figure. All are refused. It also adds one to each number in the free text and turns words such as "beat" and "blanked" into their opposites: 261 changes, two of which pass (below). Every published recap passes unchanged. Recaps from Gameweek 17 on are not in this test (`LAST_GAMEWEEK` in `test/recap/published.ts`), so a gap in the checker can't hold back a true recap.

## The second reader

The checker can't see everything (the list below). So a second model, not the one that wrote the recap, reads the finished recap against the same results and lists anything they contradict or don't support (`src/lib/recap/review.ts`). It has to quote the recap's own words, and an answer that can't be used is never a pass. If it finds something, the recap is written once more; if it finds something again, nothing is published and the run fails with its reasons. A published recap says which model read it (`review`).

It is a model, so it can miss things. Try it with Actions, Recap, `review_only`: it reads published recaps, which it should pass, and copies with one planted mistake each, which it should catch.

## What the checker can't see

- **Two players in one sentence.** A number may be either's. "The rush for Ødegaard brought just 3 points, while those who sold B.Fernandes ..." passes, because B.Fernandes had 3 bonus points.
- **A word far from its name**, or said with "he", "his owners" or "the pair". "Groß ended a run of hauls" passes: it isn't read as a claim about this gameweek.
- **A score in a sentence, either way round.** "The 1-4 win at Brentford" is how the results are written, so 4-1 is accepted there too. The matches card itself is strict.
- **"A goal", "an assist", "a clean sheet", "booked", "sent off", "penalty save"** without a number.
- **Rank and rarity:** "the top score of the gameweek", "the lowest average of the season", "the second most-owned", "hardly anyone had them", "his first goal".
- **Reasons and feelings:** "rewarded", "punished", "thanks to", "at home", "in the last minute".
- **A club's league points or form** given for the wrong club in a sentence of its own.
- **Vague amounts:** "half of all managers", "nearly a third", "thousands".
- **Claims about managers in words not foreseen.** Talk of owners, buyers and sellers in general ("many managers owned him", "those who trusted him") passes unchecked, and a new way of saying "the best managers did this" could too.
- **A number with no stat word** ("finished on 9"): it only has to be one of the player's figures.

## When a good recap is refused

The writer gets each problem in words, with the right figure when the results have it, and one more try. If that fails too, nothing is published and the run fails.

The stricter rules were run on every submission the writer has made for the published gameweeks: the 16 accepted and the 7 rejected. They added no refusal to any. With 23 submissions that is no proof: the true rate could still be about one in eight a submission, and then two tries would both have to fail. The likeliest causes are an unusual word order for a result ("Brentford, beaten by Newcastle, ...") and a figure of speech such as "blanked" or "sank" used for something else.

To publish anyway: run Actions, Recap again (a new try writes a new text), or read the refusal in the run's log and correct the rule.
