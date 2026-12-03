import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'

import type { ExploredSections } from '#src/readout/ink-sections.js'
import {
  flippedValue,
  nextLine,
  steppedValue,
} from '#src/viewer/line-stepping.js'

/*
 * `hexagram-playground`'s screen as a pure state machine (ADR-0009): a
 * Transformation the user changes Line by Line, and the Readout of the
 * Transformation shown (CLI manual, section 6.6). It calls no port and
 * reads no clock or terminal size; the screen feeds it events and builds
 * the Readout it asks for. It is not a Viewer: no casting runs here
 * (CONTEXT.md, Viewer). It keeps nothing, and holds no Query, no Divined
 * At and no Casting (ADR-0026).
 *
 * In order:
 *
 * 1. It opens on `openingTransformation`, Line 1 chosen, the Lines pane
 *    active, with that Transformation's Readout, which the run builds
 *    before mounting. `E` makes the Lines pane active and `V` the Readout
 *    pane; switching keeps the Lines and the Readout as they are. The
 *    Line keys act only while the Lines pane is active.
 * 2. `↑` and `↓` choose the Line, wrapping from Line 6 to Line 1 and back;
 *    `→` steps it 7, 9, 8, 6 and `←` back, wrapping; `Space` flips its
 *    Polarity, as the Record form's keys do (CLI manual, section 6.8). A
 *    Line is never unset here.
 * 3. `6` to `9` set the chosen Line and choose the Line above, opening a
 *    typing run, or adding to the one open, which sets the Lines above in
 *    turn; at Line 6 the choice stays, and once the run has set Line 6 its
 *    later digits are ignored. `Backspace` takes back the run's last digit,
 *    choosing its Line again; `Escape` reverts the whole run, choosing the
 *    Line it began on. Any other Line key, or making the Readout pane
 *    active, closes the run, keeping what it set. `r` sets six 7s and
 *    chooses Line 1.
 * 4. Each change asks for the Readout of the Transformation now set,
 *    `readoutWanted`. The Readout on screen stays until the one asked for
 *    is built; a Readout built for a Transformation no longer set is
 *    dropped, so a quick run of keys never shows a stale one last
 *    (ADR-0024: every Moving Line counts, so each Transformation's
 *    passages are its own).
 *
 * The screen owns the rest: the Readout pane's keys, every full-screen
 * Readout's (CLI manual, section 6.1), and quitting, by `Escape` with no
 * run open or `Ctrl+C`, at once and with no confirmation, since nothing is
 * lost.
 */

/**
 * The Transformation the Playground opens on, as today's: six Young Yang
 * 7s, 乾 with no Moving Line, X之X.
 */
export const openingTransformation: Transformation = [7, 7, 7, 7, 7, 7]

/** The pane that takes the keys: the Lines, or the Readout. */
export type PlaygroundPane = 'lines' | 'readout'

/**
 * A typing run: the Transformation and the chosen Line as it began, and
 * the digits it has set since, one Line each from that Line up.
 */
interface TypingRun {
  readonly before: Transformation
  readonly from: LinePosition
  readonly digits: readonly LineValue[]
}

export interface PlaygroundState {
  /** The six Line Values set, Line Position 1 first. */
  readonly transformation: Transformation
  /** The Line the Line keys set. */
  readonly line: LinePosition
  readonly pane: PlaygroundPane
  /** The typing run open, if any. */
  readonly run: TypingRun | undefined
  /**
   * The Readout on screen, with the Transformation it was built for, which
   * differs from `transformation` while a rebuild is awaited.
   */
  readonly shown: {
    readonly transformation: Transformation
    readonly sections: ExploredSections
  }
}

export type PlaygroundEvent =
  /** `E` (the Lines) or `V` (the Readout). */
  | { readonly event: 'pane chosen'; readonly pane: PlaygroundPane }
  /** `↑` (1) or `↓` (-1). */
  | { readonly event: 'line chosen'; readonly by: 1 | -1 }
  /** `6` to `9`. */
  | { readonly event: 'value set'; readonly value: LineValue }
  /** `→` (1) or `←` (-1). */
  | { readonly event: 'value stepped'; readonly by: 1 | -1 }
  /** `Space`. */
  | { readonly event: 'value flipped' }
  /** `Backspace` or `Delete`. */
  | { readonly event: 'digit taken back' }
  /** `Escape` while a typing run is open. */
  | { readonly event: 'typing reverted' }
  /** `r`. */
  | { readonly event: 'reset' }
  /** The Readout `readoutWanted` asked for, built. */
  | {
      readonly event: 'readout built'
      readonly transformation: Transformation
      readonly sections: ExploredSections
    }

/**
 * The screen as it opens: `openingTransformation`, Line 1 chosen, the
 * Lines pane active, no typing run, and its Readout's sections as the run
 * built them.
 */
export function openingPlayground(sections: ExploredSections): PlaygroundState {
  return {
    transformation: openingTransformation,
    line: 1,
    pane: 'lines',
    run: undefined,
    shown: { transformation: openingTransformation, sections },
  }
}

/** Whether a typing run is open, so that `Escape` reverts it. */
export function typingRunOpen(state: PlaygroundState): boolean {
  return state.run !== undefined
}

/**
 * The state after an event. A Readout built for a Transformation other
 * than the one now set changes nothing; nor does a Line key while the
 * Readout pane is active.
 */
