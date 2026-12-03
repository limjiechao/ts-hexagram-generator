import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'

import type { ExploredSections } from '#src/readout/ink-sections.js'
import { nextLine, steppedValue } from '#src/viewer/line-stepping.js'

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
 * 1. It opens on `openingTransformation`, Line 1 chosen, with that
 *    Transformation's Readout, which the run builds before mounting.
 * 2. `Shift+↑` and `Shift+↓` choose the Line, wrapping from Line 6 to
 *    Line 1 and back, as the Record form's `↑` and `↓` do. `6` to `9` set
 *    the chosen Line; `→` steps it 7, 9, 8, 6 and `←` back, wrapping, as
 *    the Record form's do (CLI manual, section 6.8, "set as in the
 *    Playground"). A Line is never unset here.
 * 3. Each change asks for the Readout of the Transformation now set,
 *    `readoutWanted`. The Readout on screen stays until the one asked for
 *    is built; a Readout built for a Transformation no longer set is
 *    dropped, so a quick run of keys never shows a stale one last
 *    (ADR-0024: every Moving Line counts, so each Transformation's
 *    passages are its own).
 * 4. `Escape` or `Ctrl+C` quits at once, with no confirmation, since
 *    nothing is lost; a `SIGINT` from outside is treated alike.
 *
 * The Readout keys are every full-screen Readout's (CLI manual, section
 * 6.1): `Tab` and the rest change tab, `↑`, `↓`, `PgUp`, `PgDn`, `g`
 * and `G` scroll, `<` and `>` pan. The screen owns those; this machine
 * owns only the Lines.
 */

/**
 * The Transformation the Playground opens on, as today's: six Young Yang
 * 7s, 乾 with no Moving Line, X之X.
 */
export const openingTransformation: Transformation = [7, 7, 7, 7, 7, 7]

export interface PlaygroundState {
  /** The six Line Values set, Line Position 1 first. */
  readonly transformation: Transformation
  /** The Line the Line keys set. */
  readonly line: LinePosition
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
  /** `Shift+↑` (1) or `Shift+↓` (-1). */
  | { readonly event: 'line chosen'; readonly by: 1 | -1 }
  /** `6` to `9`. */
  | { readonly event: 'value set'; readonly value: LineValue }
  /** `→` (1) or `←` (-1). */
  | { readonly event: 'value stepped'; readonly by: 1 | -1 }
  /** The Readout `readoutWanted` asked for, built. */
  | {
      readonly event: 'readout built'
      readonly transformation: Transformation
      readonly sections: ExploredSections
    }

/**
 * The screen as it opens: `openingTransformation`, Line 1 chosen, and its
 * Readout's sections as the run built them.
 */
export function openingPlayground(sections: ExploredSections): PlaygroundState {
  return {
    transformation: openingTransformation,
    line: 1,
    shown: { transformation: openingTransformation, sections },
  }
}

/**
 * The state after an event. A Readout built for a Transformation other
 * than the one now set changes nothing; setting a Line to the value it
 * holds changes nothing.
 */
export function nextPlaygroundState(
  state: PlaygroundState,
  event: PlaygroundEvent,
): PlaygroundState {
  switch (event.event) {
    case 'line chosen': {
      const line = nextLine(state.line, event.by)
      return line === state.line ? state : { ...state, line }
    }
    case 'value set':
      return withValue(state, event.value)
    case 'value stepped': {
      const current = state.transformation[state.line - 1]
      if (current === undefined) return state
      return withValue(state, steppedValue(current, event.by))
    }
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
