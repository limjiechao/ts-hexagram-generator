import type { LinePosition } from '@hexagram/oracle/line-position'

import { roundCount } from '#src/viewer/automatic-flow.js'
import { transcriptionMinimumRows } from '#src/viewer/transcription-rows.js'

/*
 * Every string the full-screen Viewer draws besides the Readout's own
 * sections, whose bytes are the fixtures' (ADR-0013). Each is today's
 * wording edited to the glossary's terms; the doc comment of each one that
 * changes gives today's. What `hexagram-random` writes to stderr once the
 * Viewer has closed is plain casting's wording, shared, not repeated here:
 * `consultationKeptLine`, `portFailureLine`, `stdinUnreadableLine`,
 * `stdoutUnwritableLine` and `journalFailureLine`.
 */

/**
 * The title line above the Query. Today's is `Consultation · random`,
 * which names Automatic Division by a word the glossary avoids.
 */
export const automaticViewerTitle = 'Consultation · Automatic Division'

/**
 * A full-screen Readout's title line once its Consultation is kept, as a
 * casting Viewer's, an opened one's and a Recorded one's are: its title,
 * ` · `, then the Divined At as `divinedAtText` writes it, `Consultation ·
 * Automatic Division · 2026-11-05 07:45` (CLI manual, sections 6.3, 6.7
 * and 6.8). New: today the Divined At is under the Query.
 */
export function keptViewerTitle(title: string, divinedAt: string): string {
  return `${title} · ${divinedAt}`
}

/**
 * The Query box's placeholder while it is empty, the Record form's too.
 * Today's is `Enter your query for the oracle.`
 */
export const queryPlaceholder = 'Enter your Query for the oracle.'

/**
 * The footer's bottom line while the Query is typed. Today's is `Type your
 * query and press Enter.`
 */
export const queryHint = 'Type your Query and press Enter.'

/**
 * The footer's bottom line after Enter on a blank Query, until the next
 * key. Today a blank Query's Enter does nothing; it is plain casting's
 * blank-Query line.
 */
export { blankQueryLine } from '#src/commands/plain-casting-wording.js'

/** The four tabs' labels, in tab order, as today. */
export const tabLabels = {
  casting: 'Casting',
  transformation: 'Transformation',
  standing: 'Standing Hexagram',
  emerging: 'Emerging Hexagram',
} as const

/**
 * A tab's label in the tab bar, its 1-based position first, as the digit
 * that jumps to it: `<2> Transformation`. As today.
 */
export function numberedTabLabel(position: number, label: string): string {
  return `<${String(position)}> ${label}`
}

/**
 * After the active tab's label when the tab bar is too narrow for all
 * four: ` (2/4)`. As today.
 */
export function collapsedTabCount(position: number, tabs: number): string {
  return ` (${String(position)}/${String(tabs)})`
}

/** A Round named by its Line and Round: `Line 2/6 · Round 3/3`. */
function roundName(line: LinePosition, round: 1 | 2 | 3): string {
  return `Line ${String(line)}/6 · Round ${String(round)}/3`
}

/** A Round named by its Line and Round, then what it shows. */
function roundHeading(
  line: LinePosition,
  round: 1 | 2 | 3,
  shown: string,
): string {
  return `${roundName(line, round)} — ${shown}`
}

/**
 * The footer's bottom line while the Casting plays back: `Casting in
 * progress ·  ■■■□…□  3/18`, one square for each of the eighteen Rounds.
 * As today.
 */
export function progressLine(roundsShown: number): string {
  const squares = '■'.repeat(roundsShown) + '□'.repeat(roundCount - roundsShown)
  return `Casting in progress ·  ${squares}  ${String(roundsShown)}/${String(roundCount)}`
}

/**
 * The settling slider's title: `Line 2/6 · Round 3/3 — the machine divides
 * the stalks`. Today's is `Line 2/6 · Cast 3/3: — parting the stalks`,
 * which names a Round and a Division by words the glossary avoids.
 */
