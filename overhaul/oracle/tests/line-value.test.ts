import { describe, expect, it } from 'vitest'

import type { CompleteCasting, PartialCasting } from '#src/casting.js'
import { divide, emptyCasting, nextRound } from '#src/division.js'
import { lineValueOf, type LineValue } from '#src/line-value.js'
import type { Round } from '#src/round.js'

// A Line's Line Value from its three Rounds (ADR-0023): 49 less the three
// Set-asides, over 4, so a Viewer can show it once a Line's third Round is
// taken, before the Casting is complete. The Oracle's own last Division
// step yields the same, so the two can never disagree.

/**
 * A Round with only its Set-aside mattering to the Line Value: the first
 * Round of a Line sets aside 5 or 9, the second and third 4 or 8.
 */
const roundSettingAside = (setAside: 4 | 5 | 8 | 9, stalks = 49): Round => ({
  stalks,
  // Placeholders: the rule reads the Set-aside alone.
  pick: 21,
  remainderLeft: 1,
  remainderRight: 3,
  setAside,
})

const lineSettingAside = (
  first: 5 | 9,
  second: 4 | 8,
  third: 4 | 8,
): readonly [Round, Round, Round] => [
  roundSettingAside(first, 49),
  roundSettingAside(second, 49 - first),
  roundSettingAside(third, 49 - first - second),
]

describe('lineValueOf: the classical rule', () => {
  const rows: readonly (readonly [
    string,
    readonly [5 | 9, 4 | 8, 4 | 8],
    LineValue,
  ])[] = [
    ['Old Yang: 5, 4 and 4 set aside leave 36', [5, 4, 4], 9],
    ['Young Yin: 9, 4 and 4 set aside leave 32', [9, 4, 4], 8],
    ['Young Yin: 5, 8 and 4 set aside leave 32', [5, 8, 4], 8],
    ['Young Yin: 5, 4 and 8 set aside leave 32', [5, 4, 8], 8],
    ['Young Yang: 9, 8 and 4 set aside leave 28', [9, 8, 4], 7],
    ['Young Yang: 5, 8 and 8 set aside leave 28', [5, 8, 8], 7],
    ['Old Yin: 9, 8 and 8 set aside leave 24', [9, 8, 8], 6],
  ]

  it.each(rows)('%s', (_name, [first, second, third], value) => {
    expect(lineValueOf(lineSettingAside(first, second, third))).toBe(value)
  })

  it('reads the Set-asides alone, not the stalks or the Pick', () => {
    const line = lineSettingAside(5, 4, 4)
    const repicked: readonly [Round, Round, Round] = [
      { ...line[0], pick: 1 },
      { ...line[1], pick: 30 },
      { ...line[2], pick: 7 },
    ]
    expect(lineValueOf(repicked)).toBe(lineValueOf(line))
  })
})

/** A seeded run of Picks, so each Casting below is the same at every run. */
function picksFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return state
  }
}

/** A complete Casting made through the Oracle's own Division steps. */
function castWith(seed: number): CompleteCasting {
  const next = picksFrom(seed)
  let casting: PartialCasting = emptyCasting
  for (;;) {
    const awaited = nextRound(casting)
    if (awaited.outcome !== 'next')
      throw new Error('the Casting did not replay')
    const { min, max } = awaited.round.validPicks
    const divided = divide(casting, min + (next() % (max - min + 1)))
    if (divided.outcome !== 'divided') throw new Error('a valid Pick refused')
    if (divided.casting.state === 'complete') return divided.casting
    casting = divided.casting
  }
}

describe('lineValueOf: the same as the Oracle’s last Division step', () => {
  it('equals each Line Value of the Transformation a complete Casting yields', () => {
    const values = new Set<LineValue>()
    for (let seed = 1; seed <= 200; seed += 1) {
      const casting = castWith(seed)
      for (const [index, line] of casting.rounds.entries()) {
        const value = lineValueOf(line)
        expect(value).toBe(casting.transformation[index])
        values.add(value)
      }
    }
    // Two hundred Castings reach every Line Value, so no value goes unchecked.
    expect([...values].toSorted()).toEqual([6, 7, 8, 9])
  })
})
