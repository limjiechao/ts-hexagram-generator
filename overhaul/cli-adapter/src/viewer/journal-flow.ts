import { narrowedBy } from '@hexagram/application/browse-consultations'
import type { Consultation } from '@hexagram/consultation-journal/consultation'
import type { ConsultationId } from '@hexagram/consultation-journal/consultation-id'
import type { UtcOffset } from '@hexagram/consultation-journal/divined-at'
import type { UnreadableFile } from '@hexagram/consultation-journal/unreadable-file'

import type { InkSections } from '#src/readout/ink-sections.js'
import type { QuitBy } from '#src/viewer/automatic-flow.js'
import type { RowHexagram } from '#src/viewer/journal-wording.js'
import {
  checkedRecord,
  hasEdits,
  openingDraft,
  type RecordDraft,
  type RecordEntry,
  type RecordRefusal,
} from '#src/viewer/record-flow.js'

/*
 * `hexagram-history`'s screens as a pure state machine (ADR-0009): the
 * browse list with its filter, an opened Readout, deleting with a
 * confirmation, and the Record a Consultation form (CLI manual, sections
 * 6.1, 6.7 and 6.8). It calls no port and reads no clock or terminal
 * size; the screen feeds it events and runs the steps it asks for. None of
 * it is a Viewer: no casting runs here (CONTEXT.md, Viewer).
 *
 * In order:
 *
 * 1. `list`: the Journal's rows, the Consultations newest first, then the
 *    Unreadable files, one focused; `↑`/`↓` move, wrapping at the ends,
 *    `PgUp`/`PgDn` move a page, at least one row, and `g`/`G` jump to the
 *    ends, these four stopping at the ends. `/` opens the filter: typed
 *    keys then narrow the Consultations, by use case 4's own rule
 *    (`narrowedBy`), a pasted chunk typed by the Query box's paste rule,
 *    and one `Escape` clears and closes it. A footer note stays until the
 *    next key.
 * 2. `Enter` on a Consultation: `opening`, while use case 5 loads it again
 *    by its Id and its Readout is built; then `readout`, the tabs unlocked.
 *    `Escape` there returns to `list`, the same row focused, the filter as
 *    it was. `Enter` on an Unreadable row opens nothing: the `cannotOpen`
 *    note.
 * 3. `Ctrl+D` on a Consultation asks `deleteConsultation`; `Y` runs use
 *    case 6, `deleting`, then the Journal is listed again and the row now
 *    at the deleted one's place is focused, or the last row. `Ctrl+D` on
 *    an Unreadable row deletes nothing: the `cannotDelete` note.
 * 4. `r` on the list opens `recording`, the form; `Escape` or `Ctrl+C`
 *    on a form with anything in it asks `discardRecord` first. `Enter`
 *    checks it and, when every field passes, builds the Readout first,
 *    `building`, through use case 3 and the Catalogue, from the form's
 *    fields; then, the Readout shown on its unlocked tabs, `keeping` keeps
 *    it through use case 2, which gives it its Consultation Id. As in the
 *    casting Viewers, the Readout comes first and the keep after it
 *    (CLI manual, section 6.1):
 *    - kept: `recorded`, the footer naming its file with
 *      `consultationKeptLine`; `Escape` returns to the list listed again,
 *      the filter cleared and the new Consultation focused;
 *    - not kept: `recorded` with the keep failed, the Readout still shown
 *      with `keepFailedLine`; `r` keeps it again through use case 2, so
 *      each try gives it a new Consultation Id; `Escape` or `Ctrl+C` asks
 *      `discardRecorded` first;
 *    - the Catalogue fails while the Readout is built: it is kept all the
 *      same, then the screens end with the Catalogue's failure.
 * 5. `Ctrl+C` quits, asking first only where quitting would lose
 *    something: a form with anything in it, or a Readout whose keep
 *    failed. It does nothing while a confirmation is open, which holds
 *    every key, and is held, ignored, while opening, building, deleting or
 *    keeping runs, so a write is never cut short and a Readout being built
 *    never lost; a `SIGINT` from outside is treated alike. `Escape` on the
 *    list quits.
 *
 * Every step that only reads, and every Clock or Random Source read, ends
 * the screens on its failure; a failed write stays on screen to be tried
 * again (CLI manual, section 6.1).
 */

