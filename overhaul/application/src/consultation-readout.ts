import type { Consultation } from '@hexagram/consultation-journal/consultation'
import type { Transformation } from '@hexagram/oracle/transformation'
import {
  consultationReadout,
  hexagramsNamed,
  transformationReadout,
  trigramsNamed,
  type ReadoutNames,
  type ResolvedTransformation,
} from '@hexagram/presentation/build-readout'
import type {
  ConsultationReadout,
  NamedHexagram,
  TransformationReadout,
} from '@hexagram/presentation/readout'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'
import type { TrigramName } from '@hexagram/scripture-catalogue/trigram-name'

import {
  lookUpHexagramNames,
  lookUpReceivedSequenceNumber,
  lookUpTrigramNames,
} from '#src/look-up-catalogue.js'
import { resolveTransformation } from '#src/resolve-transformation.js'
import type { ScriptureCatalogue } from '#src/scripture-catalogue.js'

/**
 * A Consultation's Readout in the Reading Preference given: use case 3
 * resolves its Transformation, use case 8 looks up the names of each
 * Hexagram and Trigram `presentation` lists, both with the same preference,
 * and `presentation` builds the Readout. It takes the Catalogue port alone,
 * not the composed use cases, so the Store's body renderer can be built
 * from it before the Store exists. A Catalogue failure rejects the Promise
 * unchanged. It reads no Consultation Id, so it takes a Consultation with
 * or without one: a Recorded Consultation's Readout is built before use
 * case 2 gives it its Id.
 */
export async function consultationReadoutFor(
  ports: { readonly scriptureCatalogue: ScriptureCatalogue },
  consultation: Consultation extends infer Each
    ? Each extends Consultation
      ? Omit<Each, 'id'>
      : never
    : never,
  preference: ReadingPreference,
): Promise<ConsultationReadout> {
  const resolved = await resolveTransformation(
    ports,
    consultation.transformation,
    preference,
  )
  // One lookup at a time, as use case 3 does, so the first rejection stops
  // every later lookup.
  const hexagrams: NamedHexagram[] = []
  for (const hexagram of hexagramsNamed(resolved.resolution)) {
    hexagrams.push({
      hexagram,
      receivedSequenceNumber: await lookUpReceivedSequenceNumber(
        ports,
        hexagram,
      ),
      names: await lookUpHexagramNames(ports, hexagram, preference),
    })
  }
  const trigrams: TrigramName[] = []
  for (const trigram of trigramsNamed(resolved.resolution))
    trigrams.push(...(await lookUpTrigramNames(ports, trigram, preference)))
  return consultationReadout(consultation, resolved, { hexagrams, trigrams })
}

/**
 * The Readout of a Transformation alone, as the Playground explores it:
 * use case 3 behind a UI that sets Line Values (ADR-0037). Use case 3
 * resolves it, use case 8 looks up the names of each Hexagram and Trigram
 * `presentation` lists, both with the same Reading Preference, and
 * `presentation`'s `transformationReadout` builds it. It has no Query, no
 * Divined At and no Casting: nothing is cast and nothing is kept
 * (ADR-0026). A Catalogue failure rejects the Promise unchanged, and the
 * lookups run one at a time, as `consultationReadoutFor`'s do, so the
 * first rejection stops every later one.
 *
 * Its lookups, `resolvedAndNamed`, are the ones `consultationReadoutFor`
 * makes, which adds only the Consultation's Query, Divined At and Casting
 * tab, so they are written once.
 */
export async function transformationReadoutFor(
  ports: { readonly scriptureCatalogue: ScriptureCatalogue },
  transformation: Transformation,
  preference: ReadingPreference,
): Promise<TransformationReadout> {
  const { resolved, names } = await resolvedAndNamed(
    ports,
    transformation,
    preference,
  )
  return transformationReadout(transformation, resolved, names)
}

/**
 * What a Readout of `transformation` is built from: use case 3's result,
 * and the names use case 8 gives each Hexagram and Trigram `presentation`
 * lists, every lookup with the same Reading Preference.
 */
async function resolvedAndNamed(
  ports: { readonly scriptureCatalogue: ScriptureCatalogue },
  transformation: Transformation,
  preference: ReadingPreference,
): Promise<{
  readonly resolved: ResolvedTransformation
  readonly names: ReadoutNames
}> {
  const resolved = await resolveTransformation(
    ports,
    transformation,
    preference,
  )
  // One lookup at a time, as use case 3 does, so the first rejection stops
  // every later lookup.
  const hexagrams: NamedHexagram[] = []
  for (const hexagram of hexagramsNamed(resolved.resolution)) {
    hexagrams.push({
      hexagram,
      receivedSequenceNumber: await lookUpReceivedSequenceNumber(
        ports,
        hexagram,
      ),
      names: await lookUpHexagramNames(ports, hexagram, preference),
    })
  }
  const trigrams: TrigramName[] = []
  for (const trigram of trigramsNamed(resolved.resolution))
    trigrams.push(...(await lookUpTrigramNames(ports, trigram, preference)))
  return { resolved, names: { hexagrams, trigrams } }
}
