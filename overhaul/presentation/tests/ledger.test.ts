import type { CompleteCasting, PartialCasting } from '@hexagram/oracle/casting'
import { divide, emptyCasting } from '@hexagram/oracle/division'
import { describe, expect, it } from 'vitest'

import { ledgerOf, partialLedgerOf } from '#src/ledger.js'
import type { LedgerRound } from '#src/readout.js'

// The ledger of a Casting still being made, as a Viewer shows it Round by
// Round while the user divides: the Rounds taken so far in the ledger's
// order (Line 6 down to Line 1, each Line's third Round above its first),
// a Line's Line Value only on its third Round once that is taken, and,
// once the Casting is complete, exactly `ledgerOf`'s rows.

/** Picks that make one complete Casting: every Round's Pick is valid. */
const picks: readonly number[] = [
  1, 24, 17, 30, 2, 9, 47, 20, 3, 12, 33, 25, 7, 40, 18, 22, 5, 31,
]

/** The Casting after each count of Picks, 0 to 17, and the complete one. */
function castingsAlongTheWay(): {
  readonly partials: readonly PartialCasting[]
  readonly complete: CompleteCasting
} {
  const partials: PartialCasting[] = [emptyCasting]
  let casting: PartialCasting = emptyCasting
  for (const pick of picks) {
    const divided = divide(casting, pick)
    if (divided.outcome !== 'divided')
      throw new Error(`Pick ${String(pick)} refused`, { cause: divided })
    if (divided.casting.state === 'complete')
      return { partials, complete: divided.casting }
    casting = divided.casting
    partials.push(casting)
  }
  throw new Error('eighteen Picks made no complete Casting')
}

const { partials, complete } = castingsAlongTheWay()

/** A Round's place in the Casting, 0 being Line 1's first. */
const placeOf = ({ line, round }: LedgerRound): number =>
  (line - 1) * 3 + round - 1

describe('partialLedgerOf', () => {
  it('shows no Round of the Empty Casting', () => {
    expect(partialLedgerOf(emptyCasting)).toEqual([])
  })

  it.each(Array.from({ length: 18 }, (_, taken) => taken))(
    'with %i Rounds taken, shows those Rounds as the complete ledger shows them, in its order',
    (taken) => {
      const casting = partials[taken]
      if (casting === undefined) throw new Error('no such Casting')
      expect(partialLedgerOf(casting)).toEqual(
        ledgerOf(complete).filter((row) => placeOf(row) < taken),
      )
    },
  )

  it('orders Line 1’s Rounds third above first, a later Line above it', () => {
    const shown = partialLedgerOf(partials[4] ?? emptyCasting)
    expect(shown.map(({ line, round }) => [line, round])).toEqual([
      [2, 1],
      [1, 3],
      [1, 2],
      [1, 1],
    ])
  })

  it('shows no Line Value before a Line’s third Round is taken', () => {
    for (const taken of [1, 2])
      for (const row of partialLedgerOf(partials[taken] ?? emptyCasting))
        expect(row.lineValue).toBeUndefined()
  })

  it('shows a finished Line’s Line Value on its third Round alone', () => {
    const shown = partialLedgerOf(partials[5] ?? emptyCasting)
    const lineOne = shown.filter((row) => row.line === 1)
    expect(lineOne.map((row) => row.lineValue)).toEqual([
      complete.transformation[0],
      undefined,
      undefined,
    ])
    expect(
      shown.filter((row) => row.line === 2).map((row) => row.lineValue),
    ).toEqual([undefined, undefined])
  })

  it('reads the Round’s heaps as the complete ledger does', () => {
    const [first] = partialLedgerOf(partials[1] ?? emptyCasting)
    expect(first).toMatchObject({
      line: 1,
      round: 1,
      stalks: 49,
      leftHeap: 1,
      rightHeap: 48,
    })
  })

  it('is exactly ledgerOf once the Casting is complete', () => {
    expect(partialLedgerOf(complete)).toEqual(ledgerOf(complete))
  })
})