/**
 * A Consultation's row: the Consultation, what its second line names, and
 * the file it is kept in, which the footer names while the row is focused.
 */
export interface ConsultationRow {
  readonly consultation: Consultation
  readonly standing: RowHexagram
  /** Absent for X之X, which has no Moving Line. */
  readonly emerging: RowHexagram | undefined
  /** The absolute path of the file the Store keeps it in, `keptFile`'s. */
  readonly file: string
}

/**
 * The Journal as the list shows it: every Consultation's row, newest
 * first by Divined At (use case 4's order), and every Unreadable file.
 */
export interface JournalListing {
  readonly rows: readonly ConsultationRow[]
  readonly unreadable: readonly UnreadableFile[]
}

/** What the list keeps across an opened Readout or the form. */
export interface ListPlace {
  readonly listing: JournalListing
  /** The filter's text, `undefined` while the filter is closed. */
  readonly filter: string | undefined
  /** The focused row: a Consultation's Id, or an Unreadable file's location. */
  readonly focus:
    | { readonly row: 'consultation'; readonly id: ConsultationId }
    | { readonly row: 'unreadable'; readonly location: string }
    | undefined
}

/** A footer note on the list, until the next key (`journalNotes`). */
export type ListNote =
  | { readonly note: 'cannotOpen'; readonly file: UnreadableFile }
  | { readonly note: 'cannotDelete'; readonly location: string }
  | { readonly note: 'deleted' }
  | { readonly note: 'deleteFailed' }
  | { readonly note: 'gone' }

export type JournalStage =
  | {
      readonly stage: 'list'
      readonly place: ListPlace
      readonly note: ListNote | undefined
    }
  | {
      readonly stage: 'opening'
      readonly place: ListPlace
      readonly id: ConsultationId
    }
  | {
      readonly stage: 'readout'
      readonly place: ListPlace
      readonly consultation: Consultation
      readonly sections: InkSections
      readonly file: string
    }
  | {
      readonly stage: 'deleting'
      readonly place: ListPlace
      readonly id: ConsultationId
    }
  | {
      readonly stage: 'listing'
      readonly place: ListPlace
      /** The row to focus once listed, by its Id. */
      readonly focusing: ConsultationId | undefined
      readonly note: ListNote | undefined
    }
  | {
      readonly stage: 'recording'
      readonly place: ListPlace
      readonly draft: RecordDraft
      /** The draft as the form opened, which `hasEdits` measures from. */
      readonly opening: RecordDraft
      readonly refusal: RecordRefusal | undefined
    }
  | {
      readonly stage: 'building'
      readonly place: ListPlace
      readonly entry: RecordEntry
    }
  | {
      readonly stage: 'keeping'
      readonly place: ListPlace
      readonly entry: RecordEntry
      /**
       * The Readout shown while the keep runs; absent when the Catalogue
       * failed, the keep then running before the screens end.
       */
      readonly sections: InkSections | undefined
    }
  | {
      readonly stage: 'recorded'
      readonly place: ListPlace
      readonly entry: RecordEntry
      readonly sections: InkSections
      readonly keep:
        | {
            readonly outcome: 'kept'
            readonly consultation: Consultation
            readonly file: string
          }
        | { readonly outcome: 'failed' }
    }

/**
 * Which confirmation is open over the stage, if any: `deleteConsultation`;
 * or, on the form, `discardRecord`, and on a Readout whose keep failed,
 * `discardRecorded`, each asked by `Escape`, which confirmed returns to
 * the list, or by `Ctrl+C`, which confirmed quits.
 */
export type JournalConfirming =
  | 'none'
  | 'delete'
  | 'discard and go back'
  | 'discard and quit'

export interface JournalState {
  readonly stage: JournalStage
  readonly confirming: JournalConfirming
}

