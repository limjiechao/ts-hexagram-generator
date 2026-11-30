declare const utcOffset: unique symbol
declare const day: unique symbol

/**
 * A UTC offset in ISO 8601's form, exactly `+HH:MM` or `-HH:MM`, so it
 * copies straight into the record (ADR-0046). Only `isUtcOffset` admits one.
 */
export type UtcOffset = string & { readonly [utcOffset]: true }

/** An instant with the UTC offset it was read in: Divined At's precise form, and what the Clock returns. */
export interface Moment {
  readonly precision: 'moment'
  readonly epochMilliseconds: number
  readonly offset: UtcOffset
}

/**
 * A calendar day: Divined At's form for a Recorded Consultation entered to the
 * day only (ADR-0046). Only `isDay` admits one.
 */
export interface Day {
  readonly [day]: true
  readonly precision: 'day'
  readonly year: number
  /** 1 to 12. */
  readonly month: number
  /** 1 to the length of the month. */
  readonly day: number
}

/**
 * When the divination took place, never when it was saved: a Moment, or a
 * Day only for a Recorded Consultation (ADR-0046). Its ISO 8601 text exists
 * only in the stored record.
 */
export type DivinedAt = Moment | Day

const offsetPattern = /^(?<sign>[+-])(?<hours>\d{2}):(?<minutes>\d{2})$/

/**
 * Admits -12:00 to +14:00, the span of the offsets real time zones use, with
 * minutes 00 to 59. `-00:00` is refused: RFC 3339 reserves it for an unknown
 * local offset.
 */
export function isUtcOffset(value: string): value is UtcOffset {
  const minutesEast = offsetMinutes(value)
  if (minutesEast === undefined) return false
  // `-00:00` reads as -0, which is not below 0, so the sign test refuses it.
  return minutesEast < 0
    ? minutesEast >= -12 * 60
    : minutesEast <= 14 * 60 && !value.startsWith('-')
}

/** The offset east of UTC in minutes, or undefined when the text is not `±HH:MM` with minutes 00 to 59. */
function offsetMinutes(value: string): number | undefined {
  const groups = offsetPattern.exec(value)?.groups
  if (groups === undefined) return undefined
  const { sign, hours, minutes } = groups
  if (Number(minutes) > 59) return undefined
  const magnitude = Number(hours) * 60 + Number(minutes)
  return sign === '-' ? -magnitude : magnitude
}

/**
 * Admits a date that exists in the Gregorian calendar, leap years included,
 * in the years 0000 to 9999, so every Day writes as ISO 8601's `YYYY-MM-DD`
 * (ADR-0046).
 */
export function isDay(value: {
  readonly precision: 'day'
  readonly year: number
  readonly month: number
  readonly day: number
}): value is Day {
  const { year, month, day: dayOfMonth } = value
  if (!Number.isInteger(year) || !Number.isInteger(month)) return false
  if (year < 0 || year > 9999) return false
  if (month < 1 || month > 12) return false
  return (
    Number.isInteger(dayOfMonth) &&
    dayOfMonth >= 1 &&
    dayOfMonth <= daysInMonth(year, month)
  )
}

/**
 * The Moment a wall clock reads on `date` at `time`, in `offset`: hours 0
 * to 23, minutes and seconds 0 to 59 and milliseconds 0 to 999, whole
 * numbers; undefined for any other time. It is the one place a date and
 * time in an offset becomes an instant: the record codec reads a stored
 * Moment through it, and the CLI's Record a Consultation form builds the
 * Divined At the user enters with it, seconds and milliseconds 0
 * (ADR-0046). A year 0 to 99 is that year, never 1900 more.
 */
export function momentAt(
  date: Day,
  time: {
    readonly hours: number
    readonly minutes: number
    readonly seconds: number
    readonly milliseconds: number
  },
  offset: UtcOffset,
): Moment | undefined {
  const { hours, minutes, seconds, milliseconds } = time
  if (
    !inRange(hours, 23) ||
    !inRange(minutes, 59) ||
    !inRange(seconds, 59) ||
    !inRange(milliseconds, 999)
  )
    return undefined
  // Date.UTC reads the years 0 to 99 as 1900 to 1999, so the date is set on
  // its own.
  const wallClock = new Date(0)
  wallClock.setUTCFullYear(date.year, date.month - 1, date.day)
  wallClock.setUTCHours(hours, minutes, seconds, milliseconds)
  return {
    precision: 'moment',
    epochMilliseconds:
      wallClock.getTime() - (offsetMinutes(offset) ?? 0) * 60_000,
    offset,
  }
}

/** A whole number from 0 to `most`. */
const inRange = (value: number, most: number): boolean =>
  Number.isInteger(value) && value >= 0 && value <= most

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

/**
 * The calendar date Divined At falls on in its own offset. A Day is returned
 * as it is; a Moment gives the date its wall clock read in its offset, not
 * its UTC date, the date its record text begins with (ADR-0046). The
 * Journal's order and the record's date both read it. For a Moment this holds
 * only when `epochMilliseconds` is an integer and the date lies in the years
 * 0000 to 9999; for any other Moment the result is unspecified.
 */
export function localDate(divinedAt: DivinedAt): Day {
  if (divinedAt.precision === 'day') return divinedAt
  // Shifted by its offset, the instant's UTC fields read as the Moment's own
  // wall clock.
  const wallClock = new Date(
    divinedAt.epochMilliseconds +
      (offsetMinutes(divinedAt.offset) ?? 0) * 60_000,
  )
  const date = {
    precision: 'day',
    year: wallClock.getUTCFullYear(),
    month: wallClock.getUTCMonth() + 1,
    day: wallClock.getUTCDate(),
  } as const
  if (isDay(date)) return date
  // Outside the stated limit the result is unspecified; any Day keeps the
  // function total.
  const anyDay = { precision: 'day', year: 1970, month: 1, day: 1 } as const
  if (isDay(anyDay)) return anyDay
  throw new Error('1970-01-01 is a Day')
}
