import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'

import { lineGlyph } from '#src/readout/figure-rows.js'

// The Playground's two bordered panes as a frame draws them (CLI manual,
// section 6.6): the Lines pane on top, the Readout pane below, each found
// by the label on its top edge. The Lines pane draws the Readout's
// Transformation tab's Figures side by side, so a Line's row is found by
// its Line Position's label, and only inside the Lines pane, since the
// Readout's own tabs draw the same cells.

/** The label on the Lines pane's top edge. */
export const linesPaneLabel = 'Lines · E'

/** The label on the Readout pane's top edge. */
export const readoutPaneLabel = 'Readout · V'

const positionLabels: Readonly<Record<LinePosition, string>> = {
  1: '（初, 1st）',
  2: '（二, 2nd）',
  3: '（三, 3rd）',
  4: '（四, 4th）',
  5: '（五, 5th）',
  6: '（上, 6th）',
}

/** A Line Position's label, as the Transformation tab draws it. */
export const positionLabel = (position: LinePosition): string =>
  positionLabels[position]

/**
 * A Line's cell, as the Transformation tab draws it on either side:
 * `7  ━━━━━━━━━  （初, 1st）`.
 */
export const lineCell = (position: LinePosition, value: LineValue): string =>
  `${String(value)}  ${lineGlyph(value)}  ${positionLabels[position]}`

/** A pane as drawn: its border's style, and the frame rows it spans. */
export interface Pane {
  readonly border: 'double' | 'round' | 'neither'
  /** The frame row of its top edge. */
  readonly top: number
  /** The frame row of its bottom edge. */
  readonly bottom: number
  /** Its top edge, trimmed. */
  readonly topEdge: string
  /** Its bottom edge, trimmed. */
  readonly bottomEdge: string
  /** The rows between its edges, each trimmed. */
  readonly sides: readonly string[]
}

/** The pane whose top edge carries `label`, or undefined if none does. */
export function paneIn(
  lines: readonly string[],
  label: string,
): Pane | undefined {
  const top = lines.findIndex((each) => each.includes(label))
  if (top === -1) return undefined
  const topEdge = (lines[top] ?? '').trim()
  let border: Pane['border'] = 'neither'
  if (topEdge.startsWith('╔')) border = 'double'
  else if (topEdge.startsWith('╭')) border = 'round'
  const closing = border === 'double' ? '╚' : '╰'
  const bottom = lines.findIndex(
    (each, index) => index > top && each.trim().startsWith(closing),
  )
  if (bottom === -1) return undefined
  return {
    border,
    top,
    bottom,
    topEdge,
    bottomEdge: (lines[bottom] ?? '').trim(),
    sides: lines.slice(top + 1, bottom).map((each) => each.trim()),
  }
}

/** The pane whose top edge carries `label`; fails the row if none does. */
export function paneOf(lines: readonly string[], label: string): Pane {
  const pane = paneIn(lines, label)
  if (pane === undefined) throw new Error(`no pane labelled ${label} drawn`)
  return pane
}

const leadingSpaces = (row: string): number =>
  row.length - row.trimStart().length

/**
 * The Lines pane's text: each row between its edges, its side borders and
 * the pane's own left padding taken off, its end trimmed, and blank rows
 * at its top and bottom left out. The Transformation tab's rows each start
 * with a two-column indent, which holds the chosen Line's `› `.
 */
export function linesPaneText(lines: readonly string[]): readonly string[] {
  const inside = paneOf(lines, linesPaneLabel).sides.map((each) =>
    each.slice(1, -1).trimEnd(),
  )
  const drawn = inside.filter((each) => each.trim() !== '')
  // The pane's padding: the fewest spaces any row starts with, which the
  // chosen Line's row, starting with `›`, decides once it is in view.
  const padding = Math.min(...drawn.map(leadingSpaces))
  const text = inside.map((each) => each.slice(padding))
  const first = text.findIndex((each) => each !== '')
  const last = text.findLastIndex((each) => each !== '')
  return first === -1 ? [] : text.slice(first, last + 1)
}

/** The Lines pane's row for Line `position`; fails the row if none. */
export function lineRowIn(
  lines: readonly string[],
  position: LinePosition,
): string {
  const row = linesPaneText(lines).find((each) =>
    each.includes(positionLabels[position]),
  )
  if (row === undefined)
    throw new Error(`the Lines pane shows no Line ${String(position)}`)
  return row
}
