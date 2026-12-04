import {
  isConsultationId,
  type ConsultationId,
} from '@hexagram/consultation-journal/consultation-id'
import { isDay } from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import type { UnreadableFile } from '@hexagram/consultation-journal/unreadable-file'
import { describe, expect, it } from 'vitest'

import {
  nextJournalState,
  openingJournal,
  type ConsultationRow,
  type JournalEvent,
  type JournalListing,
  type JournalState,
  type ListPlace,
} from '#src/viewer/journal-flow.js'

import { inkSectionsFixture } from '../support/readout-cases.js'

// `hexagram-history`'s browse list as a pure state machine (ADR-0009; CLI
// manual, sections 5 and 6.7): the rows, the focus and how the keys move
// it, the filter, the notes an Unreadable row gives, opening a
// Consultation as a Readout and deleting one after a confirmation, each
// transition tested by dispatch alone. The Record form is tested
// elsewhere. Every Query, Id and file name is invented.

function consultationId(suffix: string): ConsultationId {
  const text = `01M6E6AHA84T7V2M5N6P0R${suffix.padStart(4, '0')}`
  if (!isConsultationId(text)) throw new Error(`${text} is no ULID`)
  return text
}

/** A Recorded Consultation's row, 乾之乾, on 2026-11-`day`. */
function row(suffix: string, day: number, text: string): ConsultationRow {
  const divinedAt = { precision: 'day', year: 2026, month: 11, day } as const
  if (!isQuery(text) || !isDay(divinedAt))
    throw new Error('invalid invented Consultation')
  const consultation: RecordedConsultation = {
    origin: 'recorded',
    id: consultationId(suffix),
    query: text,
    divinedAt,
    transformation: [7, 7, 7, 7, 7, 7],
  }
  return {
    consultation,
    standing: { receivedSequenceNumber: 1, name: '乾' },
    emerging: undefined,
    file: `/journal/2026-11-${String(day).padStart(2, '0')}--${consultation.id}.md`,
  }
}

// Newest first, as use case 4 lists them.
const granary = row(
  '0001',
  9,
  'Should the granary at Greyfen Hold be rebuilt before winter?',
)
const embassy = row('0002', 8, "Will Steward Aelric's embassy succeed?")
const ford = row('0003', 7, 'Will the GRANARY ford at Ostmere hold?')
const ferry = row('0004', 6, 'Will the ferry at Brackenford run?')
const weir = row('0005', 5, 'Will the weir at Fallowmere hold?')

const noFrontmatter: UnreadableFile = {
  location: '2026-10-01--01M6E6AHA84T7V2M5N6P0R1S2K.md',
  reason: { kind: 'no-frontmatter' },
}
const doesNotReplay: UnreadableFile = {
  location: '2026-10-02--01M6E6AHA84T7V2M5N6P0R1S2M.md',
  reason: { kind: 'casting-does-not-replay' },
}

const listing: JournalListing = {
  rows: [granary, embassy, ford, ferry, weir],
  unreadable: [noFrontmatter, doesNotReplay],
}
const emptyListing: JournalListing = { rows: [], unreadable: [] }
const unreadableOnly: JournalListing = {
  rows: [],
  unreadable: [noFrontmatter, doesNotReplay],
}

const page = { page: 3 }

const dispatch = (
  state: JournalState,
  ...events: readonly JournalEvent[]
): JournalState => {
  let current = state
  for (const event of events) current = nextJournalState(current, event, page)
  return current
}

function placeOf(state: JournalState): ListPlace {
  if (state.stage.stage !== 'list')
    throw new Error(`the stage is ${state.stage.stage}, not the list`)
  return state.stage.place
}

const noteOf = (state: JournalState) =>
  state.stage.stage === 'list' ? state.stage.note : 'not on the list'

const onConsultation = (each: ConsultationRow) => ({
  row: 'consultation' as const,
  id: each.consultation.id,
})
const onUnreadable = (file: UnreadableFile) => ({
  row: 'unreadable' as const,
  location: file.location,
})

