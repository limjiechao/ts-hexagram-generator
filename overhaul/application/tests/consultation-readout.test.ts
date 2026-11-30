import type { Consultation } from '@hexagram/consultation-journal/consultation'
import { isDay, type Day } from '@hexagram/consultation-journal/divined-at'
import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import type { Transformation } from '@hexagram/oracle/transformation'
import type { ConsultationReadout } from '@hexagram/presentation/readout'
import type { Citation } from '@hexagram/scripture-catalogue/citation'
import type { Edition } from '@hexagram/scripture-catalogue/edition'
import {
  isEditionId,
  type EditionId,
} from '@hexagram/scripture-catalogue/edition-id'
import type { PassageText } from '@hexagram/scripture-catalogue/passage-text'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'
import type { ReceivedSequenceNumber } from '@hexagram/scripture-catalogue/received-sequence-number'
import type { Work } from '@hexagram/scripture-catalogue/work'
import { describe, expect, it } from 'vitest'

import {
  consultationReadoutFor,
  transformationReadoutFor,
} from '#src/consultation-readout.js'
import type { ScriptureCatalogue } from '#src/scripture-catalogue.js'

// A Transformation's Readout on its own, as the Playground explores it,
// against a Consultation's Readout of the same Transformation: the same
// Hexagrams, names, passages and Editions, in the same order, less the
// Query, Divined At and Casting tab. Every Edition, name and text below is
// invented; none is real scripture.

function editionId(slug: string): EditionId {
  if (!isEditionId(slug)) throw new Error(`the slug ${slug} is malformed`)
  return slug
}

function query(text: string): Query {
  if (!isQuery(text)) throw new Error('a blank Query')
  return text
}

function day(year: number, month: number, dayOfMonth: number): Day {
  const value = { precision: 'day', year, month, day: dayOfMonth } as const
  if (!isDay(value)) throw new Error('no such day')
  return value
}

/** An invented Chinese Edition and an invented Translation of each Work. */
function editionsOf(work: Work): readonly [Edition, Edition] {
  return [
    {
      id: editionId(`invented-${work}-chinese`),
      work,
      shortName: `Invented ${work}`,
      title: `An invented copy of the ${work} Work (nowhere, 2026)`,
      script: 'traditional',
      witness: { description: `an invented copy of the ${work} Work` },
      unidentified: false,
      licence: 'public-domain',
    },
    {
      id: editionId(`invented-${work}-translation`),
      work,
      shortName: `Invented ${work} translation`,
      title: `An invented translation of the ${work} Work (nowhere, 2026)`,
      language: 'en',
      witness: { description: `an invented translation of the ${work} Work` },
      unidentified: false,
      licence: 'in-copyright',
    },
  ]
}

function textsFor(citation: Citation): readonly PassageText[] {
  return editionsOf(citation.work).map((edition) => ({
    citation,
    edition,
    text: `invented text for ${JSON.stringify(citation)} in ${edition.id}`,
  }))
}

const preference: ReadingPreference = {
  script: 'traditional',
  translations: [editionId('invented-zhouyi-translation')],
  commentaries: ['tuan', 'daxiang', 'xiaoxiang'],
  yilinVerse: true,
}

type Member = Exclude<keyof ScriptureCatalogue, 'editions'>

/**
 * An invented Catalogue that records each call, by member, with the
 * preference it was given. The member named `failing` rejects with
 * `failure` the first time it is called; asking for Editions fails the
 * row, since a Readout needs none.
 */
function recordingCatalogue(
  options: { readonly failing?: Member; readonly failure?: Error } = {},
) {
  const calls: string[] = []
  const preferences: ReadingPreference[] = []
  let failed = false
  const answer = <T>(member: Member, value: T): Promise<T> => {
    if (options.failing === member && !failed) {
      failed = true
      calls.push(`${member} failed`)
      return Promise.reject(options.failure ?? new Error('invented failure'))
    }
    calls.push(member)
    return Promise.resolve(value)
  }
  const [chinese, translation] = editionsOf('zhouyi')
  const catalogue: ScriptureCatalogue = {
    passageTexts: (citation, given) => {
      preferences.push(given)
      return answer('passageTexts', textsFor(citation))
    },
    hexagramNames: (hexagram, given) => {
      preferences.push(given)
      return answer('hexagramNames', [
        { hexagram, edition: chinese, name: '擬名' },
        { hexagram, edition: translation, name: 'Invented name' },
      ])
    },
    receivedSequenceNumber: () =>
      answer<ReceivedSequenceNumber>('receivedSequenceNumber', 37),
    trigramNames: (trigram, given) => {
      preferences.push(given)
      return answer('trigramNames', [
        { trigram, edition: chinese, name: '擬', imagery: '擬象' },
        {
          trigram,
          edition: translation,
          name: 'invented',
          imagery: 'an invented image',
        },
      ])
    },
    editions: () => {
      calls.push('editions')
      return Promise.reject(new Error('a Readout asked for Editions'))
    },
  }
  return { catalogue, calls, preferences }
}

