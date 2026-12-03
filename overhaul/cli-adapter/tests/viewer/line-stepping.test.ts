import type { LinePosition } from '@hexagram/oracle/line-position'
import { describe, expect, it } from 'vitest'

import {
  flippedValue,
  nextLine,
  steppedValue,
} from '#src/viewer/line-stepping.js'

// The Line keys shared by the Playground's Lines and the Record form's
// Transformation field (CLI manual, sections 6.6 and 6.8), pure: `→` steps
// a Line Value 7, 9, 8, 6 and `←` back, both wrapping; `Space` flips its
// Polarity, Young to Young and Old to Old; `↑` and `↓` choose the Line,
// wrapping from Line 6 to Line 1 and back.

const allLines: readonly LinePosition[] = [1, 2, 3, 4, 5, 6]

describe('stepping a Line Value', () => {
  it.each([
    { from: 7, to: 9 },
    { from: 9, to: 8 },
    { from: 8, to: 6 },
    { from: 6, to: 7 },
  ] as const)('→ steps $from to $to', ({ from, to }) => {
    expect(steppedValue(from, 1)).toBe(to)
  })

  it.each([
    { from: 7, to: 6 },
    { from: 6, to: 8 },
    { from: 8, to: 9 },
    { from: 9, to: 7 },
  ] as const)('← steps $from to $to', ({ from, to }) => {
    expect(steppedValue(from, -1)).toBe(to)
  })
})

describe('flipping a Line Value', () => {
  it.each([
    { from: 7, to: 8 },
    { from: 8, to: 7 },
    { from: 9, to: 6 },
    { from: 6, to: 9 },
  ] as const)('Space flips $from to $to', ({ from, to }) => {
    expect(flippedValue(from)).toBe(to)
  })
})

describe('choosing the Line', () => {
  it('↑ chooses the Line above, wrapping from Line 6 to Line 1', () => {
    expect(allLines.map((line) => nextLine(line, 1))).toEqual([
      2, 3, 4, 5, 6, 1,
    ])
  })

  it('↓ chooses the Line below, wrapping from Line 1 to Line 6', () => {
    expect(allLines.map((line) => nextLine(line, -1))).toEqual([
      6, 1, 2, 3, 4, 5,
    ])
  })
})