const focusOf = (state: JournalState) => placeOf(state).focus

const moved = (by: 1 | -1 | 'page up' | 'page down'): JournalEvent => ({
  event: 'moved',
  by,
})
const jumped = (to: 'first' | 'last'): JournalEvent => ({
  event: 'jumped',
  to,
})
const typed = (text: string): JournalEvent => ({
  event: 'filter edited',
  edit: (filter) => filter + text,
})

/** The focus after `steps` presses of ↓ from the opening, by row. */
const focusAfterDown = (steps: number): JournalState =>
  dispatch(
    openingJournal(listing),
    ...Array.from({ length: steps }, () => moved(1)),
  )

describe('the list as it opens', () => {
  it('holds the listing, no filter, no note, no confirmation', () => {
    const state = openingJournal(listing)
    expect(state.confirming).toBe('none')
    expect(state.stage.stage).toBe('list')
    expect(placeOf(state).listing).toStrictEqual(listing)
    expect(placeOf(state).filter).toBeUndefined()
    expect(noteOf(state)).toBeUndefined()
  })

  it('focuses the first row, the newest Consultation', () => {
    expect(focusOf(openingJournal(listing))).toStrictEqual(
      onConsultation(granary),
    )
  })

  it('focuses the first Unreadable row when the Journal holds no Consultation', () => {
    expect(focusOf(openingJournal(unreadableOnly))).toStrictEqual(
      onUnreadable(noFrontmatter),
    )
  })

  it('focuses nothing on an empty Journal', () => {
    expect(focusOf(openingJournal(emptyListing))).toBeUndefined()
  })
})

describe('↑ and ↓ move one row, wrapping at the ends', () => {
  it('↓ moves to the next row, through the Consultations and on to the Unreadable rows', () => {
    expect(focusOf(focusAfterDown(1))).toStrictEqual(onConsultation(embassy))
    expect(focusOf(focusAfterDown(4))).toStrictEqual(onConsultation(weir))
    expect(focusOf(focusAfterDown(5))).toStrictEqual(
      onUnreadable(noFrontmatter),
    )
    expect(focusOf(focusAfterDown(6))).toStrictEqual(
      onUnreadable(doesNotReplay),
    )
  })

  it('↓ on the last row wraps to the first', () => {
    expect(focusOf(focusAfterDown(7))).toStrictEqual(onConsultation(granary))
  })

  it('↑ on the first row wraps to the last', () => {
    expect(focusOf(dispatch(openingJournal(listing), moved(-1)))).toStrictEqual(
      onUnreadable(doesNotReplay),
    )
  })

  it('↑ moves to the row before', () => {
    expect(focusOf(dispatch(focusAfterDown(3), moved(-1)))).toStrictEqual(
      onConsultation(ford),
    )
  })

  it('on a list of one row, ↑ and ↓ stay on it', () => {
    const one: JournalListing = { rows: [granary], unreadable: [] }
    expect(focusOf(dispatch(openingJournal(one), moved(1)))).toStrictEqual(
      onConsultation(granary),
    )
    expect(focusOf(dispatch(openingJournal(one), moved(-1)))).toStrictEqual(
      onConsultation(granary),
    )
  })

  it('on an empty Journal, change nothing', () => {
    const opening = openingJournal(emptyListing)
    expect(dispatch(opening, moved(1))).toStrictEqual(opening)
    expect(dispatch(opening, moved(-1))).toStrictEqual(opening)
  })
})

