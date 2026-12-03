import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'
import type { FigureLine } from '@hexagram/presentation/readout'
import { Text } from 'ink'
import type { ReactElement } from 'react'

import { transformationRows } from '#src/readout/figure-rows.js'
import type { Palette } from '#src/readout/palette.js'
import {
  transformationHeadings,
  type transformationTabNames,
} from '#src/readout/readout-sections.js'
import { BorderedPane } from '#src/viewer/bordered-pane.js'
import { columnWindow, withoutCodes } from '#src/viewer/terminal-text.js'

/** The Transformation tab's name block, as `transformationTabNames` reads it. */
export type TabNames = ReturnType<typeof transformationTabNames>

const isMoving = (value: LineValue): boolean => value === 6 || value === 9

/** The Line Value a Line becomes: a Moving Line's Changed Line, else its own. */
const becomes: Readonly<Record<LineValue, LineValue>> = {
  6: 7,
  7: 7,
  8: 8,
  9: 8,
}

const linePositions: readonly LinePosition[] = [1, 2, 3, 4, 5, 6]

/** The Lines of a Transformation, Line Position 1 first, on either side. */
function figureLines(
  transformation: Transformation,
  side: 'standing' | 'emerging',
): readonly FigureLine[] {
  return linePositions.map((position, index) => {
    const value = transformation[index] ?? 7
    if (side === 'standing')
      return { position, value, change: isMoving(value) ? 'moving' : 'static' }
    return {
      position,
      value: becomes[value],
      change: isMoving(value) ? 'changed' : 'static',
    }
  })
}

/** A row with its cells from `column` on drawn dim, their colours dropped. */
const ghosted = (row: string, column: number): string =>
  `${columnWindow(row, 0, column)}\u001B[2m${withoutCodes(
    columnWindow(row, column, Number.POSITIVE_INFINITY),
  )}\u001B[22m`

/**
 * The Lines pane's rows (CLI manual, section 6.6): the Transformation
 * tab's grid without its title, drawn from the Lines set, `› ` in the
 * chosen Line's indent; then, `withNames`, a blank and the names of the
 * Readout shown, which catch up once the new one is built. With no Moving
 * Line the Emerging side is the Standing one's mirror, drawn dim, the
 * Line rows by the Lines set and the names by the Readout they are
 * from; the headings never are.
 */
export function linesPaneRows(pane: {
  readonly transformation: Transformation
  readonly chosen: LinePosition
  readonly names: TabNames
  /** The Transformation the names are of. */
  readonly namesOf: Transformation
  readonly withNames: boolean
  readonly palette: Palette
}): readonly string[] {
  const { transformation, names, palette } = pane
  const column = names.emergingColumn
  const lineRows = transformationRows(
    { lines: figureLines(transformation, 'standing') },
    { lines: figureLines(transformation, 'emerging') },
    palette,
    column,
  ).map((row, index) => {
    // Line 6 is drawn at the top.
    const marked = 6 - index === pane.chosen ? `› ${row.slice(2)}` : row
    return transformation.some(isMoving) ? marked : ghosted(marked, column)
  })
  const nameRows = pane.namesOf.some(isMoving)
    ? names.rows
    : names.rows.map((row) => ghosted(row, column))
  return [
    transformationHeadings(palette, column),
    ...lineRows,
    ...(pane.withNames && nameRows.length > 0 ? ['', ...nameRows] : []),
  ]
}

/**
 * The Lines pane: its rows in a `BorderedPane` `width` columns wide,
 * panned to `pan`, each row cut at the pane's window, never wrapped.
 */
export function LinesPane(props: {
  readonly rows: readonly string[]
  readonly label: string
  readonly active: boolean
  readonly colour: boolean
  readonly width: number
  readonly pan: number
}): ReactElement {
  const window = Math.max(1, props.width - 2)
  return (
    <BorderedPane
      label={props.label}
      active={props.active}
      colour={props.colour}
      width={props.width}
    >
      <Text>
        {props.rows
          .map((row) => columnWindow(row, props.pan, window))
          .join('\n')}
      </Text>
    </BorderedPane>
  )
}