export function sliderTitle(line: LinePosition, round: 1 | 2 | 3): string {
  return roundHeading(line, round, 'the machine divides the stalks')
}

/**
 * The row under the settling slider. While it moves, each heap shows a
 * turning glyph, never a number: `Stalks: 49 | Left Heap:  ⠋ | Right Heap:
 *  ⠋ + 1 Hung Stalk`; once it settles, the Pick's heaps, the Right Heap
 * without the Hung Stalk: `Stalks: 49 | Left Heap: 24 | Right Heap: 24 + 1
 * Hung Stalk`. Today's names the Hung Stalk `suspended`.
 */
export function sliderHeaps(
  stalks: number,
  heaps:
    | {
        readonly settled: false
        readonly leftGlyph: string
        readonly rightGlyph: string
      }
    | {
        readonly settled: true
        readonly leftHeap: number
        readonly rightHeap: number
      },
): string {
  const left = heaps.settled ? String(heaps.leftHeap) : heaps.leftGlyph
  const right = heaps.settled ? String(heaps.rightHeap) : heaps.rightGlyph
  return `Stalks: ${String(stalks)} | Left Heap: ${left.padStart(2)} | Right Heap: ${right.padStart(2)} + 1 Hung Stalk`
}

/**
 * The typed reveal's first row, with typed input in place of the slider.
 * Today's is `Casting in progress`.
 */
export const typedRevealHeading = 'Automatic Division in progress'

/**
 * The typed reveal's second row, the Round it plays back, whose Pick shows
 * in the ledger alone: `Line 2/6 · Round 3/3 — the machine divides the
 * stalks`. Today's is `Casting · Line 2/6 · Cast 3/3 — parting the stalks`.
 */
export function typedRevealRound(line: LinePosition, round: 1 | 2 | 3): string {
  return roundHeading(line, round, 'the machine divides the stalks')
}

/**
 * The typed reveal's third row. Today's is `Press SPACE to skip the
 * reveal.`
 */
export const typedRevealSkip = 'Press Space to skip the rest.'

/** The footer's key hints, one line each, by what the Viewer is doing. */
export const keyHints = {
  /**
   * At the Query box. As today; while the Readout is built and kept, the
   * key hints line is empty.
   */
  query: 'Esc: quit   Ctrl+C: quit',
  /**
   * While the settling slider plays back. Today's reads `SPACE: skip …`;
   * the manual names the key `Space`.
   */
  slider: 'Space: skip   </>: pan   Esc: quit   Ctrl+C: quit',
  /** While the typed reveal plays back. Today's reads `SPACE: skip …`. */
  typed: 'Space: skip   Esc: quit   Ctrl+C: quit',
  /** Once the Readout is shown and kept. As today. */
  readout: 'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc quit',
  /** Once the Readout is shown and its keep failed. New. */
  keepFailed: 'r retry · Tab switch · ↑↓ scroll · </> pan · Esc discard',
} as const

/** The footer's scroll status: `▲ 3–20 of 41 ▼`. As today. */
export function verticalStatus(
  first: number,
  last: number,
  rows: number,
): string {
  return `▲ ${String(first)}–${String(last)} of ${String(rows)} ▼`
}

/** The footer's pan status: `◀ 1–117 of 132 ▶`. As today. */
export function horizontalStatus(
  first: number,
  last: number,
  columns: number,
): string {
  return `◀ ${String(first)}–${String(last)} of ${String(columns)} ▶`
}

/** The footer's chip when a tab's text wraps narrower than it is: `wrap 96`. As today. */
export function wrapChip(width: number): string {
  return `wrap ${String(width)}`
}

/**
 * The footer's bottom line while the Readout is built and the Consultation
 * kept. Today's is `Saving consultation…`.
 */
export const keepingLine = 'Keeping the Consultation…'

/**
 * The footer's bottom line once the keep failed, until `r` retries.
 * Today's is `Save failed: <the error's message> · Press r to retry`; the
 * error's own message is no longer shown.
 */
