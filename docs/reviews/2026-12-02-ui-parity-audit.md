# The legacy UI parity audit

Date: 2026-12-02. Ephemeral (a review). Read-only; it decides nothing.

R-618 rules: "The overhaul's screens reproduce the legacy app's layout, keys
and wording. A difference needs a reason: a new feature, or a defect in the
legacy app. Each difference is listed in the manual." This audit lists every
difference found between the legacy full-screen UI (`apps/cli` over `cli/*`
and `domain/*`) and the overhaul's (`overhaul/cli-adapter`), screen by
screen, so the owner can rule on each.

## Method

- Both codebases read: the legacy `cli/shell`, `cli/casting-ui`,
  `cli/history-ui`, `cli/playground-ui`, `cli/viewer-core`, `cli/readout`;
  the overhaul's `src/viewer/*` and `src/commands/*-full-screen.ts`, and its
  wording modules, whose doc comments name "today's" wording for most
  strings.
- Both sides drawn through ink-testing-library at 100 × 32 and 80 × 24, with
  each side's own fakes: the legacy save mocked, the legacy Journal a folder
  of invented v1 files; the overhaul's real Oracle and bundled Catalogue
  over `recordingPorts` with the `x-zhi-x` and `all-moving` fixtures. No
  bin was run; no `consultations/` folder was read. Probe files were
  deleted afterwards.
- Frames below are trimmed; `|` marks the right edge where it matters.
  Queries are invented (the Greyfen Hold style).
- Not drawn, read from code: the overhaul's empty Journal and its keep
  failure; the legacy Playground's save strip.

**Licensed by** names the manual section, Ruling or ADR that decides the
difference; "none" means none was found; a difference that the overhaul's
own comments mark "New" with no ruling behind it is counted unlicensed.
**L** = licensed (a deliberate overhaul feature or a ruled change),
**U** = unlicensed (drift). Where a ruling licenses a difference but R-618's
walk-through asks for the opposite, the row says so; the owner decides.

---

## 1. Home (`hexagram`)

Legacy, 100 × 32:

```
 hexagram


                                             易　筮　占
                                         黑窗問易　受命終端
                                            ──── ◇ ────
                             ▗▖ ▗▖▗▄▄▄▖▗▖  ▗▖ ▗▄▖  ▗▄▄▖▗▄▄▖  ▗▄▖ ▗▖  ▗▖
                             ▐▌ ▐▌▐▌    ▝▚▞▘ ▐▌ ▐▌▐▌   ▐▌ ▐▌▐▌ ▐▌▐▛▚▞▜▌
                             ▐▛▀▜▌▐▛▀▀▘  ▐▌  ▐▛▀▜▌▐▌▝▜▌▐▛▀▚▖▐▛▀▜▌▐▌  ▐▌
                             ▐▌ ▐▌▐▙▄▄▖▗▞▘▝▚▖▐▌ ▐▌▝▚▄▞▘▐▌ ▐▌▐▌ ▐▌▐▌  ▐▌
                               Yijing Yarrow Oracle in your terminal


                                           8  ━━━   ━━━
                                           7  ━━━━━━━━━
                                           8  ━━━   ━━━
                                           7  ━━━━━━━━━
                                           8  ━━━   ━━━
                                           7  ━━━━━━━━━
                                               既濟
                                    Chi Chi / After Completion


                                  › New interactive consultation        <- bold inverse bar
                                      New random consultation           <- bold bright white
                                      New manual consultation
                                           Browse history
                                             Playground


  ↑/↓ nav · Enter select · Esc quit                                    <- dim; last row blank
```

Overhaul, 100 × 32:

```
 易筮占                                   <- bold yellow
 黑窗問易，受命終端
 Yijing Yarrow Oracle                     <- dim

 ━━━   ━━━
 ━━━━━━━━━
 ━━━ ✕ ━━━                                <- yellow
 ━━━   ━━━
 ━━━━○━━━━                                <- yellow
 ━━━━━━━━━

 > Cast a Consultation · Virtual Division <- bold
   Cast a Consultation · Automatic Division
   Cast a Consultation · Physical Division
   Record a Consultation
   Browse the Journal
   Explore a Transformation
 (13 blank rows)
 ↑↓ move · Enter choose · Esc quit                    <- dim
 Divide the stalks on screen, Round by Round.         <- bold grey
```

At 80 × 24 the legacy screen clips its top (seal, motto) and its bottom
(`Browse history` and `Playground` are not drawn at all); the overhaul fits
all six items.

