import { Text } from 'ink'
import type { ReactElement, ReactNode } from 'react'

import type {
  FooterContent,
  ScreenSections,
} from '#src/viewer/readout-screen-model.js'

/**
 * A box drawn between the tabs' text and the footer: the settling slider,
 * the typed reveal, or a confirmation. `render` takes the columns inside
 * the screen's padding and the box's pan, which `<` and `>` move when the
 * box is wider than the terminal; `panResetKey` changing (a new Round)
 * sets the pan back to 0.
 */
export interface BelowTabsBox {
  readonly rows: number
  readonly columns: number
  readonly panResetKey: string
  readonly render: (innerColumns: number, pan: number) => ReactNode
}

export interface ReadoutScreenProps {
  /** The line above the Query. */
  readonly title: string
  /**
   * The Query slot above the tabs: the Query box while the Query is typed
   * and the Casting plays back, then the Readout's Query section, Divined
   * At included. `queryRows` is the rows it takes, so the tabs do not jump
   * when one replaces the other.
   */
  readonly query: (innerColumns: number) => ReactNode
  readonly queryRows: number
  readonly sections: ScreenSections
  /** Whether the tabs' text is dimmed, as while the Query is typed. */
  readonly dimmed: boolean
  /** The content wrap width (`--wrap-width`), capped to the terminal's. */
  readonly wrapWidth: number
  /**
   * Whether the screen's own chrome is coloured. Without colour, as under
   * `NO_COLOR`, it keeps bold, inverse and dim, which carry no colour, so
   * the active tab and a dimmed placeholder still show (ADR-0044).
   */
  readonly colour: boolean
  readonly box?: BelowTabsBox
  /** The ledger row the Casting tab keeps in view while it plays back. */
  readonly follow?: number
  /** The footer's key hints and bottom line; the screen adds the status. */
  readonly footer: Omit<FooterContent, 'status'>
  /** While true, every key is left to the confirmation that holds them. */
  readonly keysHeld: boolean
  /** `Escape`. */
  readonly onQuit: () => void
  /** `Ctrl+C`. */
  readonly onInterrupt: () => void
  /**
   * Called once, after the screen's key handler is bound, so a test writes
   * its first key only then (ADR-0012).
   */
  readonly onReady?: () => void
}

/**
 * The full-screen Readout: the title, the Query, the tab bar, the active
 * tab's text scrolled and panned with a scrollbar beside it, the box below
 * the tabs, and the two-line footer, all within the terminal's rows and
 * columns, which a resize changes (CLI manual, sections 5 and 6.1). It
 * owns the tabs, scroll and pan (`readout-screen-model.ts`), and nothing
 * of the Casting or the keep.
 */
export function ReadoutScreen(props: ReadoutScreenProps): ReactElement {
  return <Text>{`not built: ${props.title}`}</Text>
}