describe('PgUp and PgDn move a page, at least one row, stopping at the ends', () => {
  it('PgDn moves a page down', () => {
    expect(
      focusOf(dispatch(openingJournal(listing), moved('page down'))),
    ).toStrictEqual(onConsultation(ferry))
  })

  it('PgUp moves a page up', () => {
    expect(
      focusOf(dispatch(focusAfterDown(5), moved('page up'))),
    ).toStrictEqual(onConsultation(ford))
  })

  it('PgDn stops at the last row, never wrapping', () => {
    expect(
      focusOf(dispatch(focusAfterDown(5), moved('page down'))),
    ).toStrictEqual(onUnreadable(doesNotReplay))
    expect(
      focusOf(dispatch(focusAfterDown(6), moved('page down'))),
    ).toStrictEqual(onUnreadable(doesNotReplay))
  })

  it('PgUp stops at the first row, never wrapping', () => {
    expect(
      focusOf(dispatch(focusAfterDown(1), moved('page up'))),
    ).toStrictEqual(onConsultation(granary))
    expect(
      focusOf(dispatch(openingJournal(listing), moved('page up'))),
    ).toStrictEqual(onConsultation(granary))
  })

  it.each([0, 1])('a page of %i rows still moves one row', (rows) => {
    const down = nextJournalState(openingJournal(listing), moved('page down'), {
      page: rows,
    })
    expect(focusOf(down)).toStrictEqual(onConsultation(embassy))
    const up = nextJournalState(down, moved('page up'), { page: rows })
    expect(focusOf(up)).toStrictEqual(onConsultation(granary))
  })

  it('on an empty Journal, change nothing', () => {
    const opening = openingJournal(emptyListing)
    expect(dispatch(opening, moved('page down'))).toStrictEqual(opening)
    expect(dispatch(opening, moved('page up'))).toStrictEqual(opening)
  })
})

describe('g and G jump to the ends', () => {
  it('G jumps to the last row, an Unreadable one here', () => {
    expect(
      focusOf(dispatch(openingJournal(listing), jumped('last'))),
    ).toStrictEqual(onUnreadable(doesNotReplay))
  })

  it('g jumps to the first row', () => {
    expect(focusOf(dispatch(focusAfterDown(4), jumped('first')))).toStrictEqual(
      onConsultation(granary),
    )
  })

  it('on an empty Journal, change nothing', () => {
    const opening = openingJournal(emptyListing)
    expect(dispatch(opening, jumped('last'))).toStrictEqual(opening)
    expect(dispatch(opening, jumped('first'))).toStrictEqual(opening)
  })
})

describe('the filter', () => {
  const filtering = (text: string): JournalState =>
    dispatch(openingJournal(listing), { event: 'filter opened' }, typed(text))

  it('/ opens it empty', () => {
    const state = dispatch(openingJournal(listing), { event: 'filter opened' })
    expect(placeOf(state).filter).toBe('')
  })

  it('takes each edit on the text it holds', () => {
    const state = dispatch(
      openingJournal(listing),
      { event: 'filter opened' },
      typed('gra'),
      typed('nary'),
    )
    expect(placeOf(state).filter).toBe('granary')
  })

  it('keeps the listing whole: the narrowing is drawn, not stored', () => {
    expect(placeOf(filtering('granary')).listing).toStrictEqual(listing)
  })

  it('↓ moves through the Consultations it keeps, ignoring case, then the Unreadable rows, which stay listed', () => {
    // "granary" keeps the granary and the GRANARY ford, newest first.
    const state = filtering('granary')
    expect(focusOf(state)).toStrictEqual(onConsultation(granary))
    expect(focusOf(dispatch(state, moved(1)))).toStrictEqual(
      onConsultation(ford),
    )
    expect(focusOf(dispatch(state, moved(1), moved(1)))).toStrictEqual(
      onUnreadable(noFrontmatter),
    )
    expect(
      focusOf(dispatch(state, moved(1), moved(1), moved(1), moved(1))),
    ).toStrictEqual(onConsultation(granary))
  })

  it('G and g jump among the rows it keeps', () => {
    const noUnreadable: JournalListing = { ...listing, unreadable: [] }
    const state = dispatch(
      openingJournal(noUnreadable),
      { event: 'filter opened' },
      typed('granary'),
    )
    expect(focusOf(dispatch(state, jumped('last')))).toStrictEqual(
      onConsultation(ford),
    )
    expect(
      focusOf(dispatch(state, jumped('last'), jumped('first'))),
    ).toStrictEqual(onConsultation(granary))
  })

  it('one Escape clears its text, the filter still open on the list; a second closes it', () => {
    const state = dispatch(filtering('granary'), { event: 'back' })
    expect(state.stage.stage).toBe('list')
    expect(placeOf(state).filter).toBe('')
    expect(state.confirming).toBe('none')
    expect(placeOf(dispatch(state, { event: 'back' })).filter).toBeUndefined()
  })

  it('one Escape clears and closes it even when it holds nothing', () => {
    const state = dispatch(
      openingJournal(listing),
      { event: 'filter opened' },
      { event: 'back' },
    )
    expect(state.stage.stage).toBe('list')
    expect(placeOf(state).filter).toBeUndefined()
  })
})

