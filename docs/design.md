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
| `cant` | `side`, `slot`, `species`, `reason` (`flinch`, `par`, `slp`, `frz`) | A Pokémon that could not move, at the message that says so: it flinched ("…畏縮了，無法使出招式！", "… flinched and couldn't move!"), is fully paralysed ("…因身體麻痺而無法行動！", "… is paralyzed! It can't move!"), asleep ("…正在呼呼大睡。", "… is fast asleep.") or frozen ("…因凍住了而無法行動！", "… is frozen solid!"). One shape for every reason; a confused Pokémon that hits itself is the `hp` line with cause `confusion` it always was. Other reasons the game gives (Taunt, infatuation, recharging) write no line. A log written before 2027-01-01 has no such line |
| `roll` | `side`, `slot`, `species`, `what` (`confusion`, `hits`, `item`, `protect`), and with it `n` (`hits`), `item` (`item`), `failed` (`protect`) | A message the game shows only where it rolled for something, so that the chance can be counted (Totals). `confusion`: a confused Pokémon goes to move ("…正在混亂中！", "… is confused!"), each time; the `hp` line with cause `confusion` follows when it hit itself. `hits`: how often the move before it hit, on its user ("擊中了３次！", "The Pokémon was hit 3 times!"). `item`: a Quick Claw ("…用了先制之爪後，行動變快了！", "… can act faster than normal, thanks to its Quick Claw!") or a Focus Band ("…用氣勢頭帶撐住了！", "… hung on using its Focus Band!") worked, each time, where `reveal` is written once. `protect`: a Protect-like move used in the turn after one worked ("…擺出了防守的架勢", "… protected itself!") or, with `failed: true`, did not ("但是，沒有效果", "But it failed!"); the first of a run writes none. A log written before 2027-01-01 has no such line |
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