export type JournalEvent =
  | { readonly event: 'moved'; readonly by: 1 | -1 | 'page up' | 'page down' }
  | { readonly event: 'jumped'; readonly to: 'first' | 'last' }
  | { readonly event: 'filter opened' }
  | {
      readonly event: 'filter edited'
      readonly edit: (filter: string) => string
    }
  | { readonly event: 'open asked' }
  | {
      readonly event: 'opened'
      readonly consultation: Consultation
      readonly sections: InkSections
      readonly file: string
    }
  | { readonly event: 'not found' }
  | { readonly event: 'delete asked' }
  | { readonly event: 'deleted' }
  | { readonly event: 'delete failed' }
  | { readonly event: 'listed'; readonly listing: JournalListing }
  | { readonly event: 'record asked'; readonly offset: UtcOffset }
  | {
      readonly event: 'form edited'
      readonly edit: (draft: RecordDraft) => RecordDraft
    }
  | { readonly event: 'record entered' }
  | { readonly event: 'record built'; readonly sections: InkSections }
  | { readonly event: 'record catalogue failed' }
  | {
      readonly event: 'record kept'
      readonly consultation: Consultation
      readonly file: string
    }
  | { readonly event: 'record not kept' }
  /** `r` on a Readout whose keep failed. */
  | { readonly event: 'retry asked' }
  /** `Escape`: back from a Readout or the form, clear the filter, or quit. */
  | { readonly event: 'back' }
  /** `Ctrl+C`, or a `SIGINT` from outside. */
  | { readonly event: 'quit asked' }
  | { readonly event: 'confirmed' }
  | { readonly event: 'cancelled' }

/**
 * A port's failure that ends the screens, as the run's line names it after
 * `hexagram-history: `: `the Journal cannot be read` when listing or
 * opening fails, `the Scripture Catalogue cannot be read` when a row's
 * names or a Readout cannot be built, and the Clock's or Random Source's
 * when a Deletion Record or a Recorded Consultation's Id cannot be made.
 */
export type JournalFailure =
  | { readonly failure: 'journal read' }
  | { readonly failure: 'catalogue' }
  | { readonly failure: 'clock' }
  | { readonly failure: 'random source' }

/**
 * The steps the screens run over the ports, each settling with its
 * outcome; a port's failure that ends the screens is `failed` with what
 * failed, and an error that is no port's failure rejects.
 */
export interface JournalSteps {
  /** Use case 4 with an empty filter, each row's Hexagrams named. */
  readonly list: () => Promise<
    | { readonly outcome: 'listed'; readonly listing: JournalListing }
    | ({ readonly outcome: 'failed' } & JournalFailure)
  >
  /**
   * Use case 5 by Id, then its Readout through use case 3 and the
   * Catalogue, and the file it is kept in; `gone` when the Store no longer
   * holds it.
   */
  readonly open: (id: ConsultationId) => Promise<
    | {
        readonly outcome: 'opened'
        readonly consultation: Consultation
        readonly sections: InkSections
        readonly file: string
      }
    | { readonly outcome: 'gone' }
    | ({ readonly outcome: 'failed' } & JournalFailure)
  >
  /** Use case 6: `not deleted` when the Store cannot be written. */
  readonly remove: (
    id: ConsultationId,
  ) => Promise<
    | { readonly outcome: 'deleted' }
    | { readonly outcome: 'not deleted' }
    | ({ readonly outcome: 'failed' } & JournalFailure)
  >
  /**
   * The system's current UTC offset, the Clock's, which the form opens
   * holding (an editable part of Divined At); read as `r` opens the form.
   */
  readonly currentOffset: () =>
    | { readonly outcome: 'read'; readonly offset: UtcOffset }
    | ({ readonly outcome: 'failed' } & JournalFailure)
  /**
   * The Readout of the Recorded Consultation the form's fields make,
   * through use case 3 and the Catalogue, before it is kept: the Readout
   * shows no Consultation Id, so it needs none yet.
   */
  readonly recordReadout: (
    entry: RecordEntry,
  ) => Promise<
    | { readonly outcome: 'built'; readonly sections: InkSections }
    | ({ readonly outcome: 'failed' } & JournalFailure)
  >
  /**
   * Use case 2 as built: one Clock read and the Random Source give a new
   * Consultation Id at each call, then the Store keeps it; with the file
   * it is kept in. `not kept` when the Store cannot be written.
   */
  readonly record: (entry: RecordEntry) => Promise<
    | {
        readonly outcome: 'kept'
        readonly consultation: Consultation
        readonly file: string
      }
    | { readonly outcome: 'not kept' }
    | ({ readonly outcome: 'failed' } & JournalFailure)
  >
}

