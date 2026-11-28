import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type { VirtualPace } from '#src/viewer/playback-pace.js'
import type {
  VirtualDivisionSteps,
  VirtualEnding,
} from '#src/viewer/virtual-flow.js'

export interface VirtualViewerProps {
  readonly steps: VirtualDivisionSteps
  /**
   * Typed input in place of the slider: `--numeric-input`, or forced by
   * `NO_COLOR` or `CI` (ADR-0010, ADR-0044).
   */
  readonly typedInput: boolean
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** `--wrap-width`, capped to the terminal's width. */
  readonly wrapWidth: number
  readonly pace: VirtualPace
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The Viewer removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: VirtualEnding) => void
  /** Called once the screen's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time a Round's box has its key handler bound, the slider
   * or the typed Pick box, once a Round (ADR-0012).
   */
  readonly onRoundReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
}

/**
 * `hexagram-interactive`'s Viewer (CLI manual, section 6.4): it opens with
 * an empty Query box, as `hexagram-random`'s; on a Query it begins the
 * Casting, the tabs locked on the Casting tab, and asks for each of the
 * eighteen Divisions in turn: with the sweeping slider, which `Space`
 * stops, its Pick then shown; or with typed input, the typed Pick box,
 * which `Enter` submits, a Pick that is none of the valid Picks refused
 * inline by plain casting's rule. Each Pick taken fills its Round in the
 * Casting tab's ledger and the progress line. After the eighteenth it
 * builds the Cast Consultation, then, as `hexagram-random`'s, the Readout,
 * the keep and the unlock, with the same confirmations, retry and endings.
 * Its states are `virtual-flow.ts`'s.
 *
 * While the typed Pick box is open it holds every key from the screen, as
 * the Query box does, so a digit never moves the tabs; quitting is heard
 * by the Viewer instead. While the slider sweeps, the screen's keys scroll
 * and pan as during Automatic Division's playback.
 *
 * Should drawing it throw, it ends with `threw` as `hexagram-random`'s
 * does, a keep already running completing first.
 */
export function VirtualViewer(props: VirtualViewerProps): ReactElement {
  throw new Error('not built', { cause: { props } })
}
