import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type { HomeEnding, HomeItem } from '#src/viewer/home-flow.js'

export interface HomeProps {
  /** The item focused as the menu opens: the first, or the one just left. */
  readonly focus: HomeItem | undefined
  /** False under `NO_COLOR`: the banner and the chrome carry no colour. */
  readonly colour: boolean
  /**
   * Whether the banner moves. False under `NO_COLOR`, so a screen reader
   * is never left watching an animation (CLI manual, section 2): the
   * banner then draws one still Figure.
   */
  readonly animated: boolean
  /** `--banner-interval-ms`, 2160 when not given: the banner's pace. */
  readonly bannerIntervalMs: number
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys
   * quits as `Ctrl+C` does. Home removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then takes it down. */
  readonly onEnd: (ending: HomeEnding) => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * Home (CLI manual, section 6.2), full-screen: the banner, then the
 * menu, then the two-line footer, `homeKeyHints` over the focused item's
 * `homeItemNotes`, or the `tooShortForPhysical` note. `home-flow.ts` runs
 * the menu; the terminal's height at `Enter` is read from the screen.
 *
 * The banner draws `homeIdentity`'s three lines over a Figure whose
 * Moving Lines pulse at `bannerIntervalMs`. Which Figure it draws, and
 * how it moves, are the banner's own; it reads no port, so no Random
 * Source failure can end Home. A Moving Line is marked by text as well
 * as colour, as every Figure's is (ADR-0010).
 *
 * The menu lists `homeItems` with `homeItemLabels`, the focused one
 * marked by text. Content that does not fit the terminal is cut at the
 * bottom, the footer kept.
 *
 * It is not a Viewer: it runs no casting (CONTEXT.md, Viewer). Should
 * drawing it throw, it ends with `threw`.
 */
export function Home(props: HomeProps): ReactElement {
  throw new Error('not built', { cause: props })
}
