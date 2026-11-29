# Manual casting flow design

Status: Accepted
Date: 2026-05-29

> **Amended.** [ADR-0027](0027-cast-consultation-records-division-method.md) reverses "No provenance field": a Cast Consultation records its Division Method. The overhaul also moves Line Retraction out of the core into the casting use case (see `CONTEXT.md`).
>
> **Amended 2026-11-29: [ADR-0043](0043-transcription-check-order.md) is folded in.** ADR-0043 (2026-11-26, R-299) amended this ADR's check order for the overhaul only. Its text now reads below, in "The overhaul's Transcription checks". For the overhaul, the Transcription checks run `complete`, `remainders`, `set-aside`, `conservation`, first failure wins, replacing the tier order below. How the CLI shows conservation, the `MISSING STALKS` gauge included, is now the CLI manual's. For the legacy app, this ADR's other decisions stand whole.

`hexagram-manual` lets a user who casts with physical yarrow stalks transcribe each
division, while the app does the arithmetic and bookkeeping. This ADR consolidates
the design decisions reached across several iterations of the prompt (two-field →
side-by-side cards → vertical flow diagram); the iterations converged on one goal —
**the prompt should teach the conservation law as the user types**, not just
collect numbers.

**Four-field entry per cast.** The user transcribes both heaps as piles-of-4 and
remainder (`pilesL`, `remL`, `pilesR`, `remR`). The split is derived from the
**left** heap (`pick = 4·pilesL + remL`); the right heap is a cross-check, not a
second source of truth. The user never has to know or re-enter the original heap
size.

**Tiered validation, in priority order** — the prompt always shows the
highest-priority failing rule:

> For the overhaul, "The overhaul's Transcription checks" below replaces this order.

1. **incomplete** — any field empty → neutral placeholder.
2. **zero-remainder** — any remainder typed as `0` → red strip text, with the
   "a heap divisible by 4 yields remainder 4, not 0" hint. Checked **before**
   conservation: a `0` remainder can sneak past the conservation sum when the
   missing 4 is shifted into the pile count on the same side (`pR=N+1, rR=0`
   sums identically to `pR=N, rR=4`), so the never-zero form is rejected
   explicitly first.
3. **conservation** — `4·pilesL + remL + 4·pilesR + remR + 1 ≠ unpartedStalks` →
   surfaced as the red `MISSING STALKS` gauge in the flow diagram, not as strip
   text (the gauge owns the conservation signal; the strip never duplicates it).
4. **suspended sum** — `1 + remL + remR` must be in `{5, 9}` for cast 1 or `{4, 8}`
   for casts 2/3 → red strip text, with the "remove the last group of 4" hint.

(Conservation + suspended-sum passing together guarantees the derived pick lands
in `[1, unparted-1]`, so there is no separate `range` tier.) While editing, the
bottom strip is blank — the live count lives in the `MISSING STALKS` gauge — and
shows `Press Enter to commit` once valid; on commit it turns bold-green
`→ next cast: N unparted`.