describe('the focus while the filter narrows the rows', () => {
  // "ford" keeps the GRANARY ford and the ferry at Brackenford.
  const opened = (state: JournalState): JournalState =>
    dispatch(state, { event: 'filter opened' })

  it('an edit that hides the focused row moves the focus to the first row listed', () => {
    const state = dispatch(opened(openingJournal(listing)), typed('ford'))
    expect(focusOf(state)).toStrictEqual(onConsultation(ford))
  })

  it('an edit that keeps the focused row listed leaves the focus on it', () => {
    const state = dispatch(opened(focusAfterDown(3)), typed('ford'))
    expect(focusOf(state)).toStrictEqual(onConsultation(ferry))
  })

  it('an edit that matches no Consultation moves the focus to the first Unreadable row, still listed', () => {
    const state = dispatch(opened(focusAfterDown(1)), typed('Thornbury'))
    expect(focusOf(state)).toStrictEqual(onUnreadable(noFrontmatter))
  })

  it('Escape, clearing the filter, keeps the focused row', () => {
    const filtered = dispatch(
      opened(focusAfterDown(3)),
      typed('ford'),
      moved(-1),
    )
    expect(focusOf(filtered)).toStrictEqual(onConsultation(ford))
    const cleared = dispatch(filtered, { event: 'back' })
    expect(placeOf(cleared).filter).toBe('')
    expect(focusOf(cleared)).toStrictEqual(onConsultation(ford))
  })
})

describe('PgUp and PgDn while the filter is open', () => {
  it('move a page through the rows it keeps, stopping at the ends', () => {
    // "granary" keeps the granary and the GRANARY ford; both Unreadable
    // rows stay listed: four rows, a page of three.
    const filtered = dispatch(
      openingJournal(listing),
      { event: 'filter opened' },
      typed('granary'),
    )
    const down = dispatch(filtered, moved('page down'))
    expect(focusOf(down)).toStrictEqual(onUnreadable(doesNotReplay))
    expect(placeOf(down).filter).toBe('granary')
    expect(focusOf(dispatch(down, moved('page up')))).toStrictEqual(
      onConsultation(granary),
    )
    expect(focusOf(dispatch(down, moved('page down')))).toStrictEqual(
      onUnreadable(doesNotReplay),
    )
  })
})

describe('an Unreadable row opens and deletes nothing', () => {
  const onNoFrontmatter = (): JournalState => focusAfterDown(5)
  const onDoesNotReplay = (): JournalState => focusAfterDown(6)

  it('Enter on one gives the cannotOpen note for its file, the list and focus kept', () => {
    const state = dispatch(onDoesNotReplay(), { event: 'open asked' })
    expect(state.stage.stage).toBe('list')
    expect(noteOf(state)).toStrictEqual({
      note: 'cannotOpen',
      file: doesNotReplay,
    })
    expect(focusOf(state)).toStrictEqual(onUnreadable(doesNotReplay))
    expect(state.confirming).toBe('none')
  })

  it('Ctrl+D on one gives the cannotDelete note for its location, no confirmation asked', () => {
    const state = dispatch(onNoFrontmatter(), { event: 'delete asked' })
    expect(state.stage.stage).toBe('list')
    expect(noteOf(state)).toStrictEqual({
      note: 'cannotDelete',
      location: noFrontmatter.location,
    })
    expect(focusOf(state)).toStrictEqual(onUnreadable(noFrontmatter))
    expect(state.confirming).toBe('none')
  })

  it('Enter on one while the filter is open gives the same note', () => {
    const state = dispatch(
      openingJournal(listing),
      { event: 'filter opened' },
      typed('granary'),
      moved(1),
      moved(1),
      { event: 'open asked' },
    )
    expect(noteOf(state)).toStrictEqual({
      note: 'cannotOpen',
      file: noFrontmatter,
    })
    expect(placeOf(state).filter).toBe('granary')
  })

  it('the note lasts until the next key', () => {
    const noted = dispatch(onDoesNotReplay(), { event: 'open asked' })
    expect(noteOf(dispatch(noted, moved(1)))).toBeUndefined()
    expect(noteOf(dispatch(noted, jumped('first')))).toBeUndefined()
    expect(noteOf(dispatch(noted, { event: 'filter opened' }))).toBeUndefined()
  })
})