export function nextPlaygroundState(
  state: PlaygroundState,
  event: PlaygroundEvent,
): PlaygroundState {
  switch (event.event) {
    case 'pane chosen':
      return paneChosen(state, event.pane)
    case 'readout built':
      if (
        !sameTransformation(event.transformation, state.transformation) ||
        sameTransformation(state.shown.transformation, state.transformation)
      )
        return state
      return {
        ...state,
        shown: {
          transformation: event.transformation,
          sections: event.sections,
        },
      }
  }
  if (state.pane !== 'lines') return state
  switch (event.event) {
    case 'line chosen':
      return { ...state, line: nextLine(state.line, event.by), run: undefined }
    case 'value set':
      return digitTyped(state, event.value)
    case 'value stepped':
      return closedRun(
        withChosenChanged(state, (value) => steppedValue(value, event.by)),
      )
    case 'value flipped':
      return closedRun(withChosenChanged(state, flippedValue))
    case 'digit taken back':
      return state.run === undefined
        ? state
        : replayed(state, state.run, state.run.digits.slice(0, -1))
    case 'typing reverted':
      return state.run === undefined ? state : replayed(state, state.run, [])
    case 'reset':
      return {
        ...state,
        transformation: openingTransformation,
        line: 1,
        run: undefined,
      }
  }
}

/**
 * The pane chosen. The Readout pane closes a typing run; choosing the
 * Lines pane while it is active keeps the run open.
 */
function paneChosen(
  state: PlaygroundState,
  pane: PlaygroundPane,
): PlaygroundState {
  if (pane === state.pane) return state
  return pane === 'readout'
    ? { ...state, pane, run: undefined }
    : { ...state, pane }
}

/**
 * A digit typed: it sets the run's next Line, or the chosen one when no
 * run is open, and chooses the Line above, staying at Line 6.
 */
function digitTyped(state: PlaygroundState, value: LineValue): PlaygroundState {
  const run = state.run ?? {
    before: state.transformation,
    from: state.line,
    digits: [],
  }
  if (run.from + run.digits.length > 6) return state
  return replayed(state, run, [...run.digits, value])
}

/**
 * The run as if only `digits` had been typed: the Lines it began with,
 * those digits set from its first Line up, and the Line above the last
 * chosen. With no digit left the run closes, its first Line chosen.
 */
function replayed(
  state: PlaygroundState,
  run: TypingRun,
  digits: readonly LineValue[],
): PlaygroundState {
  const transformation: [
    LineValue,
    LineValue,
    LineValue,
    LineValue,
    LineValue,
    LineValue,
  ] = [...run.before]
  let line = run.from
  for (const digit of digits) {
    transformation[line - 1] = digit
    line = lineAbove(line)
  }
  if (digits.length === 0)
    return { ...state, transformation, line, run: undefined }
  return { ...state, transformation, line, run: { ...run, digits } }
}

/** The Line above `line`, or Line 6 itself, where a typing run stops. */
function lineAbove(line: LinePosition): LinePosition {
  return line === 6 ? line : nextLine(line, 1)
}

/** The chosen Line set to what `change` makes of its Line Value. */
function withChosenChanged(
  state: PlaygroundState,
  change: (value: LineValue) => LineValue,
): PlaygroundState {
  const current = state.transformation[state.line - 1]
  return current === undefined ? state : withValue(state, change(current))
}

function closedRun(state: PlaygroundState): PlaygroundState {
  return state.run === undefined ? state : { ...state, run: undefined }
}

/** The chosen Line set to `value`, unless it holds it already. */
function withValue(state: PlaygroundState, value: LineValue): PlaygroundState {
  const index = state.line - 1
  if (state.transformation[index] === value) return state
  const transformation: [
    LineValue,
    LineValue,
    LineValue,
    LineValue,
    LineValue,
    LineValue,
  ] = [...state.transformation]
  transformation[index] = value
  return { ...state, transformation }
}

function sameTransformation(
  left: Transformation,
  right: Transformation,
): boolean {
  return left.every((value, index) => value === right[index])
}

/**
 * The Transformation whose Readout the screen should build next: the one
 * set, while the Readout shown is another's; otherwise undefined.
 */
export function readoutWanted(
  state: PlaygroundState,
): Transformation | undefined {
  return sameTransformation(state.shown.transformation, state.transformation)
    ? undefined
    : state.transformation
}

/**
 * The one step the screen runs over the ports: a Transformation's Readout
 * through use case 3 and the Catalogue, `failed` when the Catalogue cannot
 * be read. An error that is no port's failure rejects.
 */
export interface PlaygroundSteps {
  readonly readout: (
    transformation: Transformation,
  ) => Promise<
    | { readonly outcome: 'built'; readonly sections: ExploredSections }
    | { readonly outcome: 'failed'; readonly failure: 'catalogue' }
  >
}

/** How the screen ends; the run then restores the terminal. */
export type PlaygroundEnding =
  /**
   * Quit, by `Escape`, or by `Ctrl+C` or a `SIGINT`, `interrupt`; from
   * Home, `Escape` returns to the menu and `interrupt` quits Home too.
   */
  | { readonly ending: 'quit'; readonly by: 'escape' | 'interrupt' }
  /** The Catalogue cannot be read for a Readout; its line, exit 1. */
  | { readonly ending: 'failed'; readonly failure: 'catalogue' }
  /** An error that is no port's failure, thrown once the terminal is restored. */
  | { readonly ending: 'threw'; readonly error: unknown }
  /** The screen failed as it was drawn. */
  | { readonly ending: 'screen failed' }
