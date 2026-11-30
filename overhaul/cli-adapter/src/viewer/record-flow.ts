import {
  isDay,
  isUtcOffset,
  momentAt,
  type Day,
  type DivinedAt,
  type UtcOffset,
} from '@hexagram/consultation-journal/divined-at'
import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'

/*
 * The Record a Consultation form's fields and its check, pure (CLI manual,
 * section 6.8; ADR-0026): a Query, a Divined At entered as a date and, if
 * the user gives one, a time in a UTC offset, and six Line Values. No
 * Casting is asked for or invented. The check runs at `Enter` only and
 * names the first field that fails in `Tab` order; any edit clears it.
 * The Divined At is never the Clock's: the Clock is read only for the
 * offset the form opens with and, in use case 2, for the Consultation Id.
 */

/** The form's fields, in `Tab` order. */
export type FormField = 'query' | 'date' | 'time' | 'offset' | 'transformation'

/**
 * The form as typed. The Query takes what the casting Viewers' Query box
 * takes, on one line; the date and time ASCII digits with their `-` and
 * `:` typed by the user, at most `YYYY-MM-DD` and `HH:MM`; the offset a
 * sign and `HH:MM`; each Line one of the four Line Values or unset.
 */
export interface RecordDraft {
  readonly query: string
  readonly date: string
  readonly time: string
  readonly offset: string
  /** Line Position 1 first, as a Transformation is. */
  readonly lines: readonly [
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
  ]
  readonly focus: FormField
  /** The Line the Transformation field's keys set, while it has focus. */
  readonly line: LinePosition
}

/** What use case 2 is given once every field passes. */
export interface RecordEntry {
  readonly query: Query
  readonly divinedAt: DivinedAt
  readonly transformation: Transformation
}

/** The first field that fails, as `recordRefusals` and `blankQueryLine` word it. */
export type RecordRefusal = 'query' | 'date' | 'time' | 'offset' | 'lines'

/**
 * The form as it opens: every field empty, every Line unset, the offset
 * holding `offset`, the system's current one as the Clock gives it, and
 * the Query focused.
 */
export function openingDraft(offset: UtcOffset): RecordDraft {
  return {
    query: '',
    date: '',
    time: '',
    offset,
    lines: [undefined, undefined, undefined, undefined, undefined, undefined],
    focus: 'query',
    line: 1,
  }
}

/**
 * Whether anything differs from the opening draft, the offset included:
 * leaving the form then asks `discardRecord` first. Which field has
 * focus, and which Line, are no edit.
 */
export function hasEdits(draft: RecordDraft, opening: RecordDraft): boolean {
  return (
    draft.query !== opening.query ||
    draft.date !== opening.date ||
    draft.time !== opening.time ||
    draft.offset !== opening.offset ||
    draft.lines.some((value, at) => value !== opening.lines[at])
  )
}

/**
 * The form checked at `Enter`, in `Tab` order: a Query that is not blank
 * (`isQuery`); a date that exists, `isDay`'s, written `YYYY-MM-DD`; a time
 * empty, or `HH:MM` from 00:00 to 23:59; when a time is given, an offset
 * `isUtcOffset` admits; all six Lines set. A date with no time is a Day;
 * with a time, the Moment `momentAt` gives in that offset.
 */
export function checkedRecord(
  draft: RecordDraft,
):
  | { readonly outcome: 'entered'; readonly entry: RecordEntry }
  | { readonly outcome: 'refused'; readonly refusal: RecordRefusal } {
  const { query } = draft
  if (!isQuery(query)) return refused('query')
  const date = dayOf(draft.date)
  if (date === undefined) return refused('date')
  const time = timeOf(draft.time)
  if (time === 'malformed') return refused('time')
  let divinedAt: DivinedAt = date
  if (time !== undefined) {
    const { offset } = draft
    if (!isUtcOffset(offset)) return refused('offset')
    const moment = momentAt(
      date,
      { ...time, seconds: 0, milliseconds: 0 },
      offset,
    )
    if (moment === undefined) return refused('time')
    divinedAt = moment
  }
  const [first, second, third, fourth, fifth, sixth] = draft.lines
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined ||
    fifth === undefined ||
    sixth === undefined
  )
    return refused('lines')
  return {
    outcome: 'entered',
    entry: {
      query,
      divinedAt,
      transformation: [first, second, third, fourth, fifth, sixth],
    },
  }
}

/** The check's outcome naming the first field that fails. */
const refused = (refusal: RecordRefusal) =>
  ({ outcome: 'refused', refusal }) as const

/** A date written `YYYY-MM-DD` that exists, as a Day. */
function dayOf(text: string): Day | undefined {
  const groups = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})$/u.exec(
    text,
  )?.groups
  if (groups === undefined) return undefined
  const day = {
    precision: 'day',
    year: Number(groups.year),
    month: Number(groups.month),
    day: Number(groups.day),
  } as const
  return isDay(day) ? day : undefined
}

/**
 * A time written `HH:MM`, from 00:00 to 23:59; undefined when left empty,
 * the date then recorded alone.
 */
function timeOf(
  text: string,
):
  | { readonly hours: number; readonly minutes: number }
  | undefined
  | 'malformed' {
  if (text === '') return undefined
  const groups = /^(?<hours>\d{2}):(?<minutes>\d{2})$/u.exec(text)?.groups
  if (groups === undefined) return 'malformed'
  const hours = Number(groups.hours)
  const minutes = Number(groups.minutes)
  return hours > 23 || minutes > 59 ? 'malformed' : { hours, minutes }
}