/** A Recorded Consultation of the Transformation, its Query invented. */
function recordedOf(
  transformation: Transformation,
): Omit<Extract<Consultation, { origin: 'recorded' }>, 'id'> {
  return {
    origin: 'recorded',
    query: query('Will the ferry at Greyfen Ford run before the frost?'),
    divinedAt: day(2026, 11, 2),
    transformation,
  }
}

/** A Consultation's Readout less what only a Consultation has. */
function withoutConsultation(readout: ConsultationReadout) {
  const {
    query: _query,
    divinedAt: _divinedAt,
    casting: _casting,
    ...rest
  } = readout
  return rest
}

const transformations: readonly {
  readonly shown: string
  readonly transformation: Transformation
}[] = [
  { shown: 'no Moving Line, X之X', transformation: [7, 7, 7, 7, 7, 7] },
  { shown: 'one Moving Line', transformation: [7, 8, 8, 6, 8, 8] },
  { shown: 'several Moving Lines', transformation: [6, 9, 7, 8, 7, 8] },
  { shown: 'all six Lines moving', transformation: [6, 6, 6, 6, 6, 6] },
  { shown: '乾 with all six Lines moving', transformation: [9, 9, 9, 9, 9, 9] },
]

describe('transformationReadoutFor: the Readout of a Transformation alone', () => {
  it.each(transformations)(
    '$shown: the same Readout a Consultation of it has, less its Query, Divined At and Casting tab',
    async ({ transformation }) => {
      const explored = await transformationReadoutFor(
        { scriptureCatalogue: recordingCatalogue().catalogue },
        transformation,
        preference,
      )
      const consulted = await consultationReadoutFor(
        { scriptureCatalogue: recordingCatalogue().catalogue },
        recordedOf(transformation),
        preference,
      )
      expect(explored).toStrictEqual(withoutConsultation(consulted))
      expect(explored).not.toHaveProperty('query')
      expect(explored).not.toHaveProperty('divinedAt')
      expect(explored).not.toHaveProperty('casting')
    },
  )

  it.each(transformations)(
    '$shown: asks the Catalogue the same things, in the same order, as a Consultation’s Readout does',
    async ({ transformation }) => {
      const explored = recordingCatalogue()
      await transformationReadoutFor(
        { scriptureCatalogue: explored.catalogue },
        transformation,
        preference,
      )
      const consulted = recordingCatalogue()
      await consultationReadoutFor(
        { scriptureCatalogue: consulted.catalogue },
        recordedOf(transformation),
        preference,
      )
      expect(explored.calls).toEqual(consulted.calls)
      expect(explored.calls).not.toContain('editions')
    },
  )

  it('gives every lookup the Reading Preference it is given', async () => {
    const stub = recordingCatalogue()
    await transformationReadoutFor(
      { scriptureCatalogue: stub.catalogue },
      [6, 9, 7, 8, 7, 8],
      preference,
    )
    expect(stub.preferences).not.toEqual([])
    for (const given of stub.preferences) expect(given).toBe(preference)
  })
})

describe('transformationReadoutFor: a Catalogue failure', () => {
  it.each([
    'passageTexts',
    'receivedSequenceNumber',
    'hexagramNames',
    'trigramNames',
  ] as const)(
    '%s rejecting: the Promise rejects with that failure unchanged, and nothing is asked after it',
    async (failing) => {
      const failure = new Error(`an invented ${failing} failure`)
      const stub = recordingCatalogue({ failing, failure })
      await expect(
        transformationReadoutFor(
          { scriptureCatalogue: stub.catalogue },
          [6, 9, 7, 8, 7, 8],
          preference,
        ),
      ).rejects.toBe(failure)
      expect(stub.calls.at(-1)).toBe(`${failing} failed`)
      expect(stub.calls.filter((call) => call.endsWith('failed'))).toHaveLength(
        1,
      )
    },
  )
})