export const keepFailedLine = 'The Journal cannot be written. Press r to retry.'

/**
 * The footer's bottom line once the Consultation is kept is plain
 * casting's kept line, without its colour: `Consultation kept in <file>.`
 * Today's is `Consultation output saved to <file>.`
 */
export { consultationKeptLine } from '#src/commands/plain-casting-wording.js'

/**
 * A confirmation's words: its title, its body lines, and its key prompt.
 * The last body line is the one saying where `Y` goes, which the box draws
 * as an alert.
 */
export interface ConfirmationWording {
  readonly title: string
  readonly body: readonly string[]
  readonly prompt: string
}

/** The line saying where `Y` goes in the two boxes that discard. */
const discardsAndQuits = 'Confirming will discard it and quit.'

/**
 * Asked before quitting at the Query box once a Query is typed that is not
 * blank, so a stray `Escape` never loses it. Today's asks the playback's
 * question here too.
 */
export const leaveQuery: ConfirmationWording = {
  title: 'Discard this Query?',
  body: ['The Query typed has not been cast.', discardsAndQuits],
  prompt: 'Press Y to discard · N to keep typing',
}

/**
 * Asked before quitting while the Casting plays back. Today's reads
 * `Discard this consultation?` and `The cast in progress has not been
 * saved.` above the same last two lines.
 */
export const abandonCasting: ConfirmationWording = {
  title: 'Discard this Consultation?',
  body: ['The Casting in progress has not been kept.', discardsAndQuits],
  prompt: 'Press Y to discard · N to keep casting',
}

/**
 * Asked before quitting once the keep has failed and the Readout is shown
 * unkept. New: today asks `abandonCasting`'s question here too.
 */
export const discardConsultation: ConfirmationWording = {
  title: 'Discard this Consultation?',
  body: [
    'It could not be kept in the Journal.',
    'Confirming quits without keeping it.',
  ],
  prompt: 'Press Y to discard · N to go back',
}

/*
 * A casting screen opened from Home (CLI manual, sections 6.1 and 6.2):
 * `Escape` returns to Home wherever it would otherwise quit, so the screen
 * says so. Its key lines are the ones above and below, `Esc` named by
 * `keyHintsEscapingTo`; a confirmation `Escape` opens changes only the line
 * saying where `Y` goes. One that `Ctrl+C` or a `SIGINT` opens keeps the
 * wording above, as those quit Home too.
 */

/** Where `Escape` goes where it would end the screen: `quit`, or Home. */
export type EscapeTo = 'quit' | 'Home'

/**
 * A key line with `Esc` named by where it goes, in the line's own layout:
 * `Esc: quit` becomes `Esc: Home`, and `Esc quit` `Esc Home`. A line where
 * `Esc` does anything else, `Esc discard` or `Esc back`, is unchanged.
 */
export function keyHintsEscapingTo(keyHints: string, to: EscapeTo): string {
  return keyHints.replace(/\bEsc(:?) quit\b/u, `Esc$1 ${to}`)
}

/** `discardsAndQuits`, in a box `Escape` opened on a screen Home opened. */
const discardsAndReturnsHome = 'Confirming will discard it and return to Home.'

/** `leaveQuery`, opened by `Escape` on a screen Home opened. */
export const leaveQueryToHome: ConfirmationWording = {
  ...leaveQuery,
  body: [...leaveQuery.body.slice(0, -1), discardsAndReturnsHome],
}

/** `abandonCasting`, opened by `Escape` on a screen Home opened. */
export const abandonCastingToHome: ConfirmationWording = {
  ...abandonCasting,
  body: [...abandonCasting.body.slice(0, -1), discardsAndReturnsHome],
}

/** `discardConsultation`, opened by `Escape` on a screen Home opened. */
export const discardConsultationToHome: ConfirmationWording = {
  ...discardConsultation,
  body: [
    ...discardConsultation.body.slice(0, -1),
    'Confirming returns to Home without keeping it.',
  ],
}