describe('Enter and Ctrl+D with no row to act on do nothing', () => {
  it.each([
    { event: 'open asked' as const, key: 'Enter' },
    { event: 'delete asked' as const, key: 'Ctrl+D' },
  ])('$key on an empty Journal', ({ event }) => {
    const opening = openingJournal(emptyListing)
    expect(dispatch(opening, { event })).toStrictEqual(opening)
  })

  it.each([
    { event: 'open asked' as const, key: 'Enter' },
    { event: 'delete asked' as const, key: 'Ctrl+D' },
  ])(
    '$key while the filter matches no Consultation and no Unreadable row is listed',
    ({ event }) => {
      const noUnreadable: JournalListing = { ...listing, unreadable: [] }
      const unmatched = dispatch(
        openingJournal(noUnreadable),
        { event: 'filter opened' },
        typed('Thornbury'),
      )
      expect(dispatch(unmatched, { event })).toStrictEqual(unmatched)
    },
  )
})

// --- Opening a Consultation ------------------------------------------------

const sections = inkSectionsFixture('ink-recorded-day.json')

const opened = (each: ConsultationRow): JournalEvent => ({
  event: 'opened',
  consultation: each.consultation,
  sections,
  file: each.file,
})

/** Focused on `each`, the list as it opened. */
const focusedOn = (each: ConsultationRow, shown = listing): JournalState => {
  const opening = openingJournal(shown)
  const at = shown.rows.indexOf(each)
  return dispatch(opening, ...Array.from({ length: at }, () => moved(1)))
}

