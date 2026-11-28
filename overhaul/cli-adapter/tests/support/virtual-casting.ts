import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import type { Query } from '@hexagram/consultation-journal/query'
import type { CompleteCasting, PartialCasting } from '@hexagram/oracle/casting'
import {
  divide,
  emptyCasting,
  nextRound,
  type NextRound,
} from '@hexagram/oracle/division'

import { xZhiX } from './x-zhi-x-cast.js'

// What Virtual Division's tests divide: the Readout fixtures' X之X Casting,
// its eighteen Picks made one by one through the Oracle from the Empty
// Casting (ADR-0038), as the user would make them, so every partial
// Casting along the way is one the Oracle itself made.

/** X之X's eighteen Picks, Line 1's first Round first. */
export const xZhiXPicks: readonly number[] = xZhiX.casting.rounds
  .flat()
  .map((round) => round.pick)

/** A partial Casting and the Round it awaits. */
export interface Awaiting {
  readonly casting: PartialCasting
  readonly round: NextRound
}

/** The Round the Empty Casting awaits: 49 stalks, Picks 1 to 47. */
export function opening(): Awaiting {
  return awaitingAfter([])
}

/** The partial Casting `picks` make, and the Round it awaits. */
export function awaitingAfter(picks: readonly number[]): Awaiting {
  let casting: PartialCasting = emptyCasting
  for (const pick of picks) {
    const divided = divide(casting, pick)
    if (divided.outcome !== 'divided' || divided.casting.state !== 'partial')
      throw new Error(`Pick ${String(pick)} made no partial Casting`)
    casting = divided.casting
  }
  const next = nextRound(casting)
  if (next.outcome !== 'next') throw new Error('the Casting did not replay')
  return { casting, round: next.round }
}

/** X之X after its first `taken` Picks, 0 to 17, and the Round it awaits. */
export function xZhiXAfter(taken: number): Awaiting {
  return awaitingAfter(xZhiXPicks.slice(0, taken))
}

/** The complete Casting `picks` make: eighteen of them. */
export function completeOf(picks: readonly number[]): CompleteCasting {
  const { casting } = awaitingAfter(picks.slice(0, -1))
  const last = picks.at(-1)
  if (last === undefined) throw new Error('no Picks')
  const divided = divide(casting, last)
  if (divided.outcome !== 'divided' || divided.casting.state !== 'complete')
    throw new Error('eighteen Picks made no complete Casting')
  return divided.casting
}

/** The Cast Consultation a Virtual Casting builds, X之X's Divined At and Id. */
export function virtualConsultation(
  query: Query,
  casting: CompleteCasting = xZhiX.casting,
): CastConsultation {
  return { ...xZhiX, query, casting, divisionMethod: 'virtual' }
}