/*
 * `hexagram-interactive`'s Viewer (CLI manual, section 6.4) draws every
 * string above too, but for the title, the sweeping slider's title, the
 * typed Pick's box and the key hints while the user divides, below. The
 * Query box, the progress line, the heaps row, the keep's lines and the
 * three confirmations are the same knowledge and are reused, not repeated:
 * an abandoned Virtual Casting keeps nothing, as an abandoned Automatic
 * one does. The typed Pick's prompt and refusal are plain casting's
 * `pickPrompt` and `invalidPickLine`, so a Pick is asked for in one
 * wording whichever mode asks.
 */

/**
 * The title line above the Query in `hexagram-interactive`'s Viewer.
 * Today's is `Consultation · interactive`, which names Virtual Division by
 * a word the glossary avoids.
 */
export const virtualViewerTitle = 'Consultation · Virtual Division'

/**
 * The sweeping slider's title, while the user makes a Round's Division
 * and while its Pick is shown: `Line 2/6 · Round 3/3 — press Space to
 * divide the stalks`. Today's is `Line 2/6 · Cast 3/3: — Press SPACE to
 * part the stalks`, which names a Round, a Division and the key by forms
 * the glossary and the manual avoid.
 */
export function sweepingSliderTitle(
  line: LinePosition,
  round: 1 | 2 | 3,
): string {
  return roundHeading(line, round, 'press Space to divide the stalks')
}

/**
 * The typed Pick box's first row, the Round awaiting a Pick: `Line 2/6 ·
 * Round 3/3`. Today's is `Line 2/6 · Cast 3/3`. The row under it is plain
 * casting's `pickPrompt` with the Pick typed so far, and under that, after
 * a refused Pick until the next key, plain casting's `invalidPickLine`.
 * Today's prompt is `Divide the stalks. Pick a number from 1 to 47: ` and
 * its refusal `Pick a number from 1 to 47.`
 */
export function typedPickHeading(line: LinePosition, round: 1 | 2 | 3): string {
  return roundName(line, round)
}

/** The footer's key hints while the user divides, one line each. */
export const virtualKeyHints = {
  /**
   * While the sweeping slider awaits `Space`, and while the Pick it made
   * is shown. Today's reads `SPACE: part …`, which names the key and the
   * Division by forms the manual and the glossary avoid.
   */
  slider: 'Space: divide   </>: pan   Esc: quit   Ctrl+C: quit',
  /**
   * While the typed Pick box awaits `Enter`. Today's reads `Enter: commit
   * …`.
   */
  typed: 'Enter: divide   Esc: quit   Ctrl+C: quit',
} as const

/*
 * `hexagram-manual`'s Viewer (CLI manual, section 6.5) draws the Query box,
 * the progress line, the keep's lines and the three confirmations above,
 * reused, not repeated: an abandoned Physical Casting keeps nothing, as an
 * abandoned Virtual one does. Below is what is its own: the title, the
 * Transcription form, the strip naming the first failing check in
 * ADR-0011's order, the `MISSING STALKS` gauge, the resolved Round, the
 * help overlay, the notice that replaces the diagram on a terminal under
 * 34 rows, and the key hints. Each says
 * whether it is today's or new. Colour never carries a meaning alone: in
 * both colour modes a failure is marked `✗` and a pass `✓` (ADR-0010).
 */

/**
 * The title line above the Query in `hexagram-manual`'s Viewer. Today's is
 * `Consultation · manual`, which names Physical Division by a word the
 * glossary avoids.
 */
export const physicalViewerTitle = 'Consultation · Physical Division'

/**
 * The Transcription form's first row begins `Line 2/6 · Round 3/3` and
 * ends with `transcriptionStep`: `Line 2/6 · Round 3/3 · Step 1/4`, as
 * the legacy form's, which named a Round by a word the glossary avoids.
 */
