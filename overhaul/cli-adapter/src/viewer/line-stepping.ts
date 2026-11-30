import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'

/*
 * How a Line is chosen and stepped where the user sets Line Values by key:
 * the Record a Consultation form and the Playground, whose Lines are "set
 * as in the Playground" (CLI manual, section 6.8), so the two never drift
 * apart.
 */

/** The four Line Values in the order `→` steps through them. */
export const lineValues: readonly LineValue[] = [6, 7, 8, 9]

/** The Line Value `by` steps from `value`, wrapping from 9 to 6 and back. */
export function steppedValue(value: LineValue, by: 1 | -1): LineValue {
  const at = lineValues.indexOf(value)
  return lineValues[(at + by + lineValues.length) % lineValues.length] ?? value
}

/** The Line `by` moves to from `line`, stopping at Lines 6 and 1. */
export function nextLine(line: LinePosition, by: 1 | -1): LinePosition {
  return linePositions.find((each) => each === line + by) ?? line
}

const linePositions = [
  1, 2, 3, 4, 5, 6,
] as const satisfies readonly LinePosition[]
