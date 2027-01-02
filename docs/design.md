# Battle tracker

Status: code-only prototype in this repo (macOS; file, live window and live display capture); see the [README](../README.md). `review.mjs` runs PokéCal's engine on the turn log (step 6) and writes a Markdown review. The decisions are in PokéCal's `docs/DECISIONS.md`: "Scope and product" (2026-10-30) and the split into this repo (2026-12-15).

Pokémon Champions has no replays, so a match can't be reviewed after it ends. The tracker reads a recording of the game screen on the Mac, writes a turn log, shows Speed order and KO checks during play, and keeps the log for a review after the match. It plays the role Hearthstone Deck Tracker plays for Hearthstone, but it reads the video, because the game exposes no logs.

## Uses

| Use | Input | What is known about the opponent |
| --- | --- | --- |
| Tournament companion | A broadcast (YouTube VOD or stream) | Open team sheet: items, abilities, natures, moves; only SP is unknown |
| Review of your own match | A recording of your iPad or Switch | Species from team preview; items, abilities and moves only once revealed |
| Live help | The same capture, read during the match | Same as above; never in official tournaments |

## Pipeline

Everything runs on the Mac. Capture paths: iPad → AirPlay or QuickTime → Mac; Switch → HDMI capture card → Mac; a broadcast → downloaded video.

1. **Pick frames.** Keep "choose actions" screens and frames where the message text changes. Sample at least 1 frame per second; at 1 per 2 seconds, message lines were missed.
2. **Read messages.** OCR the message area and parse the fixed message templates against PokéCal's catalog names (en and zh-TW aliases). Messages carry species, moves, order, effectiveness, crits, KOs, switches, Mega Evolution and item and ability reveals.
3. **Read HP on choose screens**, and (`"hpDuringTurn"` in the profile) also on the plates that come up during a turn, once their number stands still. Use a digits-only OCR pass, and fuzzy-match plate names against the six known species.
4. **Read the opponent's team preview** by matching its icons (`reader/icons.mjs`); it has no text. Done for profiles with an icon layout (`player-zh`, `ipad-zh`), for the first game of a recording only.
5. **Write the turn log** (below).
6. **Calculate locally** with `src/engine/` through `src/data/strategy-tools.js`: Speed order on the current field, damage ranges, and which listed spreads and items fit each observed HP change.
7. **Review after the match.** Claude Code on the Mac reads the turn log as text (a few thousand tokens per match, not the frames) and writes the review. Claude reads a frame only when the reader flags it as unparsed.

Inference rules for the review:

- Test every listed Smogon spread and NCP set for the opponent, not only the top one. For Archaludon the top row is a Timid attacker at 5.8%, while bulky max-HP spreads add up to about 19%.
- State the assumed opponent spread and item, the HP reading behind each claim, and whether a roll or a crit explains it.
- Use your own exact set, and flag a saved set whose stats don't match the game's (the trial found a Politoed paste with 31 HP SP where the game showed 32).

## One game model

`game-state.mjs` is the one place that knows the state of a battle and the rules that say what follows from a line. It takes one event at a time (`apply`) and answers in between: who stands where on each side, who has fainted, who is on the bench, HP where it was read, stat stages, statuses, Mega forms, the field, who has moved this turn, what a move can be aimed at from a place, and whether an event can happen now (`illegal`). It also holds the game's tables: what sets a weather or a terrain, the end-of-turn HP changes with their sizes, the target kinds.

Two users stand on it:

- **The review's loop** (`battle-loop.mjs`): `Battle` extends it. It replays a finished turn log and adds what only a review follows (items, abilities, the boards its rules judge).
- **The parser** (`parse.mjs`): it applies each event as it writes it and reads the state back while it is still deciding. It also tells the state what the turn log has no line for: a status (`{ type: 'status' }`), partners changing places (`{ type: 'swap' }`), and a field message for which no line was written.

This is step 1 of rebuilding the parser so that it needs no rule written for a single observed scenario (`docs/DECISIONS.md`, 2027-01-02). It changes no output. Where the parser and the loop behaved differently before, both ways are kept under their own names, and the parser still keeps some state of its own:

