import type { LinePosition } from '@hexagram/oracle/line-position'

import { roundCount } from '#src/viewer/automatic-flow.js'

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
 * The Query box's placeholder while it is empty. Today's is `Enter your
 * query for the oracle.`
 */
export const queryPlaceholder = 'Enter your Query.'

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

/** A Round named by its Line and Round, then what it shows. */
function roundHeading(
  line: LinePosition,
  round: 1 | 2 | 3,
  shown: string,
): string {
  return `Line ${String(line)}/6 · Round ${String(round)}/3 — ${shown}`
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
 *  ⠋ | Hung Stalk: 1`; once it settles, the Pick's heaps: `Stalks: 49 |
 * Left Heap: 24 | Right Heap: 25 | Hung Stalk: 1`. The Right Heap still
 * holds the Hung Stalk, as the ledger's 右 Heap column does. Today's reads
 * `… | Right Heap: 24 + 1 suspended`.
 */
export function sliderHeaps(
  stalks: number,
  heaps:
    | { readonly settled: false; readonly glyph: string }
    | {
        readonly settled: true
        readonly leftHeap: number
        readonly rightHeap: number
      },
): string {
  const left = heaps.settled ? String(heaps.leftHeap) : heaps.glyph
  const right = heaps.settled ? String(heaps.rightHeap) : heaps.glyph
  return `Stalks: ${String(stalks)} | Left Heap: ${left.padStart(2)} | Right Heap: ${right.padStart(2)} | Hung Stalk: 1`
}

/**
 * The typed reveal's first row, with typed input in place of the slider.
 * Today's is `Casting in progress`.
 */
export const typedRevealHeading = 'Automatic Division in progress'

/**
 * The typed reveal's second row while the Round's Pick is still to appear:
 * `Line 2/6 · Round 3/3 — the machine divides the stalks`. Today's is
 * `Casting · Line 2/6 · Cast 3/3 — parting the stalks`.
 */
export function typedRevealRound(line: LinePosition, round: 1 | 2 | 3): string {
  return roundHeading(line, round, 'the machine divides the stalks')
}

/**
 * The typed reveal's second row once the Round's Pick appears: `Line 2/6 ·
 * Round 3/3 — Pick 24`. Today's never shows the Pick.
 */
export function typedRevealPick(
  line: LinePosition,
  round: 1 | 2 | 3,
  pick: number,
): string {
  return roundHeading(line, round, `Pick ${String(pick)}`)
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

/** A confirmation's words: its title, its body lines, and its key prompt. */
export interface ConfirmationWording {
  readonly title: string
  readonly body: readonly string[]
  readonly prompt: string
}

/**
 * Asked before quitting at the Query box once a Query is typed that is not
 * blank, so a stray `Escape` never loses it. Today's asks the playback's
 * question here too.
 */
export const leaveQuery: ConfirmationWording = {
  title: 'Leave this Query?',
  body: [
    'The Query typed has not been cast.',
    'Confirming quits and keeps nothing.',
  ],
  prompt: 'Press Y to quit · N to go on typing',
}

/**
 * Asked before quitting while the Casting plays back. Today's reads
 * `Discard this consultation?`, `The cast in progress has not been
 * saved.`, `Confirming will discard it and quit.` and `Press Y to discard ·
 * N to keep casting`.
 */
export const abandonCasting: ConfirmationWording = {
  title: 'Abandon this Casting?',
  body: [
    'The Casting in progress will not be kept.',
    'Confirming quits and keeps nothing.',
  ],
  prompt: 'Press Y to quit · N to go on',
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
