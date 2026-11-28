import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { isConsultationId } from '@hexagram/consultation-journal/consultation-id'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { CompleteCasting, PartialCasting } from '@hexagram/oracle/casting'
import { divide, emptyCasting, nextRound } from '@hexagram/oracle/division'
import type { Remainder } from '@hexagram/oracle/remainder'

import { idDraws, idRandomPart, timeCharacters } from './plain-casting-ports.js'
import { readoutCases } from './readout-cases.js'

// What `hexagram-random`'s tests, plain and full-screen, cast: the Readout
// fixtures' X之X case by Automatic Division. Both runs draw through use
// case 1's steps from the Empty Casting (ADR-0038), so the same draws
// make the same Casting, and the same Clock read the same Consultation.

function castCase(name: string): CastConsultation {
  const found = readoutCases.find((each) => each.name === name)
  if (found?.consultation.origin !== 'cast')
    throw new Error(`no cast Readout case ${name}`)
  return found.consultation
}

/** X之X, cast by Automatic Division, the one such case among the fixtures. */
export const xZhiX: CastConsultation = castCase('cast-x-zhi-x')

const remainders: readonly Remainder[] = [1, 2, 3, 4]

/**
 * The draws by which the Remainder-Group policy makes this Casting's Picks
 * (ADR-0023): for each Round, the draw of the Pick's Remainder Group, 0 to
 * 3 for Remainders 1 to 4, then its place within the group.
 */
export function pickDraws(casting: CompleteCasting): number[] {
  const draws: number[] = []
  let partial: PartialCasting = emptyCasting
  for (const pick of casting.rounds.flat().map((round) => round.pick)) {
    const next = nextRound(partial)
    if (next.outcome !== 'next') throw new Error('the Casting did not replay')
    const at = remainders.findIndex((remainder) =>
      next.round.remainderGroups[remainder].includes(pick),
    )
    const remainder = remainders[at]
    if (remainder === undefined) throw new Error(`no group holds ${pick}`)
    draws.push(at, next.round.remainderGroups[remainder].indexOf(pick))
    const result = divide(partial, pick)
    if (result.outcome !== 'divided') throw new Error(`refused Pick ${pick}`)
    if (result.casting.state === 'partial') partial = result.casting
  }
  return draws
}

/** Every draw a run makes: the eighteen Picks, then the Id's sixteen. */
export const allDraws: readonly number[] = [
  ...pickDraws(xZhiX.casting),
  ...idDraws,
]

/** The Cast Consultation a run keeps of this Query, by Automatic Division. */
export function expectedConsultation(
  query: string = xZhiX.query,
): CastConsultation {
  if (!isQuery(query)) throw new Error('a blank Query')
  const id = `${timeCharacters(xZhiX.divinedAt.epochMilliseconds)}${idRandomPart}`
  if (!isConsultationId(id)) throw new Error(`${id} is no ULID`)
  return {
    ...xZhiX,
    id,
    query,
    divisionMethod: 'automatic',
  }
}
