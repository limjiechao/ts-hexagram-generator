import type { ReactElement } from 'react'

import type { RecordDraft, RecordRefusal } from '#src/viewer/record-flow.js'

export interface RecordFormProps {
  readonly draft: RecordDraft
  /** The refusal shown under the form after `Enter`, until the next edit. */
  readonly refusal: RecordRefusal | undefined
  /**
   * What the footer's bottom line says: nothing, `keepingLine` while the
   * Recorded Consultation is kept, or `recordFailedLine` once that failed.
   */
  readonly keep: 'none' | 'keeping' | 'failed'
  readonly colour: boolean
  /**
   * False while a confirmation is open or the keep runs: the form then
   * hears no key.
   */
  readonly active: boolean
  /**
   * Called with an edit of the draft after a key that types or sets
   * something, `Tab` and `Shift+Tab` among them, for the caller to apply to
   * its latest draft, so keys read together each meet the draft the one
   * before left.
   */
  readonly onEdit: (edit: (draft: RecordDraft) => RecordDraft) => void
  /** `Enter`, in any field; the caller checks the draft. */
  readonly onEnter: () => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * The Record a Consultation form (CLI manual, section 6.8), full-screen
 * below the `recordTitle` line: the Query, in the casting Viewers' Query
 * box; Divined At's date, time and UTC offset, each with its placeholder
 * while empty, and `divinedAtHint`; the Transformation's six Lines, Line 6
 * at the top, with `transformationHint`; then the refusal, if any, and the
 * footer with `recordKeyHints`. `Tab` and `Shift+Tab` move between the
 * fields, wrapping; in the Transformation field `↑` and `↓` choose the
 * Line, `6` to `9` set it, and `←` and `→` step it through the four Line
 * Values, an unset Line starting at 6 or 9. `Escape` and `Ctrl+C` are the
 * caller's.
 *
 * Shared with Home, which reaches the same form (CLI manual, section 6.2),
 * so it takes no port and knows nothing of the list.
 */
export function RecordForm(props: RecordFormProps): ReactElement {
  throw new Error('not built', { cause: props })
}
