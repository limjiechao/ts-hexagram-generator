import { Text } from 'ink'
import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type {
  AutomaticDivisionSteps,
  AutomaticEnding,
} from '#src/viewer/automatic-flow.js'
import type { PlaybackPace } from '#src/viewer/playback-pace.js'

export interface AutomaticViewerProps {
  readonly steps: AutomaticDivisionSteps
  /**
   * Typed input in place of the slider: `--numeric-input`, or forced by
   * `NO_COLOR` or `CI` (ADR-0010, ADR-0044).
   */
  readonly typedInput: boolean
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** `--wrap-width`, capped to the terminal's width. */
  readonly wrapWidth: number
  readonly pace: PlaybackPace
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The Viewer removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: AutomaticEnding) => void
  /** Called once the screen's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /** Called each time a playback box's key handler is bound, once a Round. */
  readonly onRoundReady?: () => void
}

/**
 * `hexagram-random`'s Viewer (CLI manual, section 6.3): it opens with an
 * empty Query box; on a Query it casts, then plays the Casting back on the
 * locked Casting tab, Round by Round, with the settling slider or the typed
 * reveal, `Space` showing the rest at once; then it builds the Readout,
 * keeps the Consultation, and unlocks the tabs on the Readout, the footer
 * naming the file it was kept in. A failed keep leaves the Readout shown
 * with the failure, `r` retrying; quitting then asks to discard it. Its
 * states are `automatic-flow.ts`'s; it runs the steps the state asks for,
 * and the timers of the playback.
 */
export function AutomaticViewer(props: AutomaticViewerProps): ReactElement {
  return <Text>{`not built: ${String(props.typedInput)}`}</Text>
}
