import {
  isUtcOffset,
  type UtcOffset,
} from '@hexagram/consultation-journal/divined-at'
import type { LineValue } from '@hexagram/oracle/line-value'
import { describe, expect, it } from 'vitest'

import {
  checkedRecord,
  hasEdits,
  openingDraft,
  type RecordDraft,
} from '#src/viewer/record-flow.js'

// The Record a Consultation form's fields and its check, pure (CLI manual,
// section 6.8; ADR-0026): the draft the form opens with, which changes
// count as edits, and the check at Enter, which names the first field
// that fails in Tab order or gives what use case 2 is given. Every Query
// is invented.

function offsetOf(text: string): UtcOffset {
  if (!isUtcOffset(text)) throw new Error(`${text} is no offset`)
  return text
}

type Lines = RecordDraft['lines']

const unset: Lines = [
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
]

/** Line Position 1 first. */
const lines = (
  ...values: readonly [
    LineValue,
    LineValue,
    LineValue,
    LineValue,
    LineValue,
    LineValue,
  ]
): Lines => values

const lineThreeSet: Lines = [
  undefined,
  undefined,
  8,
  undefined,
  undefined,
  undefined,
]
const lineSixUnset: Lines = [9, 7, 7, 7, 7, undefined]

const opening: RecordDraft = {
  query: '',
  date: '',
  time: '',
  offset: '+08:00',
  lines: unset,
  focus: 'query',
  line: 1,
}

/** A draft every field of which passes, a date alone. */
const passing: RecordDraft = {
  ...opening,
  query: 'Should the granary at Greyfen Hold be rebuilt before winter?',
  date: '2026-11-02',
  lines: lines(9, 7, 7, 7, 7, 7),
}

describe('openingDraft', () => {
  it('opens empty, every Line unset, holding the offset given, the Query focused', () => {
    expect(openingDraft(offsetOf('+08:00'))).toMatchObject({
      query: '',
      date: '',
      time: '',
      offset: '+08:00',
      lines: unset,
      focus: 'query',
    })
  })

  it('holds a negative or half-hour offset as given', () => {
    expect(openingDraft(offsetOf('-05:30')).offset).toBe('-05:30')
  })

  it('the Transformation field opens on Line 1, where Line Values are set from', () => {
    expect(openingDraft(offsetOf('+00:00')).line).toBe(1)
  })
})

describe('hasEdits', () => {
  it('the opening draft has none', () => {
    expect(hasEdits(opening, opening)).toBe(false)
  })

  it.each([
    {
      shown: 'another field focused',
      draft: { ...opening, focus: 'transformation' as const },
    },
    { shown: 'another Line chosen', draft: { ...opening, line: 4 as const } },
    {
      shown: 'a Query typed and taken away again',
      draft: { ...opening, query: '' },
    },
  ])('$shown is no edit', ({ draft }) => {
    expect(hasEdits(draft, opening)).toBe(false)
  })

  it.each([
    { shown: 'a Query', draft: { ...opening, query: 'W' } },
    { shown: 'a date', draft: { ...opening, date: '2' } },
    { shown: 'a time', draft: { ...opening, time: '1' } },
    { shown: 'the offset changed', draft: { ...opening, offset: '+05:30' } },
    { shown: 'the offset emptied', draft: { ...opening, offset: '' } },
    {
      shown: 'one Line set',
      draft: { ...opening, lines: lineThreeSet },
    },
  ])('$shown is an edit', ({ draft }) => {
    expect(hasEdits(draft, opening)).toBe(true)
  })
})

