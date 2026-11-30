import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type {
  JournalEnding,
  JournalListing,
  JournalSteps,
} from '#src/viewer/journal-flow.js'

export interface JournalBrowserProps {
  /** The Journal as the run listed it before mounting. */
  readonly listing: JournalListing
  readonly steps: JournalSteps
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** The Readout's wrap width, 120, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The screens remove their listener as they
   * end.
   */
  readonly signals: CommandSignals
  /** Called once, with how they ended; the run then closes the screen. */
  readonly onEnd: (ending: JournalEnding) => void
  /** Called once the list's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time a Readout opened, or the form, has its key handler
   * bound, and each time the list has it bound again after either
   * (ADR-0012).
   */
  readonly onScreenReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
}

/**
 * `hexagram-history`'s full-screen screens (CLI manual, sections 5, 6.7
 * and 6.8): the browse list, which `journal-flow.ts` runs, drawn as the
 * title with both counts, the filter's row while it is open, the rows
 * windowed to keep the focused one in view with a scrollbar beside them,
 * the delete confirmation below them when asked, and the two-line footer;
 * an opened Consultation drawn by the full-screen Readout with its tabs
 * unlocked; and the Record a Consultation form, `RecordForm`. Its strings
 * are `journal-wording.ts`'s.
 *
 * It is not a Viewer: it runs no casting (CONTEXT.md, Viewer). Should
 * drawing it throw, it ends with `threw`, a deletion or keep already
 * running completing first.
 */
export function JournalBrowser(props: JournalBrowserProps): ReactElement {
  throw new Error('not built', { cause: props })
}