| What | The loop | The parser | Kept as |
| --- | --- | --- | --- |
| The field | as the last choose screen showed it, plus what moves and abilities set since | as the messages told it, from start line to end line; Trick Room counted as five turns | `field` and `told` |
| A place whose plate was not read on a choose screen | empty | whoever stood there before | the parser hands the state that board |
| A Mega form's name | also before the Mega Evolution, where the log names it early | from the Mega Evolution on | `nameNow`, which `Battle` overrides |
| Chilly Reception | does not set snow for the moves after it | names it as the setter of snow | `NOT_IN_THE_LOOP` |
| End-of-turn sizes in percent | a range (a sixteenth is 5, 6 or 7) | one number for a gain and for a Life Orb (6, 25, 10), none for a loss | `sizeFits` and the parser's `deltaOf`; the shares are one table |
| Who has fainted | until a choose screen shows it again, or a Revival Blessing | the state's for who stands where and for a result line that names nobody (`hasNoneLeft`); two counts of its own are left (`endByFaints`, `splitGames`), each with another rule for a sign of life | not moved: marked in the code, it waits for the game boundaries |
| The last move | reset at each choose screen | the same, since step 4 | one |
| HP | the last reading, in percent | worked out after all lines are read (`lastKnown`, `ownMax`) | not moved |
| Names met so far | the Pokémon its events named | also the team preview and the plates of later screens (`known`) | not moved: it is a reading aid |

## Sightings

`sightings.mjs` is the evidence layer between the reader's samples and the parser. The reader samples the message box and the pop-up boxes several times while one text stands there, and each sample is a reading of its own: half typed, whole, with a glyph wrong, scrolled up a line, on its way out. A sighting is one text as it stood on screen:

```
{ kind: 'message' | 'popup', t0, t1,
  reads: [{ t, frame, lines, head, text, x?, conf? }],   every reading, in order; head = the lines that had scrolled out above
  texts: [{ text, reads, weight, first }] }              the distinct texts read, heaviest first
```