describe('checkedRecord: the first field that fails, in Tab order', () => {
  it.each([
    {
      shown: 'an empty Query',
      draft: { ...passing, query: '' },
      refusal: 'query',
    },
    {
      shown: 'a Query of spaces',
      draft: { ...passing, query: '   ' },
      refusal: 'query',
    },
    {
      shown: 'a blank Query before a bad date and unset Lines',
      draft: { ...passing, query: ' ', date: '2026-02-30', lines: unset },
      refusal: 'query',
    },
    { shown: 'no date', draft: { ...passing, date: '' }, refusal: 'date' },
    {
      shown: '30 February',
      draft: { ...passing, date: '2026-02-30' },
      refusal: 'date',
    },
    {
      shown: '29 February in a common year',
      draft: { ...passing, date: '2025-02-29' },
      refusal: 'date',
    },
    {
      shown: 'month 13',
      draft: { ...passing, date: '2026-13-01' },
      refusal: 'date',
    },
    {
      shown: 'day 00',
      draft: { ...passing, date: '2026-11-00' },
      refusal: 'date',
    },
    {
      shown: 'a short year',
      draft: { ...passing, date: '26-11-02' },
      refusal: 'date',
    },
    {
      shown: 'a date half typed',
      draft: { ...passing, date: '2026-11' },
      refusal: 'date',
    },
    {
      shown: 'a bad date before a bad time',
      draft: { ...passing, date: '2026-02-30', time: '25:00' },
      refusal: 'date',
    },
    { shown: 'hour 24', draft: { ...passing, time: '24:00' }, refusal: 'time' },
    {
      shown: 'minute 60',
      draft: { ...passing, time: '12:60' },
      refusal: 'time',
    },
    {
      shown: 'a time half typed',
      draft: { ...passing, time: '12:' },
      refusal: 'time',
    },
    {
      shown: 'a time with one hour digit',
      draft: { ...passing, time: '7:05' },
      refusal: 'time',
    },
    {
      shown: 'a time with an offset past +14:00',
      draft: { ...passing, time: '21:14', offset: '+15:00' },
      refusal: 'offset',
    },
    {
      shown: 'a time with no offset',
      draft: { ...passing, time: '21:14', offset: '' },
      refusal: 'offset',
    },
    {
      shown: 'a time with -00:00',
      draft: { ...passing, time: '21:14', offset: '-00:00' },
      refusal: 'offset',
    },
    {
      shown: 'a bad offset before unset Lines',
      draft: { ...passing, time: '21:14', offset: '+8', lines: unset },
      refusal: 'offset',
    },
    {
      shown: 'every Line unset',
      draft: { ...passing, lines: unset },
      refusal: 'lines',
    },
    {
      shown: 'one Line unset',
      draft: { ...passing, lines: lineSixUnset },
      refusal: 'lines',
    },
  ] as const)('$shown: refused at $refusal', ({ draft, refusal }) => {
    expect(checkedRecord(draft)).toStrictEqual({ outcome: 'refused', refusal })
  })
})

describe('checkedRecord: what use case 2 is given', () => {
  it('a date alone is a Day, the Query kept exactly, the Lines bottom-up', () => {
    const query = '  Should the granary\nat Greyfen Hold be rebuilt?  '
    expect(checkedRecord({ ...passing, query })).toStrictEqual({
      outcome: 'entered',
      entry: {
        query,
        divinedAt: { precision: 'day', year: 2026, month: 11, day: 2 },
        transformation: [9, 7, 7, 7, 7, 7],
      },
    })
  })

  it('a date alone ignores an offset that would not pass', () => {
    const checked = checkedRecord({ ...passing, offset: '+99:99' })
    expect(checked.outcome).toBe('entered')
  })

  it.each([
    { offset: '+08:00', utc: Date.UTC(2026, 10, 2, 13, 14) },
    { offset: '-05:30', utc: Date.UTC(2026, 10, 3, 2, 44) },
    { offset: '+14:00', utc: Date.UTC(2026, 10, 2, 7, 14) },
  ])(
    'a date and time in $offset is the Moment its wall clock reads, seconds 0',
    ({ offset, utc }) => {
      expect(
        checkedRecord({ ...passing, time: '21:14', offset }),
      ).toStrictEqual({
        outcome: 'entered',
        entry: {
          query: passing.query,
          divinedAt: { precision: 'moment', epochMilliseconds: utc, offset },
          transformation: [9, 7, 7, 7, 7, 7],
        },
      })
    },
  )

  it.each([
    { time: '00:00', utc: Date.UTC(2026, 10, 1, 16, 0) },
    { time: '23:59', utc: Date.UTC(2026, 10, 2, 15, 59) },
  ])('accepts the edge time $time', ({ time, utc }) => {
    const checked = checkedRecord({ ...passing, time, offset: '+08:00' })
    expect(
      checked.outcome === 'entered' && checked.entry.divinedAt,
    ).toStrictEqual({
      precision: 'moment',
      epochMilliseconds: utc,
      offset: '+08:00',
    })
  })

  it.each([
    {
      shown: 'a date in the future',
      date: '2999-01-01',
      day: { year: 2999, month: 1, day: 1 },
    },
    {
      shown: 'a leap day',
      date: '2024-02-29',
      day: { year: 2024, month: 2, day: 29 },
    },
    {
      shown: 'the year 0001',
      date: '0001-01-01',
      day: { year: 1, month: 1, day: 1 },
    },
  ])('accepts $shown', ({ date, day }) => {
    const checked = checkedRecord({ ...passing, date })
    expect(
      checked.outcome === 'entered' && checked.entry.divinedAt,
    ).toStrictEqual({
      precision: 'day',
      ...day,
    })
  })

  it('takes all four Line Values, each where it is set', () => {
    const checked = checkedRecord({
      ...passing,
      lines: lines(6, 7, 8, 9, 6, 9),
    })
    expect(
      checked.outcome === 'entered' && checked.entry.transformation,
    ).toStrictEqual([6, 7, 8, 9, 6, 9])
  })
})