describe('opening a Consultation', () => {
  it('Enter on one starts opening it by its Id, the list kept', () => {
    const before = focusedOn(embassy)
    const state = dispatch(before, { event: 'open asked' })
    expect(state).toStrictEqual({
      stage: {
        stage: 'opening',
        place: placeOf(before),
        id: embassy.consultation.id,
      },
      confirming: 'none',
    })
  })

  it('once opened, shows its Readout with the file it is kept in', () => {
    const before = focusedOn(embassy)
    const state = dispatch(before, { event: 'open asked' }, opened(embassy))
    expect(state).toStrictEqual({
      stage: {
        stage: 'readout',
        place: placeOf(before),
        consultation: embassy.consultation,
        sections,
        file: embassy.file,
      },
      confirming: 'none',
    })
  })

  it('Escape on the Readout returns to the list, the same row focused, no note', () => {
    const before = focusedOn(ford)
    const reading = dispatch(before, { event: 'open asked' }, opened(ford))
    expect(reading.stage.stage).toBe('readout')
    const state = dispatch(reading, { event: 'back' })
    expect(state).toStrictEqual({
      stage: { stage: 'list', place: placeOf(before), note: undefined },
      confirming: 'none',
    })
  })

  it('Escape on the Readout returns to the list with the filter as it was', () => {
    const filtered = dispatch(
      openingJournal(listing),
      { event: 'filter opened' },
      typed('granary'),
      moved(1),
    )
    expect(focusOf(filtered)).toStrictEqual(onConsultation(ford))
    const state = dispatch(filtered, { event: 'open asked' }, opened(ford), {
      event: 'back',
    })
    expect(placeOf(state).filter).toBe('granary')
    expect(focusOf(state)).toStrictEqual(onConsultation(ford))
  })

  it.each([
    { shown: 'Ctrl+C', event: { event: 'quit asked' } as const },
    { shown: 'Escape', event: { event: 'back' } as const },
    { shown: '↓', event: moved(1) },
  ])('$shown while opening runs changes nothing', ({ event }) => {
    const opening = dispatch(focusedOn(embassy), { event: 'open asked' })
    expect(opening.stage.stage).toBe('opening')
    expect(dispatch(opening, event)).toStrictEqual(opening)
  })

  it('a Consultation gone from the Journal gives the gone note and has the Journal listed again', () => {
    const state = dispatch(
      focusedOn(embassy),
      { event: 'open asked' },
      {
        event: 'not found',
      },
    )
    expect(state.stage.stage).toBe('listing')
    expect(state.stage.stage === 'listing' && state.stage.note).toStrictEqual({
      note: 'gone',
    })
  })

  it('listed again after a gone Consultation: the new listing, the gone note, the row now in its place focused', () => {
    const relisted: JournalListing = {
      rows: [granary, ford, ferry, weir],
      unreadable: listing.unreadable,
    }
    const state = dispatch(
      focusedOn(embassy),
      { event: 'open asked' },
      { event: 'not found' },
      { event: 'listed', listing: relisted },
    )
    expect(state.stage.stage).toBe('list')
    expect(placeOf(state).listing).toStrictEqual(relisted)
    expect(noteOf(state)).toStrictEqual({ note: 'gone' })
    expect(focusOf(state)).toStrictEqual(onConsultation(ford))
  })
})

// --- Deleting a Consultation ------------------------------------------------

/** Ctrl+D then Y on `each`, the deletion running. */
const deletingOf = (each: ConsultationRow, shown = listing): JournalState =>
  dispatch(
    focusedOn(each, shown),
    { event: 'delete asked' },
    {
      event: 'confirmed',
    },
  )

