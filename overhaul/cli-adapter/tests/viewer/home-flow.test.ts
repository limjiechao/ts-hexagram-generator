import { describe, expect, it } from 'vitest'

import {
  homeItems,
  nextHomeState,
  openingHome,
  type HomeItem,
  type HomeState,
} from '#src/viewer/home-flow.js'
import { transcriptionMinimumRows } from '#src/viewer/transcription-rows.js'

// `hexagram`'s Home menu as a pure state machine (CLI manual, section
// 6.2): it opens on Virtual Division, or on the item just left; ↑ and ↓
// move, wrapping; Enter chooses the focused item, save Physical Division
// on a terminal too short for `hexagram-manual`, which shows a note until
// the next key instead.

const roomy = { event: 'chosen', rows: 40 } as const
const down = { event: 'moved', by: 1 } as const
const up = { event: 'moved', by: -1 } as const

/** The state after each event in turn, failing the row on an ending. */
function after(
  state: HomeState,
  ...events: readonly Parameters<typeof nextHomeState>[1][]
): HomeState {
  let next = state
  for (const event of events) {
    const result = nextHomeState(next, event)
    if ('ending' in result) throw new Error(`Home ended: ${result.item}`)
    next = result
  }
  return next
}

describe('the items', () => {
  it('are the three casting items, Record, Browse, then Explore', () => {
    expect(homeItems).toEqual([
      'virtual',
      'automatic',
      'physical',
      'record',
      'browse',
      'explore',
    ])
  })
})

describe('the opening', () => {
  it('focuses Virtual Division, with no note', () => {
    expect(openingHome()).toEqual({ focus: 'virtual', note: undefined })
  })

  it.each(homeItems)('coming back from %s focuses it', (item) => {
    expect(openingHome(item)).toEqual({ focus: item, note: undefined })
  })
})

describe('moving', () => {
  it('↓ moves down through every item and wraps from the last to the first', () => {
    let state = openingHome()
    const seen: HomeItem[] = [state.focus]
    for (let step = 0; step < homeItems.length; step += 1) {
      state = after(state, down)
      seen.push(state.focus)
    }
    expect(seen).toEqual([...homeItems, 'virtual'])
  })

  it('↑ wraps from the first to the last, then moves up', () => {
    expect(after(openingHome(), up).focus).toBe('explore')
    expect(after(openingHome(), up, up).focus).toBe('browse')
  })
})

describe('choosing', () => {
  it.each(homeItems)('Enter on %s ends Home with it chosen', (item) => {
    expect(nextHomeState(openingHome(item), roomy)).toEqual({
      ending: 'chosen',
      item,
    })
  })

  it('Physical Division is chosen on a terminal exactly as tall as it needs', () => {
    expect(transcriptionMinimumRows).toBe(32)
    expect(
      nextHomeState(openingHome('physical'), { event: 'chosen', rows: 32 }),
    ).toEqual({ ending: 'chosen', item: 'physical' })
  })

  it('Physical Division on a terminal a row too short is not chosen: the note shows, the focus stays', () => {
    expect(
      nextHomeState(openingHome('physical'), { event: 'chosen', rows: 31 }),
    ).toEqual({ focus: 'physical', note: { note: 'too short', rows: 31 } })
  })

  it.each(homeItems.filter((item) => item !== 'physical'))(
    '%s is chosen on a terminal of any height',
    (item) => {
      expect(
        nextHomeState(openingHome(item), { event: 'chosen', rows: 5 }),
      ).toEqual({ ending: 'chosen', item })
    },
  )

  it('the next key clears the note', () => {
    const noted = after(openingHome('physical'), { event: 'chosen', rows: 31 })
    expect(after(noted, down)).toEqual({ focus: 'record', note: undefined })
    expect(after(noted, up)).toEqual({ focus: 'automatic', note: undefined })
    expect(after(noted, { event: 'chosen', rows: 20 }).note).toEqual({
      note: 'too short',
      rows: 20,
    })
  })
})