export function transcriptionTitle(
  line: LinePosition,
  round: 1 | 2 | 3,
): string {
  return roundName(line, round)
}

/** The title's end: ` · Step 3/4`, the count focused, 1 to 4. */
export function transcriptionStep(step: number): string {
  return ` · Step ${String(step)}/4`
}

/** The four counts of a Transcription, as the form names its fields. */
export type CountName =
  | 'pilesLeft'
  | 'remainderLeft'
  | 'pilesRight'
  | 'remainderRight'

/**
 * The prompt beside the diagram for the count being typed, as the legacy
 * form's, except that its leftover is a Remainder.
 */
export const countPrompts: Readonly<Record<CountName, string>> = {
  pilesLeft: 'How many piles of 4 stalks in the LEFT heap?',
  remainderLeft: 'What Remainder is left in the LEFT heap?',
  pilesRight: 'How many piles of 4 stalks in the RIGHT heap?',
  remainderRight: 'What Remainder is left in the RIGHT heap?',
}

/**
 * The dim hint under the prompt: `(valid 0 to 12)` for a pile count, the
 * Round's stalks divided by four and rounded down, and `(valid 1 to 4)`
 * for a Remainder, as the legacy form's. A hint, never a check: the
 * checks are ADR-0011's alone.
 */
export function countRange(count: CountName, stalks: number): string {
  return count === 'pilesLeft' || count === 'pilesRight'
    ? `(valid 0 to ${String(Math.floor(stalks / 4))})`
    : '(valid 1 to 4)'
}

/**
 * The diagram's labels. Today's `UNPARTED STALKS:` becomes the Round's
 * stalks, and the right heap's `Suspended` row the Hung Stalk, the
 * glossary's term; the gauge keeps the name the manual gives it.
 */
export const diagramLabels = {
  roundStalks: 'ROUND STALKS:',
  counted: 'COUNTED STALKS:',
  missing: 'MISSING STALKS',
  leftHeap: 'LEFT HEAP',
  rightHeap: 'RIGHT HEAP',
  piles: 'Piles',
  fours: 'Fours',
  subtotal: 'Subtotal',
  remainder: 'Remainder',
  hungStalk: 'Hung Stalk',
  total: 'Total',
} as const

/**
 * What the strip under the diagram says, by the state of the Round's
 * Transcription: the first check that fails, in ADR-0011's order, all
 * passing, or the Round resolved. After a Line Retraction the strip shows
 * the `complete` placeholder, no notice: a retraction is silent.
 */
export type StripState =
  | { readonly strip: 'complete' }
  | {
      readonly strip: 'remainders'
      /** Each Remainder outside 1 to 4, by its heap. */
      readonly left: number | undefined
      readonly right: number | undefined
    }
  | {
      readonly strip: 'set-aside'
      readonly remainderLeft: number
      readonly remainderRight: number
      /** A Line's first Round: 5 or 9; its second and third: 4 or 8. */
      readonly firstRound: boolean
    }
  | {
      readonly strip: 'conservation'
      readonly counted: number
      readonly stalks: number
    }
  | { readonly strip: 'passes' }
  | {
      readonly strip: 'resolved'
      readonly pick: number
      /** The next Round's stalks, or the Line Value its third Round gives. */
      readonly next:
        | { readonly stalks: number }
        | { readonly lineValue: 6 | 7 | 8 | 9 }
    }