describe('deleting a Consultation', () => {
  it('Ctrl+D on one asks first, the list unchanged', () => {
    const before = focusedOn(embassy)
    const state = dispatch(before, { event: 'delete asked' })
    expect(state).toStrictEqual({ stage: before.stage, confirming: 'delete' })
  })

  it('N keeps it: the list as it was', () => {
    const before = focusedOn(embassy)
    const asking = dispatch(before, { event: 'delete asked' })
    expect(asking.confirming).toBe('delete')
    expect(dispatch(asking, { event: 'cancelled' })).toStrictEqual(before)
  })

  it.each([
    { shown: 'Ctrl+C', event: { event: 'quit asked' } as const },
    { shown: 'Escape', event: { event: 'back' } as const },
    { shown: '↓', event: moved(1) },
    { shown: 'Enter', event: { event: 'open asked' } as const },
  ])('$shown while the confirmation is open changes nothing', ({ event }) => {
    const asking = dispatch(focusedOn(embassy), { event: 'delete asked' })
    expect(asking.confirming).toBe('delete')
    expect(dispatch(asking, event)).toStrictEqual(asking)
  })

  it('Y starts deleting it by its Id', () => {
    const before = focusedOn(embassy)
    expect(deletingOf(embassy)).toStrictEqual({
      stage: {
        stage: 'deleting',
        place: placeOf(before),
        id: embassy.consultation.id,
      },
      confirming: 'none',
    })
  })

  it.each([
    { shown: 'Ctrl+C', event: { event: 'quit asked' } as const },
    { shown: 'Escape', event: { event: 'back' } as const },
    { shown: 'Ctrl+D', event: { event: 'delete asked' } as const },
  ])('$shown while deleting runs changes nothing', ({ event }) => {
    const deleting = deletingOf(embassy)
    expect(deleting.stage.stage).toBe('deleting')
    expect(dispatch(deleting, event)).toStrictEqual(deleting)
  })

  it('once deleted, the Journal is listed again with the deleted note to come', () => {
    const state = dispatch(deletingOf(embassy), { event: 'deleted' })
    expect(state.stage.stage).toBe('listing')
    expect(state.stage.stage === 'listing' && state.stage.note).toStrictEqual({
      note: 'deleted',
    })
    expect(state.confirming).toBe('none')
  })

  it('listed again: the new listing, the deleted note, the row now in the deleted one’s place focused', () => {
    const relisted: JournalListing = {
      rows: [granary, ford, ferry, weir],
      unreadable: listing.unreadable,
    }
    const state = dispatch(
      deletingOf(embassy),
      { event: 'deleted' },
      { event: 'listed', listing: relisted },
    )
    expect(state.stage.stage).toBe('list')
    expect(placeOf(state).listing).toStrictEqual(relisted)
    expect(noteOf(state)).toStrictEqual({ note: 'deleted' })
    expect(focusOf(state)).toStrictEqual(onConsultation(ford))
  })

  it('the last Consultation deleted, with Unreadable rows after it: the first Unreadable row, now in its place', () => {
    const relisted: JournalListing = {
      rows: [granary, embassy, ford, ferry],
      unreadable: listing.unreadable,
    }
    const state = dispatch(
      deletingOf(weir),
      { event: 'deleted' },
      { event: 'listed', listing: relisted },
    )
    expect(focusOf(state)).toStrictEqual(onUnreadable(noFrontmatter))
  })

  it('the last row deleted: the row that is now last', () => {
    const noUnreadable: JournalListing = { ...listing, unreadable: [] }
    const relisted: JournalListing = {
      rows: [granary, embassy, ford, ferry],
      unreadable: [],
    }
    const state = dispatch(
      deletingOf(weir, noUnreadable),
      { event: 'deleted' },
      { event: 'listed', listing: relisted },
    )
    expect(focusOf(state)).toStrictEqual(onConsultation(ferry))
  })

  it('the only row deleted: nothing focused, the deleted note', () => {
    const one: JournalListing = { rows: [granary], unreadable: [] }
    const state = dispatch(
      deletingOf(granary, one),
      { event: 'deleted' },
      { event: 'listed', listing: emptyListing },
    )
    expect(state.stage.stage).toBe('list')
    expect(focusOf(state)).toBeUndefined()
    expect(noteOf(state)).toStrictEqual({ note: 'deleted' })
  })

  it('a deletion that fails stays on the list, the row focused, with the deleteFailed note', () => {
    const before = focusedOn(embassy)
    const state = dispatch(deletingOf(embassy), { event: 'delete failed' })
    expect(state).toStrictEqual({
      stage: {
        stage: 'list',
        place: placeOf(before),
        note: { note: 'deleteFailed' },
      },
      confirming: 'none',
    })
  })

  it('after a failed deletion, Ctrl+D asks again, and Y deletes again', () => {
    const failed = dispatch(deletingOf(embassy), { event: 'delete failed' })
    const asking = dispatch(failed, { event: 'delete asked' })
    expect(asking.confirming).toBe('delete')
    const again = dispatch(asking, { event: 'confirmed' })
    expect(again.stage.stage).toBe('deleting')
    expect(again.stage.stage === 'deleting' && again.stage.id).toBe(
      embassy.consultation.id,
    )
  })

  it('Ctrl+D while the filter is open asks too, and the filter is kept through the deletion', () => {
    const filtered = dispatch(
      openingJournal(listing),
      { event: 'filter opened' },
      typed('granary'),
    )
    const relisted: JournalListing = {
      rows: [embassy, ford, ferry, weir],
      unreadable: listing.unreadable,
    }
    const state = dispatch(
      filtered,
      { event: 'delete asked' },
      { event: 'confirmed' },
      { event: 'deleted' },
      { event: 'listed', listing: relisted },
    )
    expect(placeOf(state).filter).toBe('granary')
    expect(focusOf(state)).toStrictEqual(onConsultation(ford))
  })
})
