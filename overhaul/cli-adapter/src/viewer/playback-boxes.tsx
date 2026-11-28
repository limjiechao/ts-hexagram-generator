import { Text } from 'ink'
import type { ReactElement } from 'react'

import type { RoundShown } from '#src/viewer/automatic-flow.js'

/*
 * The boxes the Viewer draws for the Query and below the tabs while
 * Automatic Division plays back (CLI manual, section 6.3). Each is bound to
 * the keys it takes only while `active`, so a confirmation holds the keys
 * alone, and calls `onReady` once its key handler is bound (ADR-0012).
 */

export interface QueryBoxProps {
  readonly draft: string
  /** False once the Query is entered: the box then shows it, unchangeable. */
  readonly editing: boolean
  readonly innerColumns: number
  readonly colour: boolean
  /**
   * Called with the draft after a printable key or `Backspace`; `Escape`
   * and every `Ctrl` key are left to the screen.
   */
  readonly onDraft: (draft: string) => void
  /** `Enter`, blank Query or not; the flow refuses a blank one. */
  readonly onEnter: () => void
  readonly onReady?: () => void
}

/**
 * The Query box: a `▌` bar before each wrapped line, the draft with a
 * cursor, or the placeholder, dimmed, while it is empty. A Query is typed
 * on one line; `q` and `Space` are typed like any other key.
 */
export function QueryBox(props: QueryBoxProps): ReactElement {
  return <Text>{`not built: ${props.draft}`}</Text>
}

export interface SettlingSliderProps {
  readonly round: RoundShown
  /** The time of one step, from `sliderStepMs`. */
  readonly stepMs: number
  /** How long it moves before it may settle (`--cast-bounce-ms`). */
  readonly bounceMs: number
  /** How long the settled heaps stay before `onShown`. */
  readonly settledHoldMs: number
  readonly innerColumns: number
  /** The box's pan, which `<` and `>` move on a narrow terminal. */
  readonly pan: number
  readonly colour: boolean
  /** False while a confirmation is open: the slider stops and hears nothing. */
  readonly active: boolean
  /** The Round is shown: the slider has settled on its Pick and held. */
  readonly onShown: () => void
  /** `Space`. */
  readonly onSkip: () => void
  readonly onReady?: () => void
}

/**
 * The settling slider: a bar of the Round's valid Picks with a cursor that
 * sweeps it end to end, one step at a time, showing no number while it
 * moves; once `bounceMs` has passed, it settles where its sweep next
 * passes the machine's Pick, never jumping there, and the heaps appear
 * under it. A box wider than the terminal pans.
 */
export function SettlingSlider(props: SettlingSliderProps): ReactElement {
  return <Text>{`not built: ${String(props.round.pick)}`}</Text>
}

export interface TypedRevealProps {
  readonly round: RoundShown
  /** The pause before the Pick appears (`--cast-reveal-ms`). */
  readonly revealMs: number
  readonly innerColumns: number
  /** False while a confirmation is open: the pause stops and hears nothing. */
  readonly active: boolean
  /** The Pick has appeared: the Round is shown. */
  readonly onShown: () => void
  /** `Space`. */
  readonly onSkip: () => void
  readonly onReady?: () => void
}

/**
 * The typed reveal, with typed input in place of the slider (CLI manual,
 * section 2): three rows, the heading, the Round with its Pick once it
 * appears, and how to skip. Nothing moves, so a screen reader or a script
 * is never left watching an animation (ADR-0010, ADR-0044).
 */
export function TypedReveal(props: TypedRevealProps): ReactElement {
  return <Text>{`not built: ${String(props.round.pick)}`}</Text>
}
