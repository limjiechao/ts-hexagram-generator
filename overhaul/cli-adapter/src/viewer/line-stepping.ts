import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'

/*
 * How a Line is chosen and stepped where the user sets Line Values by key:
 * the Record a Consultation form and the Playground, whose Lines are "set
 * as in the Playground" (CLI manual, section 6.8), so the two never drift
 * apart. `→` steps a Line Value 7, 9, 8, 6 and `←` back, both wrapping;
 * `Space` flips its Polarity, Young to Young and Old to Old; `↑` and `↓`
 * choose the Line, wrapping from Line 6 to Line 1 and back (CLI manual,
 * section 6.6).
 */

/** The four Line Values in the order `→` steps through them. */
export const lineValues: readonly LineValue[] = [7, 9, 8, 6]

/** The Line Value `by` steps from `value`, wrapping from 6 to 7 and back. */
export function steppedValue(value: LineValue, by: 1 | -1): LineValue {
  const at = lineValues.indexOf(value)
  return lineValues[(at + by + lineValues.length) % lineValues.length] ?? value
}

/** `value` with its Polarity flipped: 7 and 8 swap, as do 9 and 6. */
export function flippedValue(value: LineValue): LineValue {
  return flipped[value]
}

const flipped = { 6: 9, 7: 8, 8: 7, 9: 6 } as const satisfies Record<
  LineValue,
  LineValue
>

/** The Line `by` moves to from `line`, wrapping from Line 6 to Line 1 and back. */
export function nextLine(line: LinePosition, by: 1 | -1): LinePosition {
  const at = linePositions.indexOf(line)
  return (
    linePositions[(at + by + linePositions.length) % linePositions.length] ??
    line
  )
}

const linePositions = [
  1, 2, 3, 4, 5, 6,
] as const satisfies readonly LinePosition[]