- **It knows nothing of the game**: no Pokémon, moves, sides, templates or language. It knows how a text comes to a place on a screen and leaves it. The parser hands it the lines it takes for text and gets sightings back.
- **It drops nothing and chooses nothing.** A garbled read, a half-typed one and the tail of a message on its way out stay in the sighting as reads and as candidates; `weight` (the number of reads that gave the text, less what it lacks of the longest candidate's length) says how much speaks for each.
- **One grouping rule.** A reading belongs to the open sighting when it comes within `SAME_GAP_S` of its last read and is (1) more of what the read before it gave, (2) a text the sighting already gave, but for a slip or, in a message box, with lines under its first line not read, (3) in a message box, the box scrolled: its first lines are the last lines of what stood there, so the lines above go before it (`head`), or (4) what is left of a text the sighting gave: its end in a message box, which scrolls up, its start in a pop-up, which slides back. (5) A reading that is a text the sighting *before* the open one gave, within `SAME_GAP_S` of that sighting's last read, joins the two: the text stood there all the while, and the reads in between were reads of it. Anything else starts a new sighting. A message is compared as one text, a pop-up line by line.
- **Two numbers**, both at the top of the file: `SAME_GAP_S` = 2.5 s, the longest time between two reads of a text that still stands (the reader looks again every 2 s at the latest), and `SLIP_SHARE` = 0.2, the share of the longer line's glyphs in which two reads of it may differ.
- The rule only looks back, and no further than `SAME_GAP_S`: a reading that is still growing (a live capture is parsed again every 2 s) gives the same sightings as before, but for the last two, which can still grow or join.

This is step 2 of the rebuild (`docs/DECISIONS.md`, 2027-01-02). Pop-ups are grouped by it alone. HP plates and choose screens are not sightings yet.

## Turn solver

Step 3 of the rebuild (`docs/DECISIONS.md`, 2027-01-02). The parser no longer decides a line by the line before it. It collects what was seen, and of the accounts the game allows it takes the one that explains most. It has two parts.

### Which message a sighting is

- **Evidence**: a sighting's candidate texts (`texts`), each with the number of reads that gave it.
- **Choices**, made without the game's state: a lighter candidate is a read of a heavier one when it is that text but for a slip or a mark, its start (half typed, or its end not read), or what is left of it as it scrolls out. What is left is read at most `LEAVING_READS` times, so a text read more often is a message of its own. What remains is split into sentences, and the ways one sentence was read are kept side by side (`alts`).
- **Legality**, asked when the sentence's turn comes in the loop over the lines: a way of reading is unfit when it matches no template, names a move or Pokémon the catalog does not have, or says something `GameState.illegal` refuses (a move by, a faint of or a Mega Evolution of a Pokémon that is not on the field). The first fit way is taken. A sentence read only without its end that is unfit is dropped. A sentence whose move or Pokémon is unknown is dropped when a neighbour within `SAME_GAP_S` says the same kind of thing about the same subject and is known: it is that message read badly.
- **Gone from the parser**: the scroll carry, the stray-mark rule, the start-lost rule, the 2.5 s merge of equal sentences, the ±3 s window for unfinished tails, the vote between reads, and the splice of a garbled move line onto the next one.

### Which move a result belongs to

`turn-solver.mjs` (`explain`). A turn is the stretch between two choose screens.

- **Evidence**: the move lines read, and each result: a line that says how a hit went, a knock-out, a critical hit, a miss, a Pokémon that protected itself, a flinch, and an HP drop on a plate that no line explains. Each has its time and the place of the Pokémon it names.
- **Choices**: each result is given to a move whose line was read, to a move nobody read (by a Pokémon of the other side that has yet to move; it is never written to the turn log), or to nothing.
- **Legality**, from `game-state.mjs`: a move reaches only the places its target kind allows; a move for one target has one; one hit on one Pokémon is one HP drop; damage comes from a damaging move; a result follows its move's line; a plate's number starts to run down within `DROP_WINDOW_S` (8 s) of it; no more unread moves on a side than Pokémon that have yet to move.
- **Cost**: one table, `COST` in `turn-solver.mjs`. The cheapest account wins. Where two cheapest accounts give a result to different moves, it is given to none.

| Constant | Value | What an account pays it for |
| --- | --- | --- |
| `UNSEEN_MOVE` | 4 | a move nobody read |
| `UNSEEN_RESULT` | 1 | each result given to such a move |
| `ACROSS` | 1 | a result given to a move across an earlier result that nothing explains |
| `UNEXPLAINED_DROP` | 6 | an HP drop that no move explains |
| `LATE` | 7 | a result given to a move with a later move's line between them, for each such line |
| `OWN_SIDE` | 7 | a move for one target aimed at its user's partner |
| `UNEXPLAINED_LINE` | 8 | a result line that no move explains |
| `LEAVING_READS` | 2 | not a cost: the most reads a message gets as what is left of it |

- **Gone from the parser**: the critical hit patched onto the last hp line, the miss given to the last move, the target added to the last move (with a foe replacing an ally), the bare critical hit given to the foe whose number ran down, the search for the move behind a drop, and the critical hit with no hp line.
- **Not in the solver yet**: what a spread move hit when no line said so, the side a name without "對手的" belongs to, and the pairing of plate steps into one drop. These are step 5.
- The turn log's format did not change. A drop the solver gives to a move is written as the parser already wrote such drops ("HP plate after …", `src: inferred`, `cause: move`).

### Who stands where

Step 4 (`docs/DECISIONS.md`, 2027-01-02). `turn-solver.mjs` (`settle`, `chain`), one side at a time.

- **Evidence**: who stood in the side's two places as the turn began; each line read in it that moves a Pokémon (called back, sent out, fainted, dragged out, partners changing places, a move that takes its user back) or names one that must be on the field (any other line about it); the plates of the choose screen that closes the turn; who was read at 0 HP on two samples; who is seen on a later screen.
- **Choices**: each line is taken as read or left unexplained, and between the lines events nobody read can be assumed: a faint, a call-back before the turn's first move, a way back in the middle of it, a send-out, partners changing places, a choose screen that was missed. A plate of the closing screen is believed or doubted (read wrong, or read as empty).
- **Legality**, from `Places` in `game-state.mjs`: a place holds one Pokémon; only who is on the field moves, faints or leaves; who fainted does not come back, and who is seen later did not faint (a Revival Blessing aside); a call-back comes before the turn's moves and instead of its own; who came in this turn does not move in it, nor come in for itself; a place a faint emptied is filled when the turn's moves are over; a place left alive is filled before the next screen; a side brings four; who was read at 0 HP has fainted.
- **Cost**: the same table. A doubted plate is weighed with the turn after it, whose cheapest chain is counted in, so a name shown on one screen only is a misread when the Pokémon before it acts again and a switch when the newcomer does. Where the cheapest chains differ on a step, that step's place is left open (`slot: null`).

| Constant | Value | What a chain pays it for |
| --- | --- | --- |
| `UNSEEN_OUT` | 3 | a call-back nobody read, before the turn's first move |
| `UNSEEN_IN` | 3 | a send-out nobody read |
| `UNSEEN_FAINT` | 4 | a faint nobody read |
| `UNSEEN_BACK` | 6 | a way back nobody read, in the middle of the turn |
| `UNSEEN_SWAP` | 6 | partners changing places with no line |
| `MISSED_SCREEN` | 5 | a choose screen that was not read: the next turn began |
| `SECOND_MOVE` | 6 | a second move by one Pokémon in one turn |
| `PLATE_MISREAD` | 5 | a plate of the closing screen that names the wrong Pokémon |
| `PLATE_EMPTY` | 6 | a plate of the closing screen that was not read though a Pokémon stands there |
| `OFF_FIELD` | 5 | a line about a Pokémon that the chain does not have on the field, left unexplained |
| `UNEXPLAINED_LINE` | 8 | a line that moves a Pokémon and fits no chain |

- **What is written**: an assumed faint or switch becomes a line of the turn log as before (`src: inferred`; "choose-screen diff" where the next screen shows it, "no line read" where only the HP does). A call-back is placed at the turn's start, anything else before the line that follows it. Nothing is written for a missed screen or a doubted plate.
- **The last turn of a game and a capture that was cut** have no closing screen: the chain then only has to explain the lines and the HP read at 0, and a place two chains disagree on stays open. A side of which nothing is known yet (a capture that starts before its leads are read) takes its first screen as where the game begins.
- **Closed turns**: a turn is settled when its closing screen is read and again when the screen after that is, which is the one look ahead. Parsing prefixes of two saved captures gave the same lines as before this step for every turn before the last two screens.
- **Also by the turn now, not by seconds**: who set a weather or terrain (the last move, send-out or pop-up of the turn that can; else the one Pokémon on the field whose ability does it on entry, written as a `likely` reveal where it could have another ability), the pop-up that says a weather is on when its message was not read, the Life Orb banner before a recoil line, the confusion line before a self-hit, the attacker a Rocky Helmet hurt, and the move behind a knock-out with no result line.
- **Gone from the parser**: `settlePlaces` as a list of cases (a second move means the next turn, a send-out into a full side in the last turn, ways out taken in order, partners shown swapped, "switch if moves follow, else faint", a plate unread or misread for one screen, a Pokémon shown on one screen only), `placesUntold`, `onBoard`, the board kept beside the state's, the last move kept across a choose screen, and the 5 s, 8 s, 10 s and 12 s windows of the setters above.
- **Kept, marked TO BE REMOVED in the code**: the hit a spread move made with no line, the knock-out with no result line, the Rocky Helmet banner and the pop-up of a setting ability are still decided on their own, each from the turn's moves: they assume HP or field events, which are not in the solver's evidence until step 5. `endByFaints` still counts faints itself, because it reads a Pokémon acting after its faint as a misread faint where the review's loop reads it as a replay; that is the game boundaries' question.

## Trial results (2026-10-30)

| Trial | Source | Result |
| --- | --- | --- |
| Broadcast | 2027 Baltimore Regional Masters final, game 1, turns 1–3, read with Claude vision | Observed order and damage pinned Archaludon to Bold 32 HP / 32 Def, not the usage default |
| iPad ladder, zh-TW | QuickTime recording, 2360×1640, Apple Vision OCR (`VNRecognizeTextRequest`, zh-Hant + en-US) | Messages 23 of 23 exact; plate names 7 of 20 (italic font, 1–2 characters off); own HP 10 of 10 with a digits-only pass; opponent HP % 8 of 10 |

Layout of the iPad recording at 2360×1640 (x, y, w, h). The player's side is always left and bottom.

| Region | Box |
| --- | --- |
| Opponent plates (name + HP %) | 1333,47,490,153 and 1823,47,490,153 |
| Your plates (name + current/max HP) | 53,1440,490,153 and 537,1440,490,153 |
| Weather banner with turns left | 390,65,640,60 |
| Message text (1–2 lines, no box) | 150,1130,1250,320 |
| Move list | 1687,891,632,600 |

The 查看狀態 status screen shows every HP, move, PP, ability and item in one frame. Broadcasts need their own crop map because of the overlay and face-cams.

## Turn log format

The turn log is the contract between the reader and the review: the reader can change without changing the review. It is JSON Lines, one event per line, in the order the game shows them.

Every event has `type`, and, when it came from a frame, `t` (seconds into the video), `src` (`ocr`, `vision` or `manual`), `conf` (`sure`, `likely` or `unsure`) and `raw` (the text as read, before matching). Sides are `you` and `opp`; slots are `left` and `right`. Species, moves, items and abilities use English catalog names after matching. A Pokémon shown under a nickname is logged under its species once the reader knows it (the Mega Evolution line names the form; `--team` gives your own from the paste header `Nickname (Species) @ Item`), and the game's `match` line lists the nickname; a nickname nothing identifies stays in `species` as read, with `conf: unsure`.

| `type` | Fields | Notes |
| --- | --- | --- |
| `match` | `schema`, `source`, `language`, `video`, `players`, `yourTeam` (Showdown paste: the team preview's names and items, the player's open team sheet on a broadcast, or the full sets with stat points from your own team sheet in the game's team menu), `oppPreview` (species), `oppSheet` (paste, when open sheets are shown: species, item, ability, nature, moves; no stat points), `nicknames` (per side, nickname as shown → species, only the ones this game used) | First line |
| `turn` | `n`, `field` (`weather`, `weatherTurns`, `terrain`, `trickRoom`, `trickRoomTurns`, `gravity`, `tailwind`, `screens`), `active` (per side and slot: `species`, `mega`, `hp`, `status`) | From the choose screen; `hp` is `{cur, max}` for you and `{pct}` for the opponent. `tailwind` is `{you: true}` / `{opp: true}` and `screens` is `{you: ["Reflect", …], opp: ["Aurora Veil"]}`, both from their start and end messages; `status` (`slp`, `brn`, `par`, `frz`, `psn`, `tox`) from status messages |
| `field` | `what` (`weather`, `terrain`, `trickRoom`, `gravity`, `tailwind`, `screen`), `value` (the weather, the terrain or the screen's name), `side` (Tailwind and screens), `on` (true: it starts, false: it ends), `by` (`side`, `species`, and the `move` or `ability`: who set it, when a move or an ability just before says so), `late` (it was already on when first seen) | A condition of the field or of one side starts or ends, at the message that says so, during the turn. The next `turn` line's `field` holds the same state |
| `lead` | `side`, `slot`, `species` | A Pokémon the battle starts with, at its send-out line, before turn 1; left out for a side whose line was not read. A live capture's game starts here, before its first `turn` |
| `move` | `side`, `slot`, `species`, `move`, `targets`, `missed` | In resolution order; failed and protected moves included. `missed` is there only on a move the game said missed ("沒有擊中…！", "… avoided the attack!", "…'s attack missed!"): the list of the places it missed, written as in `targets` (`["opp.left"]`), and `[]` when the message names no target of the move. A log written before 2027-01-01 has no such field, also where a move missed |
| `hp` | `side`, `slot`, `species`, `from`, `to`, `unit` (`hp` or `pct`), `cause` (`move`, `weather`, `terrain`, `item`, `ability`, `status`, `hazard`, `recoil`, `heal`, `confusion`, `leech-seed`, `bound`, `curse`, …), `crit`, `effect` (`super`, `resisted`, `immune`), and with some causes `item`, `status`, `weather` or `hazard` | Damage and healing |
| `faint` | `side`, `slot`, `species` | |
| `switch` | `side`, `slot`, `out`, `in` | |
| `mega` | `side`, `slot`, `species`, `form` | |
| `reveal` | `side`, `species`, `item` or `ability` | First time it shows |
| (any line of a disguised stay) | `shownAs` | A Zoroark under Illusion: once the game proves that a stay on the field was Zoroark's (`disguise.mjs`: the "illusion wore off" line, or, with a Zoroark on that side's team, a move the shown Pokémon cannot learn), every line of that stay names Zoroark as `species` (`in` / `out` on a `switch`, and the entry in a `turn` line's `active`) and carries `shownAs`, the Pokémon the game showed. Lines after the disguise broke carry none. A stay that is not proven stays as it was read |
| `stat` | `side`, `slot`, `species`, `stages` (`{atk: 1, def: 1}`) | From messages |
| `end` | `winner` (`you`, `opp`, or null when only a forfeit or a draw was seen, or a broadcast's win screen that did not settle who won; with `src` `inferred` when no result was read but all four of the other side fainted), `forfeit` (true when a side forfeited), `draw` (true for a draw) | Last line of each match; a live session holds one `match` … `end` run per match, with `game` numbering them |

Example, turn 2 of the iPad trial:

```json
{"type":"turn","n":2,"t":198,"src":"ocr","conf":"sure","field":{"weather":"rain","weatherTurns":4,"terrain":"psychic"},"active":{"you":{"left":{"species":"Rillaboom","hp":{"cur":207,"max":207}},"right":{"species":"Golisopod","mega":true,"hp":{"cur":175,"max":175}}},"opp":{"left":{"species":"Blastoise","hp":{"pct":100}},"right":{"species":"Indeedee","hp":{"pct":100}}}}}
{"type":"switch","t":200,"src":"ocr","conf":"sure","side":"you","slot":"left","out":"Rillaboom","in":"Politoed"}
{"type":"mega","t":203,"src":"ocr","conf":"sure","side":"opp","slot":"left","species":"Blastoise","form":"Blastoise-Mega"}
{"type":"move","t":204,"src":"ocr","conf":"sure","side":"you","slot":"right","species":"Golisopod","move":"Protect","targets":[]}
{"type":"move","t":206,"src":"ocr","conf":"sure","side":"opp","slot":"left","species":"Blastoise-Mega","move":"Water Spout","targets":["you.left","you.right"]}
{"type":"hp","t":207,"src":"ocr","conf":"sure","side":"you","slot":"left","species":"Politoed","from":197,"to":22,"unit":"hp","cause":"move","effect":"resisted"}
{"type":"hp","t":208,"src":"ocr","conf":"sure","side":"you","slot":"left","species":"Politoed","from":22,"to":71,"unit":"hp","cause":"item"}
{"type":"reveal","t":208,"src":"ocr","conf":"sure","side":"you","species":"Politoed","item":"Sitrus Berry"}
```

Golisopod's HP, the weather turns and the timestamps are illustrative; the switch, move order and HP changes are the trial's.

## Open questions

- How the tracker shows its results during play (the tracker app with its Replay page is in [ui.md](ui.md); the overlay over the live picture too): a PokéCal page reading the capture through `getUserMedia`, or a native Mac window. A browser page needs OCR without adding a dependency to the app.
- Sprite matching for the opponent's team preview: which sprite set and size match the game's art.
