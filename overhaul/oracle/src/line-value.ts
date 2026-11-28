import type { Round } from '#src/round.js'

/** Old Yin 6, Young Yang 7, Young Yin 8, Old Yang 9. */
export type LineValue = 6 | 7 | 8 | 9

/**
 * A Line's Line Value from its three Rounds: 49 less their three
 * Set-asides, over 4 (ADR-0023). Only the Set-asides are read. Rounds that
 * replay always give one of the four values, so any other is a defect,
 * thrown rather than refused.
 */
export function lineValueOf(line: readonly [Round, Round, Round]): LineValue {
  const value = (49 - line.reduce((sum, { setAside }) => sum + setAside, 0)) / 4
  if (!isLineValue(value)) {
    throw new Error('Defect: three Rounds that give no Line Value', {
      cause: line,
    })
  }
  return value
}

function isLineValue(value: number): value is LineValue {
  return value === 6 || value === 7 || value === 8 || value === 9
}
