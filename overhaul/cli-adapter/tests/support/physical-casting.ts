import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import type { Query } from '@hexagram/consultation-journal/query'
import type { CompleteCasting } from '@hexagram/oracle/casting'
import type { Round } from '@hexagram/oracle/round'

import { xZhiXAfter, xZhiXPicks } from './virtual-casting.js'
import { xZhiX } from './x-zhi-x-cast.js'

// What Physical Division's tests transcribe: the four counts a person
// reads off the heaps for a Pick, as the digits they type, and X之X's
// Rounds transcribed one by one. The counts come from the heaps a Pick
// makes, not from the checks: the left heap holds the Pick, the Hung Stalk
// comes from the right heap, and each heap is counted off in fours.

/** The four counts as typed, in the form's order. */
export interface TypedCounts {
  readonly pilesLeft: string
  readonly remainderLeft: string
  readonly pilesRight: string
  readonly remainderRight: string
}

/** A heap counted off in fours: its piles and a Remainder of 1 to 4. */
function countedOff(heap: number): readonly [number, number] {
  const remainder = heap % 4 === 0 ? 4 : heap % 4
  return [(heap - remainder) / 4, remainder]
}

/** The counts a person reads off the heaps a Pick makes of `stalks`. */
export function countsFor(stalks: number, pick: number): TypedCounts {
  const [pilesLeft, remainderLeft] = countedOff(pick)
  const [pilesRight, remainderRight] = countedOff(stalks - pick - 1)
  return {
    pilesLeft: String(pilesLeft),
    remainderLeft: String(remainderLeft),
    pilesRight: String(pilesRight),
    remainderRight: String(remainderRight),
  }
}

/** The counts of X之X's Round that makes `taken` Picks, 1 to 18. */
export function xZhiXCounts(taken: number): TypedCounts {
  const pick = xZhiXPicks[taken - 1]
  if (pick === undefined) throw new Error(`no Pick ${String(taken)}`)
  return countsFor(xZhiXAfter(taken - 1).round.stalks, pick)
}

/** X之X's Round that makes `taken` Picks, 1 to 18, as the Casting holds it. */
export function xZhiXRound(taken: number): Round {
  const round = xZhiX.casting.rounds.flat()[taken - 1]
  if (round === undefined) throw new Error(`no Round ${String(taken)}`)
  return round
}

/** The Cast Consultation a Physical Casting builds, X之X's Divined At and Id. */
export function physicalConsultation(
  query: Query,
  casting: CompleteCasting = xZhiX.casting,
): CastConsultation {
  return { ...xZhiX, query, casting, divisionMethod: 'physical' }
}