/**
 * The strip's text, which wraps within the form's last three rows when
 * it is wider than the form. In both colour modes a failing check starts
 * `✗` and a passing or resolved Transcription `✓`; with colour the first is
 * also red and the second green. The `complete` placeholder is neutral,
 * unmarked and plain, since an incomplete Transcription is not yet a
 * miscount:
 *
 * - `complete`, new, a neutral placeholder: `Type the four counts, then
 *   press Enter.` Today's strip is blank.
 * - `remainders`: `✗ The left Remainder is 0, not 1 to 4: a heap that
 *   counts off evenly leaves a Remainder of 4, never 0.`, `The right
 *   Remainder is 7, …`, or `The left and right Remainders are 0 and 5,
 *   …`. Today's: `Left heap has no remainder — fully divisible heaps
 *   yield remainder 4, not 0`.
 * - `set-aside`: `✗ The Set-aside, 1 + 1 + 1 = 3, is not 5 or 9: the
 *   Remainders are miscounted.` (`not 4 or 8` in a second or third
 *   Round). Today's: `Suspended sum (1 + 1 + 1) = 3, expected 5 or 9`.
 * - `conservation`, new: `✗ The counts make 45 stalks, not 49.` Today's
 *   strip is blank and the gauge alone names it.
 * - `passes`: `✓ Every check passes. Press Enter to commit the Round.`
 *   Today's: `Press Enter to commit`.
 * - `resolved`: `✓ Pick 21. The next Round has 44 stalks.`, or after a
 *   Line's third Round `✓ Pick 21. The Line Value is 9.` Today's: `→
 *   next cast: 44 unparted`.
 *
 * `goBackHint` sits on the strip's last row, apart from its text.
 */
export function stripText(state: StripState): string {
  switch (state.strip) {
    case 'complete':
      return 'Type the four counts, then press Enter.'
    case 'remainders':
      return `${failed} ${remaindersNamed(state.left, state.right)}, not 1 to 4: a heap that counts off evenly leaves a Remainder of 4, never 0.`
    case 'set-aside': {
      const { remainderLeft, remainderRight } = state
      const setAside = 1 + remainderLeft + remainderRight
      const allowed = state.firstRound ? '5 or 9' : '4 or 8'
      return `${failed} The Set-aside, 1 + ${String(remainderLeft)} + ${String(remainderRight)} = ${String(setAside)}, is not ${allowed}: the Remainders are miscounted.`
    }
    case 'conservation':
      return `${failed} The counts make ${String(state.counted)} stalks, not ${String(state.stalks)}.`
    case 'passes':
      return `${passed} Every check passes. Press Enter to commit the Round.`
    case 'resolved': {
      const { next } = state
      const after =
        'stalks' in next
          ? `The next Round has ${String(next.stalks)} stalks.`
          : `The Line Value is ${String(next.lineValue)}.`
      return `${passed} Pick ${String(state.pick)}. ${after}`
    }
  }
}

/**
 * At the form's right edge in every state but a resolved Round's, as the
 * legacy form's; on the strip's last row, since a check's text may take
 * two.
 */
export const goBackHint = 'Shift+Tab: go back'

/** The marks that carry a failure and a pass in both colour modes. */
const failed = '✗'
const passed = '✓'

/** The Remainders outside 1 to 4 named, left first: `The left Remainder is 0`. */
function remaindersNamed(
  left: number | undefined,
  right: number | undefined,
): string {
  if (left !== undefined && right !== undefined)
    return `The left and right Remainders are ${String(left)} and ${String(right)}`
  return left === undefined
    ? `The right Remainder is ${String(right)}`
    : `The left Remainder is ${String(left)}`
}

/**
 * The `MISSING STALKS` gauge's value: the Round's stalks less the counts
 * so far and the Hung Stalk, an empty count taken as 0, as today. In both
 * colour modes it is followed by ` ✗` only when `conservation` is the
 * first failing check, and by ` ✓` once every check passes and while the
 * Round is shown resolved, plain otherwise; with colour the first is also
 * red and the second green. Today's carries the colour alone.
 */
export function missingStalksValue(
  missing: number,
  gauge: 'plain' | 'failing' | 'passing',
): string {
  const value = String(missing)
  if (gauge === 'failing') return `${value} ${failed}`
  return gauge === 'passing' ? `${value} ${passed}` : value
}

/**
 * Beside the diagram while a resolved Round is shown, `roundResolvedWait`
 * under it. As the legacy form's.
 */
export const roundResolved = 'Resolved.'