**Two-line rewind window.** `Ctrl+R` rewinds the most-recently-completed line:
mid-line it wipes the current line; immediately after a line completes it drops back
to that line. This is a deliberate two-line lookback, not unlimited undo — expressed
as the reducer's `lineRewound` action, the single source of truth (it resets both the
slot pointer and the per-line `LineState` in one pure dispatch). It is built directly
on the pure, rebuildable `LineState` from
[ADR-0006](0006-casting-algorithm-rewindable-core-and-randomness.md), which now lives
in the flow reducer (see that ADR's 2026-06-04 amendment).

**No provenance field.** A manual reading saves through the _same_ path and the
_same_ schema as interactive/random — there is no "cast method" field. A Phase-7
byte-identity test drives the same 18-pick sequence through both flows and asserts
the captured save arguments are equal. (Consultation provenance is a Readout display
property, not a stored fact — see `CONTEXT.md`.)

This still holds for casts that _happened_: the `castingAbsence` field added in
2026-06-07 ([ADR-0008](0008-consultation-file-format.md)) is **orthogonal** — it
records why a casting is _absent_ (`casting: null`) and is present only then, so a
manual/interactive/random reading with a real casting carries no provenance. This
is a clarification, not a reversal of "No provenance field".

**Ink-only, with a height floor.** The bin refuses non-TTY like the other Ink-only
bins ([ADR-0010](0010-interactive-environment-policy-and-input-modes.md)) — no `--plain`, no
`--numeric-input`, no slider knobs; the manual prompt is its own input branch. It
additionally requires 32 terminal rows (`MANUAL_MIN_TERMINAL_ROWS`; the flow
diagram reserves 24, with chrome and a content floor making up the rest) and
refuses shorter terminals rather than render broken.

**Pure row-builder layout.** The prompt is assembled from pure text row-builders
(diagram rows, question/hint rows, input box, bottom strip), which keeps it
testable and lets it pan horizontally on narrow terminals without reflow.
On terminals wider than the natural body width, the body block (diagram + right pane) and the title centre horizontally within the box as one rigid unit, clamping to left-aligned + horizontal pan below it; the centring is a leading-pad post-pass in `manual-prompt.tsx`, so the row-builders stay width-pure.

## The overhaul's Transcription checks

This section was ADR-0043 (2026-11-26), which folded R-276. It changes this
ADR on one point only, and for the overhaul only: the order in which the
overhaul checks a **Transcription**. Everything else in this ADR stands as
"What binds the overhaul" sets out.

`transcribe` applies ADR-0038's four Transcription checks in this order. The
first check that fails is the rule the refusal names:

1. **`complete`**: all four counts are present, and `pilesLeft` and
   `pilesRight` are whole numbers from 0. A pile count that is not a whole
   number from 0, such as 2.5 or −1, fails `complete`, as the legacy
   Transcription flow treats it.
2. **`remainders`**: `remainderLeft` and `remainderRight` are each 1, 2, 3
   or 4. A Remainder is never 0.
3. **`set-aside`**: the Set-aside, the Hung Stalk plus both Remainders, is 5
   or 9 in a Line's first Round, and 4 or 8 in its second and third.
4. **`conservation`**: 4 × `pilesLeft` + `remainderLeft` + 4 × `pilesRight` +
   `remainderRight` + 1 equals the Round's stalks.

A Transcription that passes all four gives Pick = 4 × `pilesLeft` +
`remainderLeft` (ADR-0038).

### Why

The legacy order above runs conservation before the Set-aside. With pile
counts whole numbers from 0, that order can never report `set-aside`, and no
order can report `valid-pick`.

**Conservation forces the Set-aside.** A Line's first Round has 49 stalks.
Its later Rounds have 44, 40, 36 or 32, each a multiple of 4. The piles count
a multiple of 4, so conservation fixes the Remainders modulo 4:

- With 49 stalks, `remainderLeft` + `remainderRight` + 1 ≡ 1 (mod 4), so the
  two Remainders sum to 0 modulo 4. Each is 1 to 4, so they sum to 2 to 8, and
  therefore to 4 or 8. The Set-aside is 5 or 9.
- With 44, 40, 36 or 32 stalks, `remainderLeft` + `remainderRight` + 1 ≡ 0
  (mod 4), so the Remainders sum to 3 or 7. The Set-aside is 4 or 8.

A Transcription that passes `remainders` and `conservation` therefore always
passes `set-aside`. Run after conservation, the Set-aside check never fires.
Run before it, the check fires. In a first Round, Remainders 1 and 1 give a
Set-aside of 3 and fail `set-aside`, naming the Remainders as the miscount.
Conservation stays reachable: piles 5 and 1 with Remainders 2 and 2 give a
Set-aside of 5 but count 29 stalks, not 49.

**`valid-pick` is unreachable for Transcription.** A Transcription that
passes `remainders` and `conservation` leaves a left heap of 4 × `pilesLeft` +
`remainderLeft` ≥ 1 stalk. Its right heap, Hung Stalk included, holds
4 × `pilesRight` + `remainderRight` + 1 ≥ 2. The Pick is therefore 1 to
stalks − 2, which is ADR-0023's valid range. `valid-pick` stays in
`DivisionRule` for `divide`, but `transcribe` never reports it, and its tests
assert that.

**Why a non-whole pile count fails `complete`.** The arithmetic above holds
only for whole pile counts from 0. In a first Round, `pilesLeft` −1,
`remainderLeft` 1, `pilesRight` 12 and `remainderRight` 3 conserve 49 stalks
with a Set-aside of 5, yet derive a Pick of −3. `pilesLeft` 0.25,
`remainderLeft` 1, `pilesRight` 11 and `remainderRight` 2 conserve 49 with a
Set-aside of 4. Failing such counts as `complete` keeps both results out.

### Conservation's display

The legacy CLI shows a failed conservation as the red `MISSING STALKS` gauge,
not as strip text. This section fixes only which rule a refusal names. How
the overhaul's CLI shows each rule, the gauge included, is now the CLI
manual's (ADR-0042, "User manuals").

### What binds the overhaul

- **For the legacy app**, this ADR stands whole: its order (incomplete,
  zero-remainder, conservation, suspended sum), its gauge and its enforcement
  in `domain/core/src/manual-validation.ts`. This section does not change the
  legacy app.
- **For the overhaul**, this section's order replaces the tiers above. These
  parts still hold:
  - Four-field entry, with the Pick derived from the left heap and the right
    heap only a cross-check. ADR-0038's `transcribe` form carries it.
  - Remainders checked before conservation, for the reason the tiers above
    give. A 0 Remainder hidden by a compensating pile count passes the sum.
  - Conservation and the Set-aside together keep the Pick in range, so no
    separate range check exists. "Why" restates this as `valid-pick`'s
    unreachability.
- "No provenance field" is reversed by ADR-0027. The two-line rewind becomes
  Line Retraction, which moves out of the core into the casting use case
  (`CONTEXT.md`).
- This ADR's other decisions describe the legacy CLI's screen: Ink-only, the
  height floor, the pure row-builder layout, the bottom strip and the gauge.
  Whether the overhaul's CLI keeps them is the CLI manual's question. This
  section neither carries them over nor drops them.

## Considered options

- **Single pre-computed `pick` entry.** Rejected: it would force the user to do the
  arithmetic the app exists to do, and surface no conservation feedback.
- **Right heap as an independent input.** Rejected: deriving the split from the left
  heap and using the right as a cross-check catches transcription errors without
  double-entry ambiguity.
- **Unlimited undo.** Rejected: a two-line window covers the realistic "I mis-typed
  the last line" case; unbounded history is complexity the physical workflow doesn't
  need (the rebuildable `LineState` leaves the door open if it ever does).
- **A `castMethod` provenance field.** Rejected: it would fork the schema and the
  save path for no reader benefit; byte-identity is simpler and tested.
- **Clip on short terminals.** Rejected: a broken diagram teaches nothing; refusing
  with a clear message is honest.

For the overhaul's check order (from ADR-0043):

- **Amend the order (chosen).** Every Transcription check can fire and be
  tested, and the more specific message comes first.
- **Keep the legacy order and document `set-aside` as unreachable.**
  Rejected. It names a refusal that no Transcription can produce.
- **Drop `set-aside` from `DivisionRule`.** Rejected. It would amend the
  ratified type, ADR-0038 and `CONTEXT.md`'s Transcription, which names the
  Set-aside check, and lose the more specific message.

## Consequences

- The manual and interactive flows must keep saving byte-identically — the Phase-7
  test guards this; don't add a manual-only field without revisiting it.
- The 32-row floor is a real constraint on the diagram's height budget; growing the
  diagram means revisiting the floor.
- Rewind semantics live in the reducer/hook, not in the component — extend undo
  there.
- `zero-remainder` must stay ahead of `conservation` in `validateManualSplit` —
  conservation is a sum check and cannot detect a `0` remainder hidden by a
  compensating pile-count shift. Reordering them silently re-admits malformed
  `0`-remainder casts.

For the overhaul (from ADR-0043):

- `set-aside` must stay ahead of `conservation`. Swapping them back makes
  `set-aside` unreachable again.
- `complete`, `remainders`, `set-aside` and `conservation` each have a
  Transcription that reports them. `valid-pick` has none.
- ADR-0038 lists the Transcription checks. Their order is this ADR's.

## Where it's enforced

- `cli/casting-ui/src/manual-prompt.tsx` — `ManualCastingPrompt`, `MANUAL_REVEAL_MS`.
- `cli/casting-ui/src/manual-diagram.ts` — the pure row-builders.
- `domain/core/src/manual-validation.ts` — the validation tiers (hoisted below the UI line per ADR-0019).
- `cli/casting-ui/src/casting-prompt-box.tsx` — `CastingPromptBox` dispatch + `getCastingPromptHeight`.
- `cli/casting-ui/src/viewer-flow.ts` — `lineRewound` action (resets the
  slot pointer and `FlowState.lineState`; the per-line algorithm's single owner).
- `cli/casting-ui/tests/viewer.test.tsx` — manual≡interactive byte-identity test.
- `apps/cli/src/manual.ts` — non-TTY guard + the row floor.
- `overhaul/oracle/src/division.ts`: `transcribe`, and `DivisionRule` (the
  overhaul's check order).
