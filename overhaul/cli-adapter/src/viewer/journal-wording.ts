import type { DivinedAt } from '@hexagram/consultation-journal/divined-at'
import type { DivisionMethod } from '@hexagram/consultation-journal/division-method'
import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import { divinedAtText } from '@hexagram/presentation/build-readout'

import { counted } from '#src/commands/maintenance-reports.js'
import { padToColumn } from '#src/readout/text-width.js'
import {
  automaticViewerTitle,
  physicalViewerTitle,
  virtualViewerTitle,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

/*
 * Every string `hexagram-history`'s full-screen screens draw besides the
 * Readout's own sections, whose bytes are the fixtures' (ADR-0013): the
 * browse list, its filter, its Unreadable rows, the delete confirmation,
 * the opened Readout's title and footer, and the Record a Consultation
 * form (CLI manual, sections 5, 6.7 and 6.8). Each says whether it is
 * today's, edited to the glossary's terms, or new; today's history browser
 * has no Record form, so all of the form's wording is new.
 *
 * Reused, not repeated: the Query box's placeholder and `blankQueryLine`,
 * the keep's `keepingLine`, `consultationKeptLine` and `keepFailedLine`,
 * the Readout's
 * `keyHints.readout` layout, the scroll status, and the reasons an
 * Unreadable file failed to load, `unreadableReasonText`, which the
 * maintenance reports already share with the footer below. What the run
 * writes to stderr once the screen is restored is `journalFailureLine`,
 * `portFailureLine`, `stdinUnreadableLine` and `stdoutUnwritableLine`.
 *
 * Text from outside the CLI, a Query or an Unreadable file's name, is
 * passed through `shownOnTerminal` before any of these take it. Nothing
 * here relies on colour alone (ADR-0010): an Unreadable row is marked by
 * text, a refusal starts with `✗`.
 */

// --- The browse list ------------------------------------------------------

/**
 * The list's title, naming the Journal and counting both kinds of record,
 * each count of one in the singular: `Journal · 40 consultations · 2
 * unreadable`, `Journal · 1 consultation · 0 unreadable`. Both counts are
 * the whole Journal's, whatever the filter. Today's is `Past Consultations
 * · consultations/ · 40 consultations · 2 unreadable`, its unreadable count
 * shown only when not 0.
 */
export function journalTitle(counts: {
  readonly consultations: number
  readonly unreadable: number
}): string {
  return `Journal · ${counted(counts.consultations, 'consultation')} · ${String(counts.unreadable)} unreadable`
}

/**
 * A Consultation's row, two lines (CLI manual, section 5). The first is
 * its Divined At in brackets, `divinedAtText`'s words, then its Query on
 * one line, cut at its end with `…` where the row is too narrow; a
 * date-only Divined At is padded so every Query starts in one column:
 *
 * ```
 * [2026-11-02 21:14] Should the granary at Greyfen Hold be rebuilt before winter?
 * [2026-10-28]       Will Steward Aelric's embassy to Westmill succeed?
 * ```
 *
 * As today, but today's first line has no date-only form.
 */
export function rowHeadline(divinedAt: DivinedAt, query: string): string {
  return `${padToColumn(`[${divinedAtText(divinedAt)}]`, queryColumn)}${query}`
}

/**
 * The column every row's Query starts in: one past a Moment's bracketed
 * date and time.
 */
const queryColumn = '[YYYY-MM-DD HH:MM] '.length

/**
 * A Hexagram as a row names it, once (CLI manual, section 5): its Received
 * Sequence Number and its first name, never a Translation's.
 */
export interface RowHexagram {
  readonly receivedSequenceNumber: number
  /**
   * The first name the Reading Preference shows: the Chinese name, in the
   * preference's script, as the Transformation tab's side-by-side cells
   * show it.
   */
  readonly name: string
}

/**
 * A Consultation's row's second line, under the Query: four spaces, the
 * Standing Hexagram, then two spaces, `──▶` and the Emerging Hexagram when
 * a Line moves: `    #1 乾  ──▶ #44 姤`, or `    #2 坤`. Today's names each
 * Hexagram by its Wilhelm–Baynes English name too; the one name now
 * follows the Reading Preference's script.
 */
export function rowHexagrams(
  standing: RowHexagram,
  emerging: RowHexagram | undefined,
): string {
  const named = (hexagram: RowHexagram): string =>
    `#${String(hexagram.receivedSequenceNumber)} ${hexagram.name}`
  return emerging === undefined
    ? `    ${named(standing)}`
    : `    ${named(standing)}  ──▶ ${named(emerging)}`
}

/**
 * An Unreadable file's row, two lines, listed after the Consultations. The
 * first marks it by text and names the file, `[unreadable] 2026-10-01--
 * 01M6E6AHA84T7V2M5N6P0R1S2K.md`; the second, indented as a
 * Consultation's, is `unreadableReasonText`'s reason, `    its Casting
 * does not replay to its Transformation`. Today's reads `[unreadable —
 * <reason>]` over the path.
 */
export function unreadableRow(
  location: string,
  reason: string,
): readonly [string, string] {
  return [`[unreadable] ${location}`, `    ${reason}`]
}

/**
 * In the list's place while the Journal holds no Consultation and no
 * Unreadable file. Today's reads `No consultations yet.` and `Run
 * hexagram-random or hexagram-interactive first.`
 */
export const emptyJournalLines: readonly string[] = [
  'The Journal holds no Consultation yet.',
  'Press r to record one, or cast one with hexagram-random, hexagram-interactive or hexagram-manual.',
]

/**
 * In the Consultations' place while the filter matches none; any
 * Unreadable rows are still listed below it. New: today's list is blank.
 */
export const noMatchLine = 'No Consultation has a Query containing the filter.'

/**
 * The filter's row, set off by a blank row above and below while the
 * filter is open: `Filter ` dim, the text and the cursor `_` bold, then
 * at the row's end the number of Consultations it keeps, `filterMatches`,
 * dim. As today. It never calls the filter a Query: the filter is
 * transient search text (CONTEXT.md, Query).
 */
export const filterLabel = 'Filter '

/** The filter's cursor after its text, drawn as text so it needs no colour. */
export const filterCursor = '_'

/** The filter row's count: `3 matches`, `1 match`. As today. */
export function filterMatches(matches: number): string {
  return counted(matches, 'match', 'matches')
}

// --- The footer -----------------------------------------------------------

/**
 * The footer's key hints, one line each, in the Readout's `·` layout, by
 * what the screen is doing.
 */
export const journalKeyHints = {
  /**
   * The list, with no filter typed. Today's reads `↑/↓ nav · PgUp/PgDn
   * page · g/G first/last · Enter load · / filter · ^D delete · ESC quit`.
   */
  list: '↑↓ move · PgUp/PgDn page · g/G ends · Enter open · / filter · r record · Ctrl+D delete · Esc quit',
  /**
   * While the filter is open with text typed, which typed keys go to and
   * `Escape` clears. As today.
   */
  filterTyped: 'Esc clear filter · Enter load · ^D delete',
  /** While the filter is open and empty, which `Escape` closes. As today. */
  filterEmpty: 'Esc close filter · Enter load · ^D delete',
  /** The Journal empty. Today's reads `ESC quit`. */
  empty: 'r record · Esc quit',
  /**
   * An opened Readout. Today's reads `Tab switch · ↑↓ scroll · </> pan ·
   * g/G ends · Esc back to history`.
   */
  readout: 'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc back',
} as const

/**
 * The footer's bottom line on the list: the file the focused Consultation
 * is kept in, as today, until a key brings one of these instead, which
 * stays until the next key.
 *
 * - `cannotOpen`: `Enter` on an Unreadable row, `Cannot open — its Casting
 *   does not replay to its Transformation`, the reason
 *   `unreadableReasonText`'s. As today.
 * - `cannotDelete`: `Ctrl+D` on an Unreadable row, naming its whole file
 *   name: `Cannot delete — 2026-10-01--01M6E6AHA84T7V2M5N6P0R1S2K.md is an
 *   Unreadable file; deal with it by hand.` The name is never shortened
 *   here; only a footer too narrow for the line cuts it, at its start with
 *   `…`, as it cuts every bottom line. Today deletes it.
 * - `deleted`: after a deletion: `Consultation deleted; its Deletion Record
 *   is kept.` Today's reads `✓ Deleted <path>`.
 * - `deleteFailed`: `The Journal cannot be written. Press Ctrl+D to try
 *   again.` New.
 * - `gone`: `Enter` on a Consultation no longer in the Journal, its file
 *   removed since the list was read: `That Consultation is no longer in the
 *   Journal.` New.
 */
export const journalNotes = {
  cannotOpen: (reason: string): string => `Cannot open — ${reason}`,
  cannotDelete: (location: string): string =>
    `Cannot delete — ${location} is an Unreadable file; deal with it by hand.`,
  deleted: 'Consultation deleted; its Deletion Record is kept.',
  deleteFailed: 'The Journal cannot be written. Press Ctrl+D to try again.',
  gone: 'That Consultation is no longer in the Journal.',
} as const

/**
 * Asked before deleting the focused Consultation (CLI manual, section
 * 6.7): its title, then the row's first line, `rowHeadline`'s, and the
 * permanence. Today's reads `Delete consultation`, the row, the path,
 * `This permanently deletes the file — it cannot be undone.` and `Press Y
 * to delete · N to cancel`.
 */
export function deleteConsultation(headline: string): ConfirmationWording {
  return {
    title: deleteConsultationWording.title,
    body: [headline, deleteConsultationWording.permanence],
    prompt: deleteConsultationWording.prompt,
  }
}

/** `deleteConsultation`'s fixed lines, around the row's headline. */
export const deleteConsultationWording = {
  title: 'Delete this Consultation?',
  permanence:
    'Deleting is permanent: only a Deletion Record of it is kept, so a merge never brings it back.',
  prompt: 'Press Y to delete · N to keep it',
} as const

// --- An opened Readout ----------------------------------------------------

/**
 * The title line above an opened Consultation's Query, as the casting
 * Viewers' titles name their Division Method: `Consultation · Physical
 * Division`, `… · Virtual Division`, `… · Automatic Division`, or
 * `Consultation · Recorded` for a Recorded Consultation. Today's is
 * `Consultation · loaded <its timestamp>`. Its footer's bottom line is
 * `consultationKeptLine`'s, `Consultation kept in <file>.`, the file it is
 * kept in, as after a keep.
 */
export function openedTitle(
  divisionMethod: DivisionMethod | undefined,
): string {
  switch (divisionMethod) {
    case 'physical':
      return physicalViewerTitle
    case 'virtual':
      return virtualViewerTitle
    case 'automatic':
      return automaticViewerTitle
    case undefined:
      return recordedConsultationTitle
  }
}

/** `openedTitle`'s for a Recorded Consultation, which has no Division Method. */
export const recordedConsultationTitle = 'Consultation · Recorded'

// --- Record a Consultation ------------------------------------------------

/** The Record form's title line. New. */
export const recordTitle = 'Record a Consultation'

/**
 * The form's field labels, in `Tab` order (CLI manual, section 6.8). The
 * Query field is the casting Viewers' Query box, its placeholder
 * `queryPlaceholder` and its paste rule shared.
 */
export const recordLabels = {
  query: 'Query',
  divinedAt: 'Divined At',
  transformation: 'Transformation',
} as const

/**
 * Divined At's three parts, each a placeholder while empty: the date,
 * required; the time, which left empty records the date alone; and the
 * UTC offset, which opens holding the system's current offset, editable,
 * and applies only with a time.
 */
export const divinedAtPlaceholders = {
  date: 'YYYY-MM-DD',
  time: 'HH:MM',
  offset: '±HH:MM',
} as const

/** The dim hint under Divined At. */
export const divinedAtHint =
  'A date, or a date and time with its UTC offset. Leave the time empty for the date alone.'

/**
 * A Line of the Transformation field, Line 6 at the top to Line 1 at the
 * bottom, as the Readout draws a Figure: `Line 6  8 Young Yin`, or `Line 6
 * ·` while unset. Every Line opens unset, so no Line Value is ever kept
 * that the user did not set. The Line Values' names are the glossary's.
 */
export function recordLine(
  line: LinePosition,
  value: LineValue | undefined,
): string {
  return value === undefined
    ? `Line ${String(line)}  ·`
    : `Line ${String(line)}  ${String(value)} ${lineValueNames[value]}`
}

/** The Line Values' names, as `recordLine` shows them. */
export const lineValueNames: Readonly<Record<LineValue, string>> = {
  6: 'Old Yin',
  7: 'Young Yang',
  8: 'Young Yin',
  9: 'Old Yang',
}

/**
 * The marker before the Record form's focused field and chosen Line and
 * the browse list's focused row, text so it never relies on colour
 * (ADR-0010); every other row is indented as far.
 */
export const focusMarker = '> '
export const unfocusedMarker = '  '

/** The dim hint under the Transformation field. */
export const transformationHint =
  'Type 6, 7, 8 or 9, step with ←/→ or flip with Space. ↑↓ choose the Line.'

/**
 * In the form's bottom line after `Enter`, until the next edit, the first
 * field that fails in `Tab` order, each starting `✗`: the Query's is plain
 * casting's `blankQueryLine` after the mark.
 */
export const recordRefusals = {
  date: '✗ Divined At needs a date that exists, written YYYY-MM-DD.',
  time: '✗ The time must be HH:MM, from 00:00 to 23:59, or empty.',
  offset: '✗ The UTC offset must be ±HH:MM, from -12:00 to +14:00.',
  /** While any Line is unset; the form opens with all six unset. */
  lines: '✗ Set all six Line Values.',
} as const

/*
 * A Recorded Consultation's Readout shows its keep as the casting Viewers
 * show theirs, in their words, reused: the footer's bottom line is
 * `keepingLine` while the Readout is built and kept, `consultationKeptLine`
 * once kept, and `keepFailedLine`, `The Journal cannot be written. Press r
 * to retry.`, once the keep failed, until `r` keeps it again. Its key
 * hints are none while the keep runs, `keyHints.keepFailed` once it
 * failed, and `journalKeyHints.readout` once kept.
 */

/** The form's key hints, in the casting Viewers' layout. New. */
export const recordKeyHints =
  'Enter: record   Tab/Shift+Tab: field   Esc: back   Ctrl+C: quit'

/**
 * Asked before leaving the form, by `Escape` or `Ctrl+C`, once anything is
 * typed or set, so a stray key never loses it. New.
 */
export const discardRecord: ConfirmationWording = {
  title: 'Leave without recording?',
  body: [
    'What is typed has not been kept.',
    'Confirming leaves the form and keeps nothing.',
  ],
  prompt: 'Press Y to discard · N to go on',
}

/**
 * Asked before leaving a Recorded Consultation's Readout whose keep has
 * failed, by `Escape` or `Ctrl+C`, so it is never lost by a stray key. As
 * the casting Viewers' `discardConsultation`, but `Escape` here returns to
 * the list rather than quitting, so the body says neither. New.
 */
export const discardRecorded: ConfirmationWording = {
  title: 'Discard this Consultation?',
  body: [
    'It could not be kept in the Journal.',
    'Confirming leaves it without keeping it.',
  ],
  prompt: 'Press Y to discard · N to go back',
}

/*
 * The Record form Home opens (CLI manual, sections 6.2 and 6.8): `Escape`
 * returns to Home where the Journal's form goes back to the list, so its
 * key lines name Home, and a confirmation `Escape` opens changes only the
 * line saying where `Y` goes. One that `Ctrl+C` or a `SIGINT` opens keeps
 * the wording above, as those quit Home too.
 */

/** `recordKeyHints` on the form Home opens. */
export const recordKeyHintsToHome =
  'Enter: record   Tab/Shift+Tab: field   Esc: Home   Ctrl+C: quit'

/** `discardRecord`, opened by `Escape` on the form Home opens. */
export const discardRecordToHome: ConfirmationWording = {
  ...discardRecord,
  body: [
    ...discardRecord.body.slice(0, -1),
    'Confirming returns to Home and keeps nothing.',
  ],
}

/** `discardRecorded`, opened by `Escape` on the form Home opens. */
export const discardRecordedToHome: ConfirmationWording = {
  ...discardRecorded,
  body: [
    ...discardRecorded.body.slice(0, -1),
    'Confirming returns to Home without keeping it.',
  ],
}