/**
 * The resolved Round's second line, naming the run's `--manual-reveal-ms`
 * in seconds, in the fewest digits: `Enter to advance (or wait 2.5 s)`.
 */
export function roundResolvedWait(revealMs: number): string {
  return `Enter to advance (or wait ${String(revealMs / 1000)} s)`
}

/**
 * Below the tabs in place of the form while the terminal is under 34 rows
 * during a Casting (ADR-0010): `This terminal is 28 rows tall; Physical
 * Division needs at least 34.` and `Make it taller to go on. Nothing
 * transcribed is lost.` New.
 */
export function tooShortNotice(rows: number): readonly string[] {
  return [
    `This terminal is ${String(rows)} rows tall; Physical Division needs at least ${String(transcriptionMinimumRows)}.`,
    'Make it taller to go on. Nothing transcribed is lost.',
  ]
}

/**
 * The help's title, the legacy guide's with the Division Method's name
 * for its avoided `Manual casting`.
 */
export const physicalHelpTitle =
  'Physical Division · the yarrow-stalk procedure'

/**
 * A line of the help's text: plain, a heading, one of its two closing
 * lines, or the place of one of the legacy guide's six classical
 * quotations. Agents never transcribe or choose scripture, so a place is
 * filled only from the owner's source; until then it draws no rows.
 */
export type PhysicalHelpLine =
  | string
  | { readonly heading: string }
  | { readonly closing: string }
  | { readonly quotation: 1 | 2 | 3 | 4 | 5 | 6 }

/**
 * The help's text: the legacy guide's English, edited to the glossary's
 * words. Its only Chinese is the glossary's terms, as `CONTEXT.md` gives
 * them: the Work, the four operations and each one, and the Line Values.
 * It gives no romanisation.
 */
