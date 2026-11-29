import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { isConsultationId } from '@hexagram/consultation-journal/consultation-id'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { CompleteCasting } from '@hexagram/oracle/casting'
import type { Pick } from '@hexagram/oracle/pick'

import { idRandomPart, timeCharacters } from './plain-casting-ports.js'
import { readoutCases } from './readout-cases.js'

// What `hexagram-interactive`'s tests, plain and full-screen, divide: the
// Readout fixtures' all-moving case, which is Virtual. Both runs take the
// same eighteen typed Picks through use case 1's steps from the Empty
// Casting (ADR-0038), and the same Clock read and Random Source draws make
// the same Consultation.

function castCase(name: string): CastConsultation {
  const found = readoutCases.find((each) => each.name === name)
  if (found?.consultation.origin !== 'cast')
    throw new Error(`no cast Readout case ${name}`)
  return found.consultation
}

/** 乾 → 坤, every Line moving, cast by Virtual Division. */
export const allMoving: CastConsultation = castCase('cast-all-moving')

/** Its eighteen Picks, Round by Round from Line 1. */
export const allMovingPicks: readonly Pick[] = allMoving.casting.rounds
  .flat()
  .map((round) => round.pick)

/** The Cast Consultation a run keeps of this Query and Casting, by Virtual Division. */
export function expectedConsultation(
  query: string = allMoving.query,
  casting: CompleteCasting = allMoving.casting,
): CastConsultation {
  if (!isQuery(query)) throw new Error('a blank Query')
  const id = `${timeCharacters(allMoving.divinedAt.epochMilliseconds)}${idRandomPart}`
  if (!isConsultationId(id)) throw new Error(`${id} is no ULID`)
  return {
    ...allMoving,
    id,
    query,
    casting,
    transformation: casting.transformation,
    divisionMethod: 'virtual',
  }
}