/** How the screens end; the run then restores the terminal. */
export type JournalEnding =
  /** Quit, by `Escape` on the list or `Ctrl+C`, confirmed where asked. */
  | { readonly ending: 'quit'; readonly by: QuitBy }
  /** A port failed where nothing can go on; its line, exit 1. */
  | ({ readonly ending: 'failed' } & JournalFailure)
  /**
   * An error that is no port's failure, thrown once the terminal is
   * restored. A deletion or keep already running completes first.
   */
  | { readonly ending: 'threw'; readonly error: unknown }

/** The screens as they open, on a Journal already listed. */
export function openingJournal(listing: JournalListing): JournalState {
  const [first] = listedRows({ listing, filter: undefined })
  return {
    stage: {
      stage: 'list',
      place: { listing, filter: undefined, focus: first },
      note: undefined,
    },
    confirming: 'none',
  }
}

/** The state after an event; an event the stage does not take changes nothing. */
export function nextJournalState(
  state: JournalState,
  event: JournalEvent,
  rows: { readonly page: number },
): JournalState {
  const { stage, confirming } = state
  if (confirming === 'delete') return onDeleteAsked(state, event)
  if (confirming !== 'none') return onDiscardAsked(state, event)
  switch (stage.stage) {
    case 'list':
      return onListStage(stage, event, rows.page) ?? state
    case 'opening':
      if (event.event === 'opened')
        return shown({
          stage: 'readout',
          place: stage.place,
          consultation: event.consultation,
          sections: event.sections,
          file: event.file,
        })
      if (event.event === 'not found')
        return listingAgain(stage.place, { note: 'gone' })
      return state
    case 'readout':
      return event.event === 'back'
        ? shown({ stage: 'list', place: stage.place, note: undefined })
        : state
    case 'deleting':
      if (event.event === 'deleted')
        return listingAgain(stage.place, { note: 'deleted' })
      if (event.event === 'delete failed')
        return shown({
          stage: 'list',
          place: stage.place,
          note: { note: 'deleteFailed' },
        })
      return state
    case 'listing':
      return event.event === 'listed'
        ? shown({
            stage: 'list',
            place: relisted(stage.place, event.listing, stage.focusing),
            note: stage.note,
          })
        : state
    case 'recording':
      return onForm(state, stage, event)
    case 'building':
      if (event.event === 'record built')
        return shown({
          stage: 'keeping',
          place: stage.place,
          entry: stage.entry,
          sections: event.sections,
        })
      if (event.event === 'record catalogue failed')
        return shown({
          stage: 'keeping',
          place: stage.place,
          entry: stage.entry,
          sections: undefined,
        })
      return state
    case 'keeping':
      return onKeeping(state, stage, event)
    case 'recorded':
      return onRecorded(state, stage, event)
  }
}

/** A stage with no confirmation open. */
const shown = (stage: JournalStage): JournalState => ({
  stage,
  confirming: 'none',
})

/** The Journal to be listed again, the place kept, with `note` to come. */
const listingAgain = (place: ListPlace, note: ListNote): JournalState =>
  shown({ stage: 'listing', place, focusing: undefined, note })

/**
 * The list's keys; `Enter` and `Ctrl+D` on a Consultation open it, or ask
 * before deleting it, the list kept as it is behind.
 */
function onListStage(
  stage: Extract<JournalStage, { readonly stage: 'list' }>,
  event: JournalEvent,
  page: number,
): JournalState | undefined {
  const { place } = stage
  if (event.event === 'record asked') {
    const opening = openingDraft(event.offset)
    return shown({
      stage: 'recording',
      place,
      draft: opening,
      opening,
      refusal: undefined,
    })
  }
  const { focus } = place
  if (focus?.row === 'consultation') {
    if (event.event === 'open asked')
      return shown({ stage: 'opening', place, id: focus.id })
    if (event.event === 'delete asked')
      return { stage: { ...stage, note: undefined }, confirming: 'delete' }
  }
  const after = onList(place, event, page)
  return after === undefined ? undefined : shown({ stage: 'list', ...after })
}

/**
 * The delete confirmation holds every key: `Y` deletes the focused
 * Consultation by its Id, `N` or `Escape` keeps it.
 */
function onDeleteAsked(state: JournalState, event: JournalEvent): JournalState {
  const { stage } = state
  if (event.event === 'cancelled') return { stage, confirming: 'none' }
  if (event.event !== 'confirmed' || stage.stage !== 'list') return state
  const { focus } = stage.place
  return focus?.row === 'consultation'
    ? shown({ stage: 'deleting', place: stage.place, id: focus.id })
    : state
}