export const physicalHelpLines: readonly PhysicalHelpLine[] = [
  { heading: 'What this is' },
  '',
  'For some three thousand years the 周易 has been consulted by',
  'sorting a bundle of dried yarrow stalks by hand. This mode lets you',
  'perform that rite yourself: you do the dividing and counting on the table',
  'before you, and the program quietly records each Division, derives the',
  'Lines, and keeps the Consultation.',
  '',
  'You begin with fifty stalks. One is drawn out at the very start and set',
  'aside — never again touched — leaving forty-nine stalks in play.',
  '',
  { quotation: 1 },
  { heading: 'The four operations (四營)' },
  '',
  'A single Round — the classical four operations (四營) — works',
  'the forty-nine stalks (and, in later Rounds, what remains of them) through',
  'four movements. You need only transcribe what each movement leaves in',
  'your hands.',
  '',
  '  1. Divide (分二). Divide the stalks into two heaps at random — one to',
  '     the left hand, one to the right.',
  '',
  { quotation: 2 },
  '  2. Hang one (掛一). Take a single stalk from the right heap and hold',
  '     it apart between two fingers. It is counted at the end, but it is',
  '     never sorted.',
  '',
  { quotation: 3 },
  '  3. Count by fours (揲四). Lay each heap out in piles of four until',
  '     four or fewer stalks remain. Those last few stalks are that',
  '     heap’s Remainder.',
  '',
  { quotation: 4 },
  '  4. Gather the odd stalks (歸奇). Collect the two Remainders together',
  '     with the Hung Stalk and lay them aside: they are the Set-aside.',
  '     Whatever is left returns to the bundle for the next Round.',
  '',
  { quotation: 5 },
  { heading: 'What you tell the program each Round' },
  '',
  'Once the two heaps are sorted, the prompt asks you for four numbers. Press',
  'Tab to move forward through the fields, Shift+Tab to move back, and Enter',
  'to confirm once the figures are sound.',
  '',
  '  • The left heap’s piles of four — how many complete groups of four',
  '    stalks it yielded.',
  '  • The left heap’s Remainder — the stalks left over once those piles',
  '    are counted off (always one, two, three, or four).',
  '  • The right heap’s piles of four — the same count for the right heap.',
  '  • The right heap’s Remainder — the right heap’s leftover, likewise one',
  '    to four.',
  '',
  { heading: 'Why a Remainder is never zero' },
  '',
  'A heap that divides evenly into fours does not leave nothing behind — it',
  'leaves a final group of four. In this counting the Remainder is therefore',
  'always one, two, three, or four, and the prompt will gently refuse a zero.',
  '',
  { heading: 'A check drawn from the rite itself' },
  '',
  'The Set-aside — the Hung Stalk and the two Remainders added together — may',
  'fall only on certain numbers. In a Line’s first Round their sum is either',
  'five or nine; in its second and third it is either four or eight. Any',
  'other total means a full group of four was mistaken for a Remainder —',
  'return it to the piles and count once more.',
  '',
  { heading: 'The count must always balance' },
  '',
  'Not a single stalk is ever lost. The program adds together —',
  '',
  '    four times the left heap’s bundles, plus the left heap’s remainder,',
  '    plus four times the right heap’s bundles, plus the right heap’s',
  '    remainder, and finally the Hung Stalk',
  '',
  '— and confirms that the total equals the number of stalks you began the',
  'Round with. MISSING STALKS shows how many are not yet',
  'accounted for, and is marked ✓ once every check passes.',
  '',
  { heading: 'Three Rounds make a Line; six Lines make a Hexagram' },
  '',
  'Three Rounds settle a single Line, and the Lines are',
  'built from the bottom upward until six in all have formed. With each Round',
  'the pile grows smaller as each Set-aside is removed.',
  '',
  { quotation: 6 },
  'Each Line settles into one of four Line Values:',
  '',
  '  • 7 — Young Yang (少陽): a solid line, at rest.',
  '  • 8 — Young Yin (少陰): a broken line, at rest.',
  '  • 9 — Old Yang (老陽): a solid line in motion, which turns into yin.',
  '  • 6 — Old Yin (老陰): a broken line in motion, which turns into yang.',
  '',
  'The Moving Lines — the sixes and the nines — flip polarity,',
  'revealing the Emerging Hexagram beside the Standing Hexagram.',
  '',
  { heading: 'Keys' },
  '',
  '  Tab / Shift+Tab   move between the four fields',
  '  Enter             confirm the Round (press it again during the pause',
  '                    to move straight on)',
  '  Ctrl+R            retract the Line being transcribed, or the Line just',
  '                    completed',
  '  ? or Esc          close this guide',
  '',
  {
    closing:
      'Take your time. The count before you on the table is the oracle; the',
  },
  { closing: 'clock is not.' },
]

/** The help's key line, before its status. As the legacy guide's. */
export const physicalHelpHints =
  '↑↓ scroll · PgUp/PgDn page · g/G ends · ? or Esc close'

/**
 * The footer's key hints while the user transcribes, one line each, in the
 * legacy form's layout. None names `<` and `>`, which still pan the form.
 */
export const physicalKeyHints = {
  /**
   * While the form awaits the four counts and `lineRetraction` gives no
   * Line. As the legacy form's.
   */
  transcribing:
    'Enter: commit   Tab/Shift+Tab: field   Esc: quit   Ctrl+C: quit   · ?: help',
  /**
   * While the form awaits the four counts and `lineRetraction` gives a
   * Line: the incomplete Line, or the Line just completed. Never while a
   * resolved Round is shown. The legacy form's `rewind line` used a word
   * the glossary avoids.
   */
  retractable:
    'Enter: commit   Tab/Shift+Tab: field   Esc: quit   Ctrl+C: quit   · Ctrl+R retract Line   · ?: help',
  /** While a resolved Round is shown, `?` opening the help. */
  resolved: 'Enter: advance   Esc: quit   Ctrl+C: quit   · ?: help',
  /** While the notice that the terminal is too short is shown. New. */
  tooShort: 'Esc: quit   Ctrl+C: quit',
} as const
