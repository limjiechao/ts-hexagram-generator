import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type {
  PhysicalDivisionSteps,
  PhysicalEnding,
} from '#src/viewer/physical-flow.js'
import type { PhysicalPace } from '#src/viewer/playback-pace.js'

/**
 * The fewest terminal rows the Transcription form is drawn in (ADR-0010,
 * ADR-0011): `hexagram-manual` refuses to start under it, and the Viewer
 * shows `tooShortNotice` in the form's place while the terminal is under
 * it during a Casting.
 */
export const transcriptionMinimumRows = 32

export interface PhysicalViewerProps {
  readonly steps: PhysicalDivisionSteps
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** `--wrap-width`, capped to the terminal's width. */
  readonly wrapWidth: number
  readonly pace: PhysicalPace
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The Viewer removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: PhysicalEnding) => void
  /** Called once the screen's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time the form has its key handler bound, once for each
   * Round awaited (ADR-0012).
   */
  readonly onRoundReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
  /**
   * Called each time the help overlay has its key handler bound, once for
   * each time it opens (ADR-0012).
   */
  readonly onHelpReady?: () => void
}

/**
 * `hexagram-manual`'s Viewer (CLI manual, section 6.5), over the casting
 * Viewers' shared shell: it opens with an empty Query box; on a Query it
 * begins the Casting, the tabs locked on the Casting tab, and asks for
 * each of the eighteen Transcriptions in turn in the Transcription form.
 * Each Round committed fills its Round in the ledger and the progress
 * line, and is shown resolved for `pace.revealMs` or until `Enter`. After
 * the eighteenth it builds the Cast Consultation, then, as
 * `hexagram-random`'s, the Readout, the keep and the unlock, with the same
 * confirmations, retry and endings. Its states are `physical-flow.ts`'s.
 *
 * `Ctrl+R` retracts a Line by `lineRetraction`'s window, and `?` opens the
 * help overlay in the form's place. While the terminal is under
 * `transcriptionMinimumRows` during a Casting, `tooShortNotice` replaces
 * the form, which then hears no key, and nothing transcribed is lost.
 *
 * Should drawing it throw, it ends with `threw` as `hexagram-random`'s
 * does, a keep already running completing first.
 */
export function PhysicalViewer(props: PhysicalViewerProps): ReactElement {
  throw new Error('not built', { cause: props })
}
