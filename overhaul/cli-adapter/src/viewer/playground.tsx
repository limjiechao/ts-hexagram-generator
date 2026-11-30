import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type { ExploredSections } from '#src/readout/ink-sections.js'
import type {
  PlaygroundEnding,
  PlaygroundSteps,
} from '#src/viewer/playground-flow.js'

export interface PlaygroundProps {
  /**
   * The Readout of `openingTransformation`, which the run builds before
   * mounting, so a Catalogue that cannot be read ends the run with no
   * screen at all.
   */
  readonly opening: ExploredSections
  readonly steps: PlaygroundSteps
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** The Readout's wrap width, 120, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys
   * quits as `Ctrl+C` does. The screen removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: PlaygroundEnding) => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time a Readout built after a change is drawn, so a test
   * reads the screen only once it shows the Transformation now set
   * (ADR-0012).
   */
  readonly onReadoutShown?: () => void
}

/**
 * The Playground's screen (CLI manual, section 6.6): the
 * `playgroundTitle` line; where a Consultation's Readout draws its Query,
 * the six Lines, Line 6 at the top, each `recordLine`'s row, the chosen
 * one marked by text, then `linesHint`; then the full-screen Readout of
 * the Transformation set, `ReadoutScreen`, with three tabs,
 * Transformation, Standing Hexagram and Emerging Hexagram, and no Casting
 * tab, since nothing is cast (CLI manual, section 5), unlocked from the
 * start, `1` to `3` jumping to them; and the footer, the casting
 * Viewers' `keyHints.readout` over `playgroundNote`. `playground-flow.ts`
 * runs the Lines.
 *
 * As the Lines change, the Readout updates: both Hexagrams and every
 * Applicable Passage (ADR-0024). The tab shown stays, and each tab's
 * scroll and pan are kept, clamped to the new text as after a resize.
 *
 * It is not a Viewer: it runs no casting (CONTEXT.md, Viewer). Should
 * drawing it throw, it ends with `threw`. A Readout being built when it
 * ends is dropped: nothing is owed, since nothing is kept.
 */
export function Playground(props: PlaygroundProps): ReactElement {
  throw new Error('not built', { cause: props })
}
