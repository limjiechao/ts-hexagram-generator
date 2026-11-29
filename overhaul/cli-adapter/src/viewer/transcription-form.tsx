import type { ReactElement } from 'react'

import type {
  RoundTranscribed,
  TranscriptionDraft,
} from '#src/viewer/physical-flow.js'
import type { StripState } from '#src/viewer/viewer-wording.js'

/*
 * The Transcription form below the tabs (CLI manual, section 6.5; ADR-0011's
 * four-field entry): the title row; the diagram, the Round's stalks
 * branching into the left and right heap cards, each its piles of four,
 * Remainder and total, the Hung Stalk on the right, joining into the
 * counted stalks and the `MISSING STALKS` gauge; beside the cards the
 * prompt for the focused count, its hint, the count typed so far, and
 * one dot for each count; and the strip. Its rows are built pure and the
 * box pans with `<` and `>` on a terminal narrower than its natural width,
 * as today. It draws the same rows whether the counts are being typed or
 * the Round is resolved; while resolved the cards are highlighted and the
 * prompt gives way to `roundResolvedLines`.
 */

export interface TranscriptionFormProps {
  readonly round: RoundTranscribed
  readonly draft: TranscriptionDraft
  /** What the strip names, from `transcribe`'s outcome on the draft. */
  readonly strip: StripState
  /** Whether the form shows the Round resolved. */
  readonly resolved: boolean
  readonly innerColumns: number
  readonly pan: number
  readonly colour: boolean
  /**
   * Whether the form hears keys: false while a confirmation or the help
   * overlay is open, and while the terminal is too short.
   */
  readonly active: boolean
  /** An edit of the focused count, applied to the latest draft. */
  readonly onTyped: (edit: (typed: string) => string) => void
  readonly onMoved: (by: 1 | -1) => void
  readonly onEnter: () => void
  /** `Ctrl+R`. */
  readonly onRetract: () => void
  /** `?`. */
  readonly onHelp: () => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * The form. Its own keys: ASCII digits, typed into the focused count up to
 * its length (two for a pile count, one for a Remainder), a chunk holding
 * anything else typing nothing; `Backspace` and `Forward-Delete`; `Tab`
 * and `Shift+Tab`; `Enter`; `Ctrl+R`; `?`. It leaves every other key to
 * the screen, so `↑`, `↓` and the rest scroll the ledger and `<` and `>`
 * pan the form. While the Round is shown resolved it hears `Enter` alone.
 */
export function TranscriptionForm(props: TranscriptionFormProps): ReactElement {
  throw new Error('not built', { cause: props })
}

/**
 * The form's rows and natural columns, border included: the same for every
 * Round, so the tabs never jump. Its rows leave the ledger at least one
 * row on a 32-row terminal with a one-row Query (ADR-0010).
 */
export const transcriptionFormSize: {
  readonly rows: number
  readonly columns: number
} = { rows: 24, columns: 97 }

/** The help overlay's box, in place of the form and of its rows. */
export interface PhysicalHelpProps {
  readonly innerColumns: number
  readonly colour: boolean
  /** `?` or `Escape`. */
  readonly onClose: () => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * The help overlay: `physicalHelpTitle`, `physicalHelpLines` wrapped to the
 * box and scrolled within it by `↑`, `↓`, `PgUp`, `PgDn`, `g` and `G`, and
 * `physicalHelpHints`. While open it holds every key but `Ctrl+C`.
 */
export function PhysicalHelp(props: PhysicalHelpProps): ReactElement {
  throw new Error('not built', { cause: props })
}