| #   | Aspect                         | Legacy                                                                                                                                                                         | Overhaul                                                                                                  | Licensed by                                                                     | Kind              | L/U |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------- | --- |
| H1  | Title line                     | `hexagram`, bold grey, top row                                                                                                                                                 | none                                                                                                      | none                                                                            | layout            | U   |
| H2  | Placement                      | the whole block centred horizontally and vertically; 2 blank rows between blocks                                                                                               | top-left; 1 blank row between blocks; the gap pooled above the footer                                     | none                                                                            | layout            | U   |
| H3  | Identity lines                 | `易　筮　占` (white, ideographic spaces), `黑窗問易　受命終端` (grey), divider `──── ◇ ────`, 4-row `HEXAGRAM` wordmark (white), `Yijing Yarrow Oracle in your terminal` (grey) | `易筮占` (bold yellow), `黑窗問易，受命終端`, `Yijing Yarrow Oracle` (dim)                                | R-600 Q-20 (ADR-0014's three lines) — but R-618 asks "Home at close parity"     | wording, colour   | L\* |
| H4  | Banner Figure                  | a random Hexagram (crypto RNG), redrawn each cycle: still half, then its Moving Lines pulse bold red ↔ dim red, then flip into the next Hexagram                               | one fixed Figure `[7,9,8,6,7,8]`; each Moving Line alternates its own glyph with its changed one, yellow  | none ("the banner's own")                                                       | behaviour, colour | U   |
| H5  | Banner values and name         | each Line's value digit (`8  ━━━   ━━━`), then the Hexagram's Chinese name and Wilhelm–Baynes English name, grey                                                               | no digits, no name                                                                                        | none                                                                            | layout, wording   | U   |
| H6  | Menu labels                    | `New interactive consultation`, `New random consultation`, `New manual consultation`, `Browse history`, `Playground`                                                           | `Cast a Consultation · Virtual Division`, `… · Automatic Division`, `… · Physical Division`, `Record a Consultation`, `Browse the Journal`, `Explore a Transformation` | R-331 (glossary terms on screen)                                                | wording           | L   |
| H7  | Record item                    | none                                                                                                                                                                           | 4th item                                                                                                  | R-333; manual §6.8                                                              | behaviour         | L   |
| H8  | Focused item                   | `› ` + bold inverse bar padded two spaces; others bold bright white                                                                                                            | `> ` + bold; others plain                                                                                 | none (ADR-0010 needs a text mark; both have one)                                | colour, layout    | U   |
| H9  | Key hints                      | ` ↑/↓ nav · Enter select · Esc quit`                                                                                                                                           | `↑↓ move · Enter choose · Esc quit`                                                                       | none                                                                            | wording           | U   |
| H10 | Footer bottom line             | blank                                                                                                                                                                          | the focused item's one-sentence note (`Divide the stalks on screen, Round by Round.`)                     | none (marked "New")                                                             | wording           | U   |
| H11 | Physical on a short terminal   | opens the manual flow at any height (it then draws broken, see P14)                                                                                                            | refuses on `Enter`, note `Physical Division needs a terminal at least 32 rows tall; yours is N.`          | manual §2 Height, §6.5; ADR-0010                                                | behaviour         | L   |
| H12 | Esc label in an item from Home | every item's footer names the destination: `ESC Home` / `Esc: Home`; the discard box says "…and return to Home."                                                              | items keep their own command's `Esc quit`, `Confirming quits and keeps nothing.`, though Esc returns to the menu | R-600 Q-11/12 decides the hand-off, not the wording: none                       | wording           | U   |
| H13 | 80 × 24                        | top and two items clipped (legacy defect)                                                                                                                                      | all fits                                                                                                  | legacy defect                                                                   | layout            | L   |

\*H3 is licensed by R-600 Q-20, which R-618's "close parity" may override.

Home: **13 differences, 5 licensed (H3\*, H6, H7, H11, H13), 8 unlicensed
(H1, H2, H4, H5, H8, H9, H10, H12).**

---

## 2. Casting screens (shared chrome of all three Division Methods)

### 2.1 The Query block and the moment the Casting completes

Legacy, every stage (query typed, casting, saving, done) — 4 rows, never
changing:

```
 1| Consultation · random
 2| QUERY:
 3|
 4| ▌ Should the granary at Greyfen Hold be rebuilt?
 5|
 6|  <1> Casting
```

Overhaul, while the Query is typed and the Casting plays back — 2 rows:

```
 1| Consultation · Automatic Division
 2| ▌ Will the Westmill embassy succeed?
 3|
 4|  <1> Casting
 5|                                                       █
 6| CASTING:
 ...
30| ╰──────────────────────────────────────────────╯
31| Space: skip   Esc: quit   Ctrl+C: quit   ▲ 1–20 of 33 ▼ ...
32| Casting in progress ·  ■■■■■■■■■■■■■■■■■□  17/18
```

then, the frame after `Keeping the Consultation…`, once kept — 5 rows:

```
 1| Consultation · Automatic Division
 2| QUERY:
 3|
 4|   Will the Westmill embassy succeed?
 5|   2026-11-05 07:45
 6|
 7|  <1> Casting  ·  <2> Transformation  ·  <3> Standing Hexagram  ·  <4> Emerging Hexagram
 ...
31| Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc quit   ▲ 1–22 of 33 ▼ ...
32| …/journal/2026-11-05--01M6N7A22R4T7V2M5N6P0R1S2K.md.
```

The tab bar drops from row 4 to row 7 and the Casting tab's viewport loses
three rows (`1–25 of 33` while keeping, `1–22 of 33` once kept). See (a).

### 2.2 Playback, prompts and footer

Legacy slider, Virtual (`hexagram-interactive`):

```
 ╭──────────────────────────────────────────────────────────╮
 │        Line 1/6 · Cast 1/3: — Press SPACE to part the stalks        │
 │                                                          │
 │          ▕░░░░░░░░█░░░░░░░░░░░░░░░░░░░░░░░░░░░░░▏          │
 │                                                          │
 │   Stalks: 49 | Left Heap:  ⠇ | Right Heap:  ⠹ + 1 suspended   │
 ╰──────────────────────────────────────────────────────────╯
 SPACE: part   </>: pan   Esc: quit   Ctrl+C: quit   ▲ 15–30 of 30 ▼ ...
 Casting in progress ·  □□□□□□□□□□□□□□□□□□  0/18
```

Overhaul slider, Virtual:

```
 │       Line 1/6 · Round 1/3 — press Space to divide the stalks       │
 │          ▕░░░░░░░░░█░░░░░░░░░░░░░░░░░░░░░░░░░░░░▏          │
 │  Stalks: 49 | Left Heap:  ⠏ | Right Heap:  ⠏ | Hung Stalk: 1  │
 Space: divide   </>: pan   Esc: quit   Ctrl+C: quit   ▲ 16–33 of 33 ▼ ...
```

After `Space` the legacy row reads `Left Heap:  9 | Right Heap: 39 + 1
suspended` and the counter stays `0/18`; the overhaul's reads `Left Heap: 10
| Right Heap: 39 | Hung Stalk: 1` and the counter is already `1/18`.

| #   | Aspect                                | Legacy                                                                                                      | Overhaul                                                                                                     | Licensed by                                               | Kind            | L/U |
| --- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------- | --------------- | --- |
| C1  | Title                                 | `Consultation · random` / `· interactive` / `· manual`                                                      | `Consultation · Automatic Division` / `Virtual` / `Physical`                                                 | R-331                                                     | wording         | L   |
| C2  | Query block before keeping            | `QUERY:` heading, blank, box, blank (4 rows)                                                                | box, blank (2 rows); no heading                                                                              | none                                                      | layout          | U   |
| C3  | Query block once kept                 | unchanged: the same 4 rows, the box glyph `▌` (dim) kept, Query bold white                                 | `QUERY:`, blank, Query indented 2 (no `▌`), Divined At, blank (5 rows): a 3-row shift                       | R-520 (Divined At under the Query); the shift: none; R-618 asks for no shift | layout          | U   |
| C4  | Divined At on the casting screens     | never shown; only inside the saved file's name in the footer (`consultation-2026-11-02T21-14-05+0800.md`)    | under the Query once kept                                                                                    | R-520, manual §5 — R-618 Q1 A: "where the legacy app put it" | layout          | U\* |
| C5  | Placeholder                           | `Enter your query for the oracle.`                                                                          | `Enter your Query.`                                                                                          | R-331 for "Query"; dropping "for the oracle": none         | wording         | U   |
| C6  | Query hint                            | `Type your query and press Enter.`                                                                          | `Type your Query and press Enter.`                                                                           | R-331                                                     | wording         | L   |
| C7  | Blank Query + Enter                   | nothing                                                                                                     | the blank-Query line in the footer                                                                           | manual §6.3 ("a blank Query is refused")                  | behaviour       | L   |
| C8  | Esc at the Query box, Query typed     | quits                                                                                                       | asks `Leave this Query?` box                                                                                 | none (manual §6.1 lists a Casting in progress or an unkept Consultation only) | behaviour       | U   |
| C9  | Table scroll while the Query is typed | top (`▲ 1–23 of 30`, the `CASTING:` heading and Line 6 shown); jumps to Line 1 when casting starts          | bottom (`▲ 9–33 of 33`) from the start                                                                       | manual §6.1 covers the Casting only: none                 | behaviour       | U   |
| C10 | Ledger header and lines               | one header row `爻Line │ 變Cast │ 蓍Stalks │ … 扐Odd │ 掛Held │ 歸…`                                         | two rows (Chinese over English), `Round`, `Remainder`, `Hung Stalk`, `Set-aside`; `Division Method: …` line | manual §5; ADR-0027; R-331                                | layout, wording | L   |
| C11 | Slider and status-box titles          | `Line 1/6 · Cast 1/3: — parting the stalks` / `— Press SPACE to part the stalks`                             | `Line 1/6 · Round 1/3 — the machine divides the stalks` / `— press Space to divide the stalks`              | R-331                                                     | wording         | L   |
| C12 | Heaps row                             | `Right Heap: 39 + 1 suspended` (the Hung Stalk apart)                                                       | `Right Heap: 39 \| Hung Stalk: 1` (the Hung Stalk inside the Right Heap, as the ledger's 右 Heap)            | R-331 for the term; the value's change: none               | wording         | U   |
| C13 | Spinners                              | left and right counter-rotate (`⠇` / `⠹`)                                                                   | both turn the same way, same glyph (`⠏` / `⠏`)                                                               | none                                                      | behaviour       | U   |
| C14 | Progress count                        | counts a Round once its Pick has been shown                                                                 | counts it at the Division, while the Pick is shown                                                          | none                                                      | behaviour       | U   |
| C15 | Typed reveal (Automatic, typed input) | `Casting in progress` / `Casting · Line 1/6 · Cast 3/3 — parting the stalks` / `Press SPACE to skip the reveal.` | `Automatic Division in progress` / `Line 2/6 · Round 1/3 — the machine divides the stalks` / `Press Space to skip the rest.` | R-331                                                     | wording         | L   |
| C16 | Typed Pick box (Virtual)              | 2 blank rows above; `Line 1/6 · Cast 1/3` / `Divide the stalks. Pick a number from 1 to 47:` with the digits typed on that row (4-row box) | 1 blank row; `Line 1/6 · Round 1/3` / `Divide the stalks: type a Pick from 1 to 47:` / the digits on a row of their own (5-row box) | R-331 for the terms; the layout: none                      | layout, wording | U   |
| C17 | Key hints while dividing              | `SPACE: skip`, `SPACE: part`, `Enter: commit`                                                               | `Space: skip`, `Space: divide`, `Enter: divide`                                                              | R-331; manual §6.3 names the key `Space`                  | wording         | L   |
| C18 | Footer while keeping                  | `Esc: quit   Ctrl+C: quit` + `Saving consultation…`                                                         | no key hints (only the scroll status) + `Keeping the Consultation…`                                          | R-331 for the words; the empty key line: none (its comment says "as today") | wording, layout | U   |
| C19 | Kept line                             | `Consultation output saved to <path relative to cwd>.`                                                      | `Consultation kept in <absolute path>.`, cut at its start                                                    | R-534 Q-25 (absolute path), R-331                         | wording         | L   |
| C20 | Keep failure                          | `Save failed: <message> · Press r to retry`                                                                 | `The Journal cannot be written. Press r to retry.`, own key hints, `Discard this Consultation?` box         | manual §6.1; R-350                                        | wording         | L   |
| C21 | Abandon box                           | `Discard this consultation?` / `The cast in progress has not been saved.` / `Confirming will discard it and quit.` (or `…return to Home.`) / `Press Y to discard · N to keep casting` | `Abandon this Casting?` / `The Casting in progress will not be kept.` / `Confirming quits and keeps nothing.` / `Press Y to quit · N to go on` | R-331 for "Casting"; the rest: none                        | wording         | U   |
| C22 | Tabs once kept, no Moving Line        | two: `<1> Casting · <2> Standing Hexagram`                                                                  | four always                                                                                                  | manual §3 Range (X之X like any other), §5                 | behaviour       | L   |
| C23 | Box and key-line placement            | box above the key line, key line and bottom line the last two rows                                         | same                                                                                                         | —                                                         | —               | =   |

\*C4 is licensed by R-520 but R-618 Q1 A moves it; it is counted unlicensed
here because R-618 is the later ruling.

Casting chrome: **22 differences, 10 licensed, 12 unlicensed.**

### 2.3 Physical Division (`hexagram-manual`)

Legacy, first Round:

```
 │                Line 1/6 · Cast 1/3 · Step 1/4                 │
 │                                                               │
 │UNPARTED STALKS:    49                                         │
 │         ┌───────────┴──────────┐                              │
 │┌── LEFT HEAP ────┐    ┌── RIGHT HEAP ───┐                     │
 ││  Piles          │    │  Piles       ?  │        How many piles of 4 stalks in the LEFT heap? │
 ││  Fours     × 4  │    │  Fours     × 4  │        (valid 0 to 12)
 ││  ─────────────  │    │  ─────────────  │
 ││  Subtotal    0  │    │  Subtotal    0  │        ┌─────────────┐
 ││  Remainder + ?  │    │  Remainder + ?  │        │             │
 ││                 │    │  Suspended + 1  │        └─────────────┘
 ││  ─────────────  │    │  ─────────────  │
 ││  Total       0  │    │  Total       1  │        ● ○ ○ ○
 ...
 │MISSING STALKS      48                                         │
 │                                                               │
 │                                             Shift+Tab: go back│
 ╰───────────────────────────────────────────────────────────────╯
 Enter: commit   Tab/Shift+Tab: field   Esc: quit   Ctrl+C: quit   · ?: help ...
```

Overhaul, first Round:

```
 │Line 1/6 · Round 1/3 — transcribe the four counts              │
 │                                                               │
 │ROUND STALKS:       49                                         │
 │         ┌───────────┴──────────┐                              │
 │┌── LEFT HEAP ────┐    ┌── RIGHT HEAP ───┐        How many piles of four in the left heap? │
 ││  Piles          │    │  Piles        ? │        (0 to 12)
 ││  Fours      × 4 │    │  Fours      × 4 │
 ││  ─────────────  │    │  ─────────────  │        ┌─────────────┐
 ││  Subtotal     0 │    │  Subtotal     0 │        │             │
 ││  Remainder  + ? │    │  Remainder  + ? │        └─────────────┘
 ││                 │    │  Hung Stalk + 1 │
 ││  ─────────────  │    │  ─────────────  │        ● ○ ○ ○
 ...
 │MISSING STALKS      48                                         │
 │                                                               │
 │Type the four counts, then press Enter.                        │
 ╰───────────────────────────────────────────────────────────────╯
 Enter: commit   Tab/Shift+Tab: count   ?: help   </>: pan   Esc: quit   Ctrl+C: quit ...
```

| #   | Aspect                     | Legacy                                                                                               | Overhaul                                                                                                     | Licensed by                                            | Kind            | L/U |
| --- | -------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ | --------------- | --- |
| P1  | Form title                 | centred, `Line 1/6 · Cast 1/3 · Step 1/4`                                                            | left, `Line 1/6 · Round 1/3 — transcribe the four counts`; no step                                          | R-331 for "Round"; centring and the step: none          | layout, wording | U   |
| P2  | Diagram labels             | `UNPARTED STALKS:`, `Suspended + 1`                                                                  | `ROUND STALKS:`, `Hung Stalk + 1`                                                                            | R-331                                                  | wording         | L   |
| P3  | Count prompts              | `How many piles of 4 stalks in the LEFT heap?`, `How many leftover stalks in the LEFT heap?`        | `How many piles of four in the left heap?`, `What Remainder is left in the left heap?`                      | R-331 for "Remainder"; the rest: none                   | wording         | U   |
| P4  | Range hint                 | `(valid 0 to 12)`                                                                                    | `(0 to 12)`                                                                                                  | none                                                   | wording         | U   |
| P5  | Right pane placement       | prompt beside the `Piles` row; input box beside Subtotal–Suspended; step dots beside `Total`        | everything three rows higher: prompt beside the heap cards' title row, dots beside the lower rule            | none                                                   | layout          | U   |
| P6  | Heap card numbers          | digit two columns from the card edge (`Piles       ?  `)                                             | one column from the edge (`Piles        ? `), `Remainder  + ?`                                              | none                                                   | layout          | U   |
| P7  | Strip, incomplete          | blank, with `Shift+Tab: go back` right-aligned                                                       | `Type the four counts, then press Enter.`; no go-back hint                                                  | manual §6.5, R-339 (neutral placeholder); dropping the go-back hint: none | wording, layout | L/U |
| P8  | Strip texts on failure / pass / resolved | `Left heap has no remainder — …`, `Suspended sum (1 + 1 + 1) = 3, expected 5 or 9`, `Press Enter to commit`, `→ next cast: 44 unparted`; conservation by the gauge's colour only | `✗ The left Remainder is 0, not 1 to 4: …`, `✗ The Set-aside, … is not 5 or 9: …`, `✗ The counts make 45 stalks, not 49.`, `✓ Every check passes. …`, `✓ Pick 21. The next Round has 44 stalks.` | manual §6.5, R-339, R-383                              | wording         | L   |
| P9  | Check order                | conservation before Set-aside                                                                        | Set-aside before conservation                                                                                | manual §4, ADR-0011                                    | behaviour       | L   |
| P10 | Key hints                  | `Enter: commit   Tab/Shift+Tab: field   Esc: quit   Ctrl+C: quit   · Ctrl+R rewind line   · ?: help` | `Enter: commit   Tab/Shift+Tab: count   Ctrl+R: retract Line   ?: help   </>: pan   Esc: quit   Ctrl+C: quit` | R-331 for "retract Line"; `field`→`count`, order and the pan hint: none | wording         | U   |
| P11 | Resolved Round             | `Resolved.` / `Enter to advance (or wait 2.5 s)`; same key hints                                     | `Round resolved.` / `Press Enter to go on, or wait.`; key hints `Enter: go on   Esc: quit   Ctrl+C: quit`    | none (marked "New")                                    | wording         | U   |
| P12 | `?` help                   | a full screen of its own: title `Manual casting · the yarrow-stalk procedure`, a long guide quoting the 繫辭 with English renderings, its own footer with a scroll status | a box in place of the form, casting chrome kept: `Physical Division · the four counts`, a short glossary-only guide, its hint inside the box | quotes: the no-scripture rule (agents never transcribe it) — a source from the owner is needed; the box layout: none | layout, wording | U   |
| P13 | Help footer                | `↑↓ scroll · PgUp/PgDn page · g/G ends · ? or Esc close`                                             | same words, inside the box                                                                                   | —                                                      | layout          | (in P12) |
| P14 | Under 32 rows              | drawn anyway, broken: the title overwritten by `QUERY:`, the strip and footer off-screen             | refused at start; mid-Casting a notice replaces the form                                                     | manual §2, §6.5; R-339 (legacy defect)                 | behaviour       | L   |

Physical: **13 differences (P13 folded into P12), 5 licensed (P2, P8, P9,
P14, and P7's placeholder), 8 unlicensed (P1, P3, P4, P5, P6, P10, P11, P12;
P7's dropped go-back hint is part of P10's).**

Virtual and Automatic have no screen differences beyond 2.1–2.2.

---

## 3. Browse the Journal (`hexagram-history`)

Legacy list:

```
 Past Consultations · consultations/ · 2 consultations · 1 unreadable
 [2026-12-02 15:42] Will Steward Aelric's embassy to Westmill succeed?        <- inverse bold bar,
                    #2 坤 K’un                                                <-   both lines
 [2026-12-02 15:42] Should the granary at Greyfen Hold be rebuilt before winter?
                    #1 乾 Ch’ien ──▶ #44 姤 Kou                               <- arrow bold red
 [unreadable — missing-frontmatter]                                          <- bold red
                    /…/legacy-journal/cons…                                   <- dim
 ...
  ▲ 1–3 of 3 ▼   ↑/↓ nav · PgUp/PgDn page · g/G first/last · Enter load · / filter · ^D delete · E…
  ../../legacy-journal/consultation-2026-12-02T15-42-50+0800.md
```

Overhaul list:

```
 Journal · 2 consultations · 1 unreadable

 > [2026-11-05 07:45] Will the Westmill embassy succeed?                     <- bold cyan
       #1 乾  ──▶ #2 坤                                                       <- dim
   [2026-11-02 21:14] Will the ford hold?
       #63 既濟
   [unreadable] 2026-10-01--broken.md
       it has no frontmatter
 ...
 ↑↓ move · PgUp/PgDn page · g/G ends · Enter open · / filter · r record · Ctrl+D delete · Esc quit
 …/journal/2026-11-05--01M6N7A22R4T7V2M5N6P0R1S2K.md
```

Filter, legacy then overhaul:

```
 Past Consultations · …                     Journal · 2 consultations · 1 unreadable
                                            Filter: gran█   0 matches
 Filter gran_                     1 match     No Consultation has a Query containing the filter.
                                            ...
 [2026-12-02 15:42] Should the granary…
```

| #   | Aspect                        | Legacy                                                                                                           | Overhaul                                                                                                   | Licensed by                                                     | Kind            | L/U |
| --- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | --------------- | --- |
| B1  | Title                         | `Past Consultations · consultations/ · N consultations · M unreadable` (M only when > 0)                         | `Journal · N consultations · M unreadable`                                                                 | manual §5 (the browse list)                                     | wording         | L   |
| B2  | Row under the title           | the list starts at once                                                                                          | one blank row                                                                                              | none                                                            | layout          | U   |
| B3  | Focused row                   | bold inverse bar across both lines, the full width; no marker                                                    | `> ` marker, first line bold cyan, second line dim                                                         | none (ADR-0010 asks for a non-colour mark; inverse is one)       | colour, layout  | U   |
| B4  | Other rows' colour            | date grey, Query bold bright white; arrow and Emerging bold red; unreadable bold red                             | plain; second line dim; nothing red                                                                         | none                                                            | colour          | U   |
| B5  | Second line                   | indented 19 (under the Query), `#1 乾 Ch’ien ──▶ #44 姤 Kou`                                                     | indented 4, `#1 乾  ──▶ #44 姤`                                                                            | manual §5 example; R-341                                        | layout, wording | L   |
| B6  | Unreadable row                | `[unreadable — <reason>]` over the full path                                                                     | `[unreadable] <file name>` over the reason                                                                 | manual §5, §6.7 (listed apart); the form: none                   | wording         | U   |
| B7  | Footer key line               | starts with the list's scroll status `▲ 1–3 of 3 ▼`, then the hints                                             | hints only; no list scroll status                                                                          | none                                                            | layout          | U   |
| B8  | Key hints                     | `↑/↓ nav · PgUp/PgDn page · g/G first/last · Enter load · / filter · ^D delete · ESC quit`                       | `↑↓ move · PgUp/PgDn page · g/G ends · Enter open · / filter · r record · Ctrl+D delete · Esc quit`        | R-333 for `r record`; the rest: none                            | wording         | U   |
| B9  | Filter row                    | blank, `Filter gran_` with the match count right-aligned, blank                                                  | `Filter: gran█   N matches`, no blank rows                                                                 | none                                                            | layout, wording | U   |
| B10 | Esc in the filter             | first clears the text (filter stays, `Esc close filter`), second closes                                          | one Esc clears and closes                                                                                  | manual §6.7 "Escape clears it" (ambiguous)                      | behaviour       | U?  |
| B11 | Filter hints                  | `Esc clear filter · Enter load · ^D delete`                                                                      | `↑↓ move · Enter open · Ctrl+D delete · Esc clear filter`                                                  | none                                                            | wording         | U   |
| B12 | No match                      | blank list                                                                                                       | `No Consultation has a Query containing the filter.`                                                       | none (marked "New")                                             | wording         | U   |
| B13 | Delete box                    | `Delete consultation` / row / path / `This permanently deletes the file — it cannot be undone.` / `Press Y to delete · N to cancel` | `Delete this Consultation?` / row / `Deleting is permanent: only a Deletion Record of it is kept, so a merge never brings it back.` / `Press Y to delete · N to keep it` | manual §6.7 (Deletion Record); path dropped and prompt: none     | wording         | L/U |
| B14 | Ctrl+D on an Unreadable row   | deletes it                                                                                                       | refused, footer names the file                                                                             | R-336                                                           | behaviour       | L   |
| B15 | After a deletion              | `✓ Deleted <path>`                                                                                               | `Consultation deleted; its Deletion Record is kept.`                                                       | manual §6.7                                                     | wording         | L   |
| B16 | Opened Readout title          | `Consultation · loaded 2026-12-02 15:42` — the date-time in the title                                            | `Consultation · Physical Division` (or `· Recorded`); the date-time under the Query instead                | R-520 — R-618 Q1 A: "where the legacy app put it"               | wording, layout | U\* |
| B17 | Opened Readout Query block    | `QUERY:`, blank, `▌ query`, blank                                                                                | `QUERY:`, blank, `  query`, `  date-time`, blank                                                           | R-520                                                           | layout          | L\* |
| B18 | Opened key hints              | `… · Esc back to history`                                                                                        | `… · Esc back`                                                                                             | none                                                            | wording         | U   |
| B19 | Opening a drifted file        | rewrites it, notice `✓ Body refreshed; data unchanged.`                                                          | never writes                                                                                               | manual §6.7; ADR-0046                                           | behaviour       | L   |
| B20 | Empty Journal (code)          | centred `No consultations yet.` / `Run hexagram-random or hexagram-interactive first.`; `ESC quit`               | as list rows: `The Journal holds no Consultation yet.` / `Press r to record one, or cast one with …`; `r record · Esc quit` | R-333 for `r`; the rest: none                                   | wording, layout | U   |
| B21 | From Home                     | `ESC Home`                                                                                                       | `Esc quit` (see H12)                                                                                       | none                                                            | wording         | (H12) |

\*B16 and B17 move together under R-618 Q1 A (see (a)).

Browse: **20 differences (B21 counted under H12), 7 licensed (B1, B5,
B14, B15, B17, B19, and B13's permanence sentence), 13 unlicensed (B2, B3,
B4, B6, B7, B8, B9, B10, B11, B12, B16, B18, B20).**

---

## 4. Record a Consultation (overhaul only)

The legacy app has no Record form; the form is a new feature (R-333, manual
§6.8). Its differences are from the pattern every other screen in both apps
follows: the key line and the bottom line are the screen's last two rows,
and any box sits above the key line.

Overhaul, 100 × 32, `Esc` after a refused `Enter`:

```
 1| Record a Consultation
 ...
17|   Type 6, 7, 8 or 9, or step with ←/→. ↑↓ choose the Line.
18|
19| ✗ Divined At needs a date that exists, written YYYY-MM-DD.
20| Enter: record   Tab/Shift+Tab: field   Esc: back   Ctrl+C: quit
21| ╭─────────────────────────────────────────────────╮
22| │Leave without recording?                         │
23| │What is typed has not been kept.                 │
24| │Confirming leaves the form and keeps nothing.    │
25| │Press Y to discard · N to go on                  │
26| ╰─────────────────────────────────────────────────╯
27|   (rows 27–32 blank)
```

At 80 × 24 the same frame overflows and Ink squeezes it: row 1 reads
`  ecord a Consultation`, the `Query` label and box swap places, and `Line 6`
is not drawn.

| #   | Aspect                    | Pattern (legacy, other screens)                         | Overhaul Record form                                                         | Licensed by                         | Kind      | L/U |
| --- | ------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------- | --------- | --- |
| R1  | Key line                  | second-to-last row                                      | right under the form (row 19 or 20), blank rows below                        | none; R-618 asks for the very bottom | layout    | U   |
| R2  | Confirmation box          | above the key line                                      | below it                                                                     | none; R-618 asks for above           | layout    | U   |
| R3  | Bottom line               | always present (path, progress, note)                   | none                                                                         | none                                | layout    | U   |
| R4  | Refusal line              | (in the bottom line on other screens)                   | above the key line, moving it down a row                                     | none                                | layout    | U   |
| R5  | 80 × 24 with the box      | —                                                       | overflow corrupts the frame                                                  | defect                              | layout    | U   |
| R6  | Line keys                 | (Playground's, section 5)                               | `↑↓` choose the Line, `→` steps 6→7→8→9, as the overhaul's Playground but for Shift | manual §6.8 "set as in the Playground" | keys      | follows G2–G3 |

Record: **5 unlicensed differences from the shared pattern (R1–R5)**; R6
changes with the Playground's.

---

## 5. Explore a Transformation (`hexagram-playground`)

Legacy, 100 × 32, after `→` on Line 1:

```
 Playground
        Standing Hexagram                           Emerging Hexagram
        7  ━━━━━━━━━  （上, 6th）                   7  ━━━━━━━━━  （上, 6th）
        7  ━━━━━━━━━  （五, 5th）                   7  ━━━━━━━━━  （五, 5th）
        7  ━━━━━━━━━  （四, 4th）                   7  ━━━━━━━━━  （四, 4th）
        7  ━━━━━━━━━  （三, 3rd）                   7  ━━━━━━━━━  （三, 3rd）
        7  ━━━━━━━━━  （二, 2nd）                   7  ━━━━━━━━━  （二, 2nd）
      › 9  ━━━━○━━━━  （初, 1st）─────────────────▶ 8  ━━━   ━━━  （初, 1st）

        #1 乾（qián）                               #44 姤（gòu）
        Ch’ien / The Creative                       Kou / Coming to Meet
        ─────────────────────────                   ─────────────────────────
        Upper: 乾 Qián (Heaven)                     Upper: 乾 Qián (Heaven)
        Lower: 乾 Qián (Heaven)                     Lower: 巽 Xùn (Wind, wood)

      MOVING LINE 1                                                    █
      (Scripture)                                                      █
        初九：潛龍，勿用。                                               █
        ...
  Tab focus ↑ · ⇧Tab focus ↓ · SPACE flip · ←/→ cycle · 6/7/8/9 type · </> pan · ↑↓ scroll · g/G
 ends · Del undo · r reset · S save · ESC quit
```

(The key line wraps onto two rows at both sizes, pushing the save-status
line off at 100 × 32: a legacy defect.)

Overhaul, 80 × 24, after `→` on Line 1 and `Shift+↑`, `9`:

```
 Playground · Explore a Transformation
   Line 6  7 Young Yang
   Line 5  7 Young Yang
   Line 4  7 Young Yang
   Line 3  7 Young Yang
 > Line 2  9 Old Yang
   Line 1  8 Young Yin
   Type 6, 7, 8 or 9, or step with ←/→. Shift+↑↓ choose the Line.

  <1> Transformation  ·  <2> Standing Hexagram  ·  <3> Emerging Hexagram
 TRANSFORMATION:
   Standing Hexagram                           Emerging Hexagram
   ...
 Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc quit   ▲ 1–11 of 18 ▼
 Nothing in the Playground is kept.
```

| #   | Aspect                        | Legacy                                                                                                                                            | Overhaul                                                                                                     | Licensed by                                                          | Kind              | L/U |
| --- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ----------------- | --- |
| G1  | Title                         | `Playground`                                                                                                                                      | `Playground · Explore a Transformation`                                                                      | none (marked "New")                                                  | wording           | U   |
| G2  | Choosing a Line               | `Tab` up, `Shift+Tab` down, wrapping 6 ↔ 1                                                                                                         | `Shift+↑` up, `Shift+↓` down, stopping at 6 and 1                                                            | R-600 Q-1 — overridden by R-618 Q2 A                                 | keys              | U   |
| G3  | Stepping a value              | `→` 7 → 9 → 8 → 6 → 7, `←` the reverse, wrapping                                                                                                   | `→` 6 → 7 → 8 → 9 → 6, `←` the reverse                                                                       | none — R-618 Q2 A                                                    | keys, behaviour   | U   |
| G4  | `Space`                       | flips polarity: 7 ↔ 8, 9 ↔ 6                                                                                                                       | nothing                                                                                                      | none                                                                 | keys              | U   |
| G5  | Digits 6–9                    | set the chosen Line and move the focus up one (a typing run); `Del`/`Backspace` undoes the run's last digit; `Esc` reverts the run before it quits | set the chosen Line only; no advance, no undo                                                                | none                                                                 | keys, behaviour   | U   |
| G6  | `r`                           | resets to 乾, focus Line 1                                                                                                                         | nothing                                                                                                      | none                                                                 | keys              | U   |
| G7  | `S` save                      | a save strip keeping a Consultation with no Casting                                                                                               | none                                                                                                         | ADR-0026; manual §6.6                                                | behaviour         | L   |
| G8  | Line input display            | the Figure itself is the input: two Figures side by side, each Line with its value, glyph and position label, `›` on the chosen Line, an arrow from each Moving Line to its changed Line; names (Chinese, pinyin, Wade-Giles/Wilhelm) and Trigrams under each | six text rows `Line N  V Name` with `> ` on the chosen one, a hint row; the Figures appear only inside the Transformation tab | none (R-618: "more visual", two panes)                               | layout            | U   |
| G9  | Passages                      | a panel under the Figures, only when exactly one Line moves                                                                                       | the three-tab Readout, every Applicable Passage                                                              | ADR-0024; R-600 Q-2; manual §5, §6.6                                 | layout, behaviour | L   |
| G10 | `↑↓ PgUp PgDn`                | scroll the passages panel a page at a time (`↑` and `PgUp` alike)                                                                                 | scroll the active tab a row (`↑↓`) or a page                                                                 | manual §6.1                                                          | keys              | L   |
| G11 | `Tab`, `1`–`3`                | `Tab` chooses the Line                                                                                                                            | `Tab` changes tab; `1`–`3` jump to a tab                                                                     | manual §6.1 — clashes with G2 under R-618                            | keys              | L\* |
| G12 | Moving-line pulse             | Moving Lines pulse (540 ms)                                                                                                                       | still                                                                                                        | none                                                                 | behaviour, colour | U   |
| G13 | Footer                        | one key line of every key, wrapping; the save status                                                                                              | the Readout's `Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc quit`; `Nothing in the Playground is kept.`; the Line keys only in the hint row | none                                                                 | wording, layout   | U   |
| G14 | From Home                     | `ESC Home`                                                                                                                                        | `Esc quit` (see H12)                                                                                         | none                                                                 | wording           | (H12) |

\*G11 is licensed now but cannot stand beside a legacy `Tab` that chooses
the Line; R-618's walk-through answers it with `E` and `V` panes.

Playground: **13 differences (G14 under H12), 4 licensed (G7, G9, G10,
G11\*), 9 unlicensed (G1–G6, G8, G12, G13).**

---

## 6. Help overlays, too-short notices, confirmations, error lines

All are listed in their screens above: the Physical help (P12), the
too-short notices (H11, P14), the confirmations (C8, C21, B13, R2), and the
keep's lines (C18–C20). One more:

| #  | Aspect                              | Legacy                               | Overhaul                                          | Licensed by           | Kind      | L/U |
| -- | ----------------------------------- | ------------------------------------ | ------------------------------------------------- | --------------------- | --------- | --- |
| E1 | Errors after the screen closes      | the full error with its stack        | one line on stderr                                | manual §6.1; R-350    | wording   | L   |

## Totals

| Screen                 | Differences | Licensed | Unlicensed |
| ---------------------- | ----------- | -------- | ---------- |
| Home                   | 13          | 5        | 8          |
| Casting chrome (all 3) | 22          | 10       | 12         |
| Physical's own         | 13          | 5        | 8          |
| Browse                 | 20          | 7        | 13         |
| Record (pattern)       | 5           | 0        | 5          |
| Playground             | 13          | 4        | 9          |
| Errors                 | 1           | 1        | 0          |
| **All**                | **87**      | **32**   | **55**     |

Rows marked L/U are split as their notes say. Licensed by R-331 means the
change is a glossary term only; the words around it are often counted in
the same row's unlicensed part.

---

## Answers

### (a) The Divined At on the casting screens, and the layout shift

**Legacy.** The casting screens never show the date-time. The Query block
is four rows, `QUERY:`, a blank, the `▌` box with the Query, a blank, and it
stays exactly the same from the empty Query box through casting, saving and
done. The only date-time on a casting screen is inside the saved file's name
in the footer's bottom line once saved
(`Consultation output saved to consultations/consultation-2026-11-02T21-14-05+0800.md.`).
The legacy app shows a Consultation's date-time in two places only: each
browse row's `[YYYY-MM-DD HH:mm]`, and the **title line** of a Consultation
opened from history, `Consultation · loaded 2026-12-02 15:42`. So "where the
legacy app put it" is the title line, as the opened Readout has it; on a
fresh Casting the legacy title never carried it.

When the last Line completes, the legacy screen does not shift at its top:
the prompt box goes and the Casting table grows into its rows (`▲ 1–16 of
30` to `▲ 1–23 of 30`), the footer goes from the progress bar to `Saving
consultation…` to the saved line, and the tab bar gains its tabs in place.

**Overhaul.** Until the Consultation is kept the Query block is two rows,
the box and a blank, with no `QUERY:` heading. Once kept, the casting
Viewer swaps the box for the Readout's Query section
(`casting-viewer-shell.tsx`, `queryText` from `sections.query` when the stage
is unlocked), which is `QUERY:`, a blank, the Query, the Divined At
(R-520), a blank: five rows. The tab bar drops three rows, from row 4 to
row 7, and the Casting viewport loses three rows. The cause is twofold: the
heading the legacy app always drew is drawn only after keeping, and the
Divined At line exists only once there is a Divined At, which is read from
the Clock when the Casting completes (R-532). The opened Readout in the
Journal browser draws the same five rows from the start, so it does not
shift.

To follow the legacy app (R-618 Q1 A): draw `QUERY:`, blank, box, blank
from the first frame, keep the `▌` glyph once kept, and put the Divined At
in the title line (`Consultation · Automatic Division · 2026-11-05 07:45`,
by analogy with `Consultation · loaded …`) for both a fresh Casting and an
opened one. This needs the owner's word on R-520, whose "on the line below
the Query" covers the Ink Readout too, and on the title's exact form.

### (b) The legacy Playground's Line keys and layout

- **Choosing a Line**: `Tab` moves the focus up a Line (1 → 2 → … → 6) and
  `Shift+Tab` down; both wrap, 6 → 1 and 1 → 6. The focus opens on Line 1.
- **Stepping a value**: `→` steps 7 → 9 → 8 → 6 → 7, wrapping;
  `←` the reverse, 7 → 6 → 8 → 9 → 7. The order is by polarity, yang (7, 9)
  then yin (8, 6) (`domain/core/src/line-semantics.ts`, `CYCLE_FORWARD`).
- **`Space`** flips polarity, keeping moving-ness: 7 ↔ 8, 9 ↔ 6.
- **Digits** `6`–`9` set the chosen Line and move the focus up one, so six
  digits typed bottom-up set the whole Figure; `Del`/`Backspace` undoes the
  run's last digit; `Esc` with a run open reverts the run; with none, it
  quits (or returns Home).
- **`r`** resets to 乾 (all 7), focus Line 1. `S` saved (gone by ADR-0026).
- **`↑↓`, `PgUp/PgDn`, `g/G`** scroll the passages panel; `<`/`>` pan the
  figures.
- **Layout ("more visual")**: the Figures are the input. Standing and
  Emerging side by side, each Line `7  ━━━━━━━━━  （上, 6th）`, the chosen
  Line marked `›` left of its value, an arrow `──▶` from each Moving Line to
  its changed Line in the Emerging Figure, Moving Lines pulsing; under each
  Figure its number, Chinese name with pinyin, Wade-Giles / Wilhelm title,
  and Upper and Lower Trigrams. Below, a passages panel, shown only when
  exactly one Line moves (ADR-0024 replaces that rule).

**Overhaul**: `Shift+↑`/`Shift+↓` choose, stopping at 6 and 1 (R-600 Q-1);
`→` steps 6 → 7 → 8 → 9 → 6; digits set without advancing; no `Space`, `r`,
undo or revert; the Lines are six text rows above a three-tab Readout. The
Record form shares `line-stepping.ts`, so it changes with the Playground
(manual §6.8).

R-618's walk-through also asks for two bordered panes, `E` and `V`, and
`↑↓` in both panes. None of that is legacy: the legacy screen has one pane,
and its `↑↓` scroll the passages. Inside a Line pane, `↑↓` choosing the
Line would replace the legacy `Tab`/`Shift+Tab`; the owner should say which
pair chooses the Line there, and whether `Tab` keeps changing the Readout's
tabs in the `V` pane.

### (c) The legacy Home menu

- **Frame**: the borderless `ScreenShell`; title `hexagram` in bold grey on
  row 1; no borders anywhere.
- **Content**, centred both ways: the identity block (`易　筮　占` white;
  `黑窗問易　受命終端` grey; `──── ◇ ────` grey; a 4-row block-letter
  `HEXAGRAM`, white; `Yijing Yarrow Oracle in your terminal` grey), two
  blank rows, the animated banner (six rows `value  bar`, the value grey and
  the bar bold grey; Moving Lines bold red ↔ dim red; then the Hexagram's
  Chinese name and Wilhelm–Baynes English name, grey), two blank rows, the
  menu.
- **Menu**: five items, `New interactive consultation` (focused at start),
  `New random consultation`, `New manual consultation`, `Browse history`,
  `Playground`; the focused one `› ` + label + two spaces in bold inverse,
  the others two-space indented in bold bright white; centred.
- **Keys**: `↑`/`↓` wrap; `Enter` opens; `Esc` quits; `Ctrl+C` quits. Each
  opened screen labels its `Esc` as `Home`.
- **Footer**: ` ↑/↓ nav · Enter select · Esc quit` dim, then a blank row.
- **Banner pace**: a still half and a pulsing half, each 2160 ms
  (`--banner-interval-ms`), ticked at 108 ms; a new random Hexagram each
  cycle.

The overhaul differs in H1–H12 above. Of these, the identity lines (H3) and
the menu labels (H6) and Record item (H7) are ruled; the overhaul's Home has
no title, is top-left, has a fixed Figure without values or names, a plain
`> ` focus, other key words, a note line, and `Esc quit` in every item.

### (d) The footer, key line and confirmation placement

On every legacy full-screen screen the last two rows are the footer: a key
line (with scroll and pan status) and a bottom line (progress, saved path,
notes, or blank), and any box — the casting prompt, the discard
confirmation, the delete confirmation — sits directly above the key line.
The legacy Playground's key line is too long and wraps onto two rows, a
legacy defect.

The overhaul follows the same pattern on Home, the three casting Viewers,
the Journal browser and its opened Readout, and the Playground. The Record
a Consultation form does not (R1–R5): its key line follows the form
directly, its confirmation is drawn below the key line, it has no bottom
line, and at 80 × 24 with the confirmation open the frame overflows. The
fix is local to `record-screens.tsx`/`record-form.tsx`: the form's fields
in a growing box, the refusal and the confirmation above the key line,
the key line and a bottom line last.

---

## Proposed parity Matters

Each groups unlicensed differences; sizes are rough changed lines in
source, tests extra. Every Matter also lists its licensed differences in
the manual, as R-618 asks.

1. **Record form footer** (R1–R5): key line and bottom line at the very
   bottom, the refusal and the "Leave without recording?" box above them,
   no overflow at 80 × 24. ~40–60 lines. Smallest, and it is a defect.
2. **Query block and Divined At on the casting screens** (C2, C3, C4, B16,
   B17): `QUERY:` heading and the `▌` box from the first frame to the kept
   Readout; the Divined At in the title line, as the opened Readout's
   legacy title had it. Needs a ruling on R-520 first. ~80–120 lines, and
   the Ink-section fixtures if the Query section changes.
3. **Playground keys and Figures** (G1–G6, G8, G12, G13, R6): the legacy
   keymap (Tab/Shift+Tab wrapping, 7 → 9 → 8 → 6, Space flip, digit runs
   with undo and revert, `r`); the side-by-side Figures as the input; the
   pulse; the owner's two panes with `E`/`V` once designed. Shared
   `line-stepping.ts` carries the Record form along. ~300–450 lines; can be
   split into keys (~150) and the pane layout (~250).
4. **Home parity** (H1, H2, H4, H5, H8, H9, H10; H3 if the owner sets
   R-600 Q-20 aside): title, centring, the random animated banner with
   values, names and the red pulse, the inverse focus bar, the legacy key
   words, a blank bottom line. ~200–300 lines.
5. **`Esc` named by its destination from Home** (H12, B21, G14, C21's
   "return to Home"): each run told whether it was opened from Home, its
   key line and abandon box saying so. ~50–80 lines across the runs.
6. **Casting chrome details** (C5, C8, C9, C12, C13, C14, C16, C18, C21):
   placeholder wording, no leave-Query box, table at the top until casting,
   heaps row with `+ 1 suspended`, counter-rotating spinners, the counter
   after the reveal, the typed box's layout, the key line while keeping,
   the abandon wording. ~100–150 lines.
7. **Journal browser chrome** (B2–B4, B6–B12, B18, B20): no blank under
   the title, the inverse two-line focus bar and the legacy colours, the
   scroll status in the key line, the legacy filter row and two-step Esc,
   the legacy hint words, `Esc back to history`, the centred empty state,
   the unreadable row's form. ~150–200 lines.
8. **Physical form** (P1, P3–P7's go-back hint, P10–P12): centred title
   with `Step n/4`, the right pane's rows, the legacy prompt words with
   LEFT/RIGHT, `(valid …)`, `Shift+Tab: go back`, the key order, the
   resolved lines, a full-screen help. The 繫辭 quotes need a source from
   the owner. ~120–180 lines.
9. **Manual: the list of differences** (every L row): R-618 asks for each
   difference to be listed in the manual; today's `_Today's app_` notes
   cover about a third of them. Docs only, ~80–120 lines; Tier A, drafted
   for ratification.

Sizes total roughly 1,100–1,600 changed source lines, before tests.