/**
 * `discardRecord` or `discardRecorded`, asked by `Escape` or `Ctrl+C`:
 * `N` or `Escape` goes on as before; `Y` asked by `Escape` returns to the
 * list as it was, not listed again, and asked by `Ctrl+C` quits, which
 * the screens do.
 */
function onDiscardAsked(
  state: JournalState,
  event: JournalEvent,
): JournalState {
  const { stage, confirming } = state
  if (event.event === 'cancelled') return { stage, confirming: 'none' }
  if (event.event === 'confirmed' && confirming === 'discard and go back')
    return shown({ stage: 'list', place: stage.place, note: undefined })
  return state
}

/**
 * The form: an edit clears the refusal; `Enter` checks it and, when every
 * field passes, builds the Readout first; `Escape` or `Ctrl+C` on a form
 * with anything in it asks first. `Ctrl+C` on an untouched form quits,
 * which the screens do.
 */
function onForm(
  state: JournalState,
  stage: Extract<JournalStage, { readonly stage: 'recording' }>,
  event: JournalEvent,
): JournalState {
  const edited = hasEdits(stage.draft, stage.opening)
  switch (event.event) {
    case 'form edited': {
      // A key that types or sets nothing leaves the refusal shown.
      const draft = event.edit(stage.draft)
      if (draft === stage.draft) return state
      return shown({ ...stage, draft, refusal: undefined })
    }
    case 'record entered': {
      const checked = checkedRecord(stage.draft)
      return checked.outcome === 'refused'
        ? shown({ ...stage, refusal: checked.refusal })
        : shown({ stage: 'building', place: stage.place, entry: checked.entry })
    }
    case 'back':
      return edited
        ? { stage, confirming: 'discard and go back' }
        : shown({ stage: 'list', place: stage.place, note: undefined })
    case 'quit asked':
      return edited ? { stage, confirming: 'discard and quit' } : state
    default:
      return state
  }
}

/**
 * The keep through use case 2: kept or not, the Readout stays shown with
 * its outcome. After a Catalogue failure there is no Readout, and the
 * screens end once the keep settles.
 */
function onKeeping(
  state: JournalState,
  stage: Extract<JournalStage, { readonly stage: 'keeping' }>,
  event: JournalEvent,
): JournalState {
  const { place, entry, sections } = stage
  if (sections === undefined) return state
  if (event.event === 'record kept')
    return shown({
      stage: 'recorded',
      place,
      entry,
      sections,
      keep: {
        outcome: 'kept',
        consultation: event.consultation,
        file: event.file,
      },
    })
  if (event.event === 'record not kept')
    return shown({
      stage: 'recorded',
      place,
      entry,
      sections,
      keep: { outcome: 'failed' },
    })
  return state
}

/**
 * A Recorded Consultation's Readout once its keep settled. Kept, `Escape`
 * lists the Journal again, the filter cleared and the new Consultation
 * focused. Not kept, `r` keeps it again, and `Escape` or `Ctrl+C` asks
 * `discardRecorded` first.
 */
function onRecorded(
  state: JournalState,
  stage: Extract<JournalStage, { readonly stage: 'recorded' }>,
  event: JournalEvent,
): JournalState {
  const { keep, place } = stage
  if (keep.outcome === 'kept')
    return event.event === 'back'
      ? shown({
          stage: 'listing',
          place: { ...place, filter: undefined },
          focusing: keep.consultation.id,
          note: undefined,
        })
      : state
  switch (event.event) {
    case 'retry asked':
      return shown({
        stage: 'keeping',
        place,
        entry: stage.entry,
        sections: stage.sections,
      })
    case 'back':
      return { stage, confirming: 'discard and go back' }
    case 'quit asked':
      return { stage, confirming: 'discard and quit' }
    default:
      return state
  }
}

/**
 * The place over the Journal listed again, the filter kept: the row asked
 * for by `focusing` if listed; otherwise the row now at the focused one's
 * place, or the last row, or none.
 */
