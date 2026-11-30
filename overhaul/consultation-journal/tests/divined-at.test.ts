import { describe, expect, it } from 'vitest'

import {
  isDay,
  isUtcOffset,
  momentAt,
  type Day,
  type UtcOffset,
} from '#src/divined-at.js'

describe('isUtcOffset', () => {
  it.each(['+00:00', '+08:00', '-05:00', '+05:30', '+05:45', '-09:30'])(
    'accepts %s',
    (offset) => {
      expect(isUtcOffset(offset)).toBe(true)
    },
  )

  it.each(['+14:00', '-12:00', '+13:59', '-11:59'])(
    'accepts the edge %s',
    (offset) => {
      expect(isUtcOffset(offset)).toBe(true)
    },
  )

  it.each(['+14:01', '+15:00', '-12:01', '-13:00', '+08:60', '+24:00'])(
    'rejects the out-of-range %s',
    (offset) => {
      expect(isUtcOffset(offset)).toBe(false)
    },
  )

  it.each([
    '',
    'Z',
    '-00:00',
    '08:00',
    '+8:00',
    '+08:0',
    '+0800',
    '+08',
    '+08:00:00',
    ' +08:00',
    '+08:00 ',
    '+０８:00',
    '−08:00',
    '2026-11-19T10:00:00+08:00',
  ])('rejects the malformed %j', (offset) => {
    expect(isUtcOffset(offset)).toBe(false)
  })
})

const day = (year: number, month: number, dayOfMonth: number) =>
  ({ precision: 'day', year, month, day: dayOfMonth }) as const

describe('isDay', () => {
  it.each([
    [2026, 11, 19],
    [2026, 1, 31],
    [2026, 4, 30],
    [2026, 12, 31],
    [2024, 2, 29],
    [2000, 2, 29],
    [2026, 2, 28],
  ])('accepts %i-%i-%i', (year, month, dayOfMonth) => {
    expect(isDay(day(year, month, dayOfMonth))).toBe(true)
  })

  it.each([
    [2026, 2, 29],
    [1900, 2, 29],
    [2100, 2, 29],
    [2024, 2, 30],
    [2026, 4, 31],
    [2026, 6, 31],
    [2026, 9, 31],
    [2026, 11, 31],
    [2026, 1, 32],
    [2026, 1, 0],
    [2026, 0, 1],
    [2026, 13, 1],
  ])('rejects the impossible %i-%i-%i', (year, month, dayOfMonth) => {
    expect(isDay(day(year, month, dayOfMonth))).toBe(false)
  })

  it.each([
    [0, 1, 1],
    [9999, 12, 31],
    [0, 2, 29],
  ])('accepts the edge year in %i-%i-%i', (year, month, dayOfMonth) => {
    expect(isDay(day(year, month, dayOfMonth))).toBe(true)
  })

  it.each([
    [-1, 1, 1],
    [-1, 12, 31],
    [10000, 1, 1],
  ])('rejects the out-of-range year in %i-%i-%i', (year, month, dayOfMonth) => {
    expect(isDay(day(year, month, dayOfMonth))).toBe(false)
  })

  it.each([
    [2026.5, 1, 1],
    [2026, 1.5, 1],
    [2026, 1, 1.5],
    [Number.NaN, 1, 1],
    [2026, Number.NaN, 1],
    [2026, 1, Number.NaN],
    [Number.POSITIVE_INFINITY, 1, 1],
  ])('rejects the non-integer %d-%d-%d', (year, month, dayOfMonth) => {
    expect(isDay(day(year, month, dayOfMonth))).toBe(false)
  })
})

function dayOf(year: number, month: number, dayOfMonth: number): Day {
  const value = { precision: 'day', year, month, day: dayOfMonth } as const
  if (!isDay(value)) throw new Error('no such day')
  return value
}

function offsetOf(text: string): UtcOffset {
  if (!isUtcOffset(text)) throw new Error(`${text} is no offset`)
  return text
}

const at = (hours: number, minutes: number, seconds = 0, milliseconds = 0) => ({
  hours,
  minutes,
  seconds,
  milliseconds,
})

/**
 * The UTC instant of a wall-clock reading in a year Date.UTC would read as
 * 1900 more, built with setUTCFullYear so 0 to 99 stay themselves.
 */
function utcInstant(
  year: number,
  month: number,
  dayOfMonth: number,
  time: ReturnType<typeof at>,
  offsetMinutes: number,
): number {
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, dayOfMonth)
  date.setUTCHours(time.hours, time.minutes, time.seconds, time.milliseconds)
  return date.getTime() - offsetMinutes * 60_000
}