function relisted(
  place: ListPlace,
  listing: JournalListing,
  focusing: ConsultationId | undefined,
): ListPlace {
  const after = { listing, filter: place.filter }
  const now = listedRows(after)
  const asked = now.find(
    (each) => each.row === 'consultation' && each.id === focusing,
  )
  if (asked !== undefined) return { ...after, focus: asked }
  const at = Math.max(
    0,
    listedRows(place).findIndex((each) => sameRow(each, place.focus)),
  )
  return { ...after, focus: now[Math.min(at, now.length - 1)] }
}

/** A row of the list as the focus names it. */
type RowFocus = NonNullable<ListPlace['focus']>

/**
 * The list's rows, in order, as the place shows them: the Consultations
 * the filter keeps, by use case 4's own rule, then every Unreadable file,
 * which a filter never hides.
 */
function listedRows(
  place: Pick<ListPlace, 'listing' | 'filter'>,
): readonly RowFocus[] {
  const { rows, unreadable } = place.listing
  const kept = new Set(
    narrowedBy(
      rows.map((row) => row.consultation),
      place.filter ?? '',
    ),
  )
  return [
    ...rows
      .filter((row) => kept.has(row.consultation))
      .map(
        (row): RowFocus => ({ row: 'consultation', id: row.consultation.id }),
      ),
    ...unreadable.map(
      (file): RowFocus => ({ row: 'unreadable', location: file.location }),
    ),
  ]
}

const sameRow = (left: RowFocus, right: RowFocus | undefined): boolean =>
  left.row === 'consultation'
    ? right?.row === 'consultation' && right.id === left.id
    : right?.row === 'unreadable' && right.location === left.location

/** The list after a key, its note gone; undefined where the key does nothing. */
function onList(
  place: ListPlace,
  event: JournalEvent,
  page: number,
):
  | { readonly place: ListPlace; readonly note: ListNote | undefined }
  | undefined {
  const listed = listedRows(place)
  const at = listed.findIndex((each) => sameRow(each, place.focus))
  const focusAt = (index: number) => ({
    place: { ...place, focus: listed[index] },
    note: undefined,
  })
  switch (event.event) {
    case 'moved': {
      if (listed.length === 0) return undefined
      if (at === -1) return focusAt(0)
      const last = listed.length - 1
      if (event.by === 1 || event.by === -1)
        return focusAt((at + event.by + listed.length) % listed.length)
      // A page of no rows still moves one.
      const by = Math.max(1, page)
      return focusAt(
        event.by === 'page down'
          ? Math.min(last, at + by)
          : Math.max(0, at - by),
      )
    }
    case 'jumped':
      if (listed.length === 0) return undefined
      return focusAt(event.to === 'first' ? 0 : listed.length - 1)
    case 'filter opened':
      if (place.filter !== undefined || listed.length === 0) return undefined
      return { place: { ...place, filter: '' }, note: undefined }
    case 'filter edited': {
      if (place.filter === undefined) return undefined
      const filtered = { ...place, filter: event.edit(place.filter) }
      const now = listedRows(filtered)
      // The focused row stays focused while the filter keeps it listed;
      // otherwise the first row listed is.
      const focus = now.find((each) => sameRow(each, place.focus)) ?? now[0]
      return { place: { ...filtered, focus }, note: undefined }
    }
    case 'back': {
      // Escape on a closed filter quits, which the screens do.
      if (place.filter === undefined) return undefined
      const cleared = { ...place, filter: undefined }
      const [first] = listedRows(cleared)
      return {
        place: { ...cleared, focus: place.focus ?? first },
        note: undefined,
      }
    }
    case 'open asked':
    case 'delete asked':
      return asked(place, event.event)
    default:
      return undefined
  }
}

/**
 * `Enter` or `Ctrl+D` on a row that is no Consultation: on an Unreadable
 * file, the note that it opens or deletes nothing; with no row focused,
 * nothing but the note gone.
 */
function asked(
  place: ListPlace,
  key: 'open asked' | 'delete asked',
):
  | { readonly place: ListPlace; readonly note: ListNote | undefined }
  | undefined {
  const { focus } = place
  if (focus?.row !== 'unreadable') return { place, note: undefined }
  if (key === 'delete asked')
    return { place, note: { note: 'cannotDelete', location: focus.location } }
  const file = place.listing.unreadable.find(
    (each) => each.location === focus.location,
  )
  return file === undefined
    ? undefined
    : { place, note: { note: 'cannotOpen', file } }
}