describe('momentAt', () => {
  it.each([
    { offset: '+08:00', utc: Date.UTC(2026, 10, 2, 13, 14) },
    { offset: '+00:00', utc: Date.UTC(2026, 10, 2, 21, 14) },
    { offset: '-05:00', utc: Date.UTC(2026, 10, 3, 2, 14) },
    { offset: '+05:30', utc: Date.UTC(2026, 10, 2, 15, 44) },
    { offset: '+05:45', utc: Date.UTC(2026, 10, 2, 15, 29) },
    { offset: '-09:30', utc: Date.UTC(2026, 10, 3, 6, 44) },
    { offset: '+14:00', utc: Date.UTC(2026, 10, 2, 7, 14) },
    { offset: '-12:00', utc: Date.UTC(2026, 10, 3, 9, 14) },
  ])(
    '2026-11-02 21:14 at $offset is the instant its wall clock reads, kept in that offset',
    ({ offset, utc }) => {
      expect(
        momentAt(dayOf(2026, 11, 2), at(21, 14), offsetOf(offset)),
      ).toStrictEqual({
        precision: 'moment',
        epochMilliseconds: utc,
        offset,
      })
    },
  )

  it('keeps the seconds and milliseconds it is given', () => {
    expect(
      momentAt(dayOf(2026, 11, 5), at(7, 45, 59, 123), offsetOf('+01:00')),
    ).toStrictEqual({
      precision: 'moment',
      epochMilliseconds: Date.UTC(2026, 10, 5, 6, 45, 59, 123),
      offset: '+01:00',
    })
  })

  it('crosses into the UTC day before or after, as the offset puts it', () => {
    expect(
      momentAt(dayOf(2026, 11, 2), at(1, 0), offsetOf('+14:00'))
        ?.epochMilliseconds,
    ).toBe(Date.UTC(2026, 10, 1, 11, 0))
    expect(
      momentAt(dayOf(2026, 12, 31), at(23, 30), offsetOf('-05:00'))
        ?.epochMilliseconds,
    ).toBe(Date.UTC(2027, 0, 1, 4, 30))
  })

  it.each([
    { year: 0, month: 1, day: 1, offset: '+00:00', minutes: 0 },
    { year: 0, month: 2, day: 29, offset: '+08:00', minutes: 480 },
    { year: 1, month: 6, day: 15, offset: '-05:00', minutes: -300 },
    { year: 50, month: 3, day: 1, offset: '+05:30', minutes: 330 },
    { year: 99, month: 12, day: 31, offset: '-12:00', minutes: -720 },
  ])(
    'reads the year $year as that year, never 1900 more',
    ({ year, month, day, offset, minutes }) => {
      const time = at(12, 34, 56, 789)
      expect(
        momentAt(dayOf(year, month, day), time, offsetOf(offset)),
      ).toStrictEqual({
        precision: 'moment',
        epochMilliseconds: utcInstant(year, month, day, time, minutes),
        offset,
      })
    },
  )

  it('reaches the last moment of 9999', () => {
    const time = at(23, 59, 59, 999)
    expect(
      momentAt(dayOf(9999, 12, 31), time, offsetOf('+14:00'))
        ?.epochMilliseconds,
    ).toBe(utcInstant(9999, 12, 31, time, 840))
  })

  it.each([
    { time: at(0, 0), shown: '00:00:00.000' },
    { time: at(23, 59, 59, 999), shown: '23:59:59.999' },
  ])('accepts the edge time $shown', ({ time }) => {
    expect(momentAt(dayOf(2026, 11, 2), time, offsetOf('+00:00'))).toBeDefined()
  })

  it.each([
    { shown: 'hour 24', time: at(24, 0) },
    { shown: 'hour -1', time: at(-1, 0) },
    { shown: 'minute 60', time: at(12, 60) },
    { shown: 'minute -1', time: at(12, -1) },
    { shown: 'second 60', time: at(12, 0, 60) },
    { shown: 'millisecond 1000', time: at(12, 0, 0, 1000) },
    { shown: 'millisecond -1', time: at(12, 0, 0, -1) },
    { shown: 'a fractional hour', time: at(1.5, 0) },
    { shown: 'a fractional minute', time: at(12, 0.5) },
    { shown: 'a fractional millisecond', time: at(12, 0, 0, 0.5) },
    { shown: 'NaN', time: at(Number.NaN, 0) },
    { shown: 'Infinity', time: at(12, Number.POSITIVE_INFINITY) },
  ])('gives undefined for $shown', ({ time }) => {
    expect(momentAt(dayOf(2026, 11, 2), time, offsetOf('+00:00'))).toBe(
      undefined,
    )
  })
})
