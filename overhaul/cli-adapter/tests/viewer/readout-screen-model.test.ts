import type { Key } from 'ink'
import { describe, expect, it } from 'vitest'

import {
  following,
  moved,
  openingScreen,
  screenMoveFor,
  tabIds,
  wrapsText,
  type ScreenMove,
  type ScreenState,
  type TabExtent,
} from '#src/viewer/readout-screen-model.js'

// The full-screen Readout's pure state (CLI manual, section 6.1; ADR-0009):
// which key makes which move, and where each move leaves the tabs, checked
// without mounting Ink (ADR-0012).

/** An Ink `Key` with every flag false but those given. */
function key(flags: Partial<Key> = {}): Key {
  return {
    upArrow: false,
    downArrow: false,
    leftArrow: false,
    rightArrow: false,
    pageDown: false,
    pageUp: false,
    home: false,
    end: false,
    return: false,
    escape: false,
    ctrl: false,
    shift: false,
    tab: false,
    backspace: false,
    delete: false,
    meta: false,
    super: false,
    hyper: false,
    capsLock: false,
    numLock: false,
    ...flags,
  }
}

const unlocked = { locked: false, boxPans: false, viewportRows: 25 } as const
const locked = { locked: true, boxPans: false, viewportRows: 25 } as const
const lockedWithBox = { locked: true, boxPans: true, viewportRows: 25 } as const

describe('the tabs', () => {
  it('are always four, in tab order, the Emerging Hexagram tab among them', () => {
    expect(tabIds).toEqual([
      'casting',
      'transformation',
      'standing',
      'emerging',
    ])
  })

  it('the two Hexagram tabs wrap; the Casting ledger and the Transformation are panned', () => {
    expect(wrapsText('casting')).toBe(false)
    expect(wrapsText('transformation')).toBe(false)
    expect(wrapsText('standing')).toBe(true)
    expect(wrapsText('emerging')).toBe(true)
  })

  it('open on the Casting tab, nothing scrolled or panned', () => {
    expect(openingScreen.active).toBe('casting')
    for (const tab of tabIds)
      expect(openingScreen.positions[tab]).toEqual({ row: 0, column: 0 })
    expect(openingScreen.boxPan).toBe(0)
  })
})

describe('screenMoveFor: keys that always move', () => {
  for (const [name, screen] of [
    ['unlocked', unlocked],
    ['locked', locked],
  ] as const) {
    it(`Escape quits (${name})`, () => {
      expect(screenMoveFor('', key({ escape: true }), screen)).toEqual({
        move: 'quit',
      })
    })

    it(`Ctrl+C interrupts, apart from Escape (${name})`, () => {
      expect(screenMoveFor('c', key({ ctrl: true }), screen)).toEqual({
        move: 'interrupt',
      })
    })
  }

  it('Ctrl with another letter does nothing', () => {
    expect(screenMoveFor('x', key({ ctrl: true }), unlocked)).toBeUndefined()
  })

  it('a bare c does nothing', () => {
    expect(screenMoveFor('c', key(), unlocked)).toBeUndefined()
  })

  it('Escape wins over a key it arrives with', () => {
    expect(screenMoveFor('<', key({ escape: true }), lockedWithBox)).toEqual({
      move: 'quit',
    })
  })
})

describe('screenMoveFor: once unlocked', () => {
  const cases: readonly (readonly [string, string, Key, ScreenMove])[] = [
    ['Tab', '', key({ tab: true }), { move: 'tab', by: 1 }],
    ['Shift+Tab', '', key({ tab: true, shift: true }), { move: 'tab', by: -1 }],
    [']', ']', key(), { move: 'tab', by: 1 }],
    ['[', '[', key(), { move: 'tab', by: -1 }],
    ['1', '1', key(), { move: 'jump', to: 'casting' }],
    ['2', '2', key(), { move: 'jump', to: 'transformation' }],
    ['3', '3', key(), { move: 'jump', to: 'standing' }],
    ['4', '4', key(), { move: 'jump', to: 'emerging' }],
    ['↑', '', key({ upArrow: true }), { move: 'scroll', by: -1 }],
    ['↓', '', key({ downArrow: true }), { move: 'scroll', by: 1 }],
    [
      'Shift+↑',
      '',
      key({ upArrow: true, shift: true }),
      { move: 'scroll', by: -1 },
    ],
    [
      'Shift+↓',
      '',
      key({ downArrow: true, shift: true }),
      { move: 'scroll', by: 1 },
    ],
    ['PgUp', '', key({ pageUp: true }), { move: 'scroll', by: -24 }],
    ['PgDn', '', key({ pageDown: true }), { move: 'scroll', by: 24 }],
    ['g', 'g', key(), { move: 'scroll to', end: 'top' }],
    ['Home', '', key({ home: true }), { move: 'scroll to', end: 'top' }],
    ['G', 'G', key({ shift: true }), { move: 'scroll to', end: 'bottom' }],
    ['End', '', key({ end: true }), { move: 'scroll to', end: 'bottom' }],
    ['<', '<', key(), { move: 'pan', by: -1 }],
    ['>', '>', key(), { move: 'pan', by: 1 }],
  ]
  for (const [name, input, flags, expected] of cases)
    it(`${name} makes ${JSON.stringify(expected)}`, () => {
      expect(screenMoveFor(input, flags, unlocked)).toEqual(expected)
    })

  it('a page on a one-row viewport is still one row', () => {
    const screen = { ...unlocked, viewportRows: 1 }
    expect(screenMoveFor('', key({ pageDown: true }), screen)).toEqual({
      move: 'scroll',
      by: 1,
    })
    expect(screenMoveFor('', key({ pageUp: true }), screen)).toEqual({
      move: 'scroll',
      by: -1,
    })
  })

  it('< and > pan the tab even when a box pans', () => {
    const screen = { ...unlocked, boxPans: true }
    expect(screenMoveFor('<', key(), screen)).toEqual({ move: 'pan', by: -1 })
    expect(screenMoveFor('>', key(), screen)).toEqual({ move: 'pan', by: 1 })
  })

  it('a page is the viewport less one row', () => {
    const screen = { ...unlocked, viewportRows: 10 }
    expect(screenMoveFor('', key({ pageDown: true }), screen)).toEqual({
      move: 'scroll',
      by: 9,
    })
    expect(screenMoveFor('', key({ pageUp: true }), screen)).toEqual({
      move: 'scroll',
      by: -9,
    })
  })

  it('0, 5 and 9 jump nowhere', () => {
    for (const digit of ['0', '5', '9'])
      expect(screenMoveFor(digit, key(), unlocked)).toBeUndefined()
  })

  it('← and → do not pan; < and > do', () => {
    expect(
      screenMoveFor('', key({ leftArrow: true }), unlocked),
    ).toBeUndefined()
    expect(
      screenMoveFor('', key({ rightArrow: true }), unlocked),
    ).toBeUndefined()
  })

  it('Space and Enter are left to the boxes', () => {
    expect(screenMoveFor(' ', key(), unlocked)).toBeUndefined()
    expect(screenMoveFor('\r', key({ return: true }), unlocked)).toBeUndefined()
  })
})

describe('screenMoveFor: while locked', () => {
  it('Tab, Shift+Tab, ] and [ change no tab', () => {
    expect(screenMoveFor('', key({ tab: true }), locked)).toBeUndefined()
    expect(
      screenMoveFor('', key({ tab: true, shift: true }), locked),
    ).toBeUndefined()
    expect(screenMoveFor(']', key(), locked)).toBeUndefined()
    expect(screenMoveFor('[', key(), locked)).toBeUndefined()
  })

  it('the digits jump nowhere', () => {
    for (const digit of ['1', '2', '3', '4'])
      expect(screenMoveFor(digit, key(), locked)).toBeUndefined()
  })

  it('the Casting tab still scrolls by a row, a page, and to either end', () => {
    expect(screenMoveFor('', key({ upArrow: true }), locked)).toEqual({
      move: 'scroll',
      by: -1,
    })
    expect(screenMoveFor('', key({ downArrow: true }), locked)).toEqual({
      move: 'scroll',
      by: 1,
    })
    expect(screenMoveFor('', key({ pageDown: true }), locked)).toEqual({
      move: 'scroll',
      by: 24,
    })
    expect(screenMoveFor('g', key(), locked)).toEqual({
      move: 'scroll to',
      end: 'top',
    })
    expect(screenMoveFor('G', key({ shift: true }), locked)).toEqual({
      move: 'scroll to',
      end: 'bottom',
    })
  })

  it('Shift+↑ and Shift+↓ scroll the Casting tab by a row, as ↑ and ↓ do', () => {
    expect(
      screenMoveFor('', key({ upArrow: true, shift: true }), locked),
    ).toEqual({ move: 'scroll', by: -1 })
    expect(
      screenMoveFor('', key({ downArrow: true, shift: true }), locked),
    ).toEqual({ move: 'scroll', by: 1 })
  })

  it('< and > pan the box below the tabs when it pans', () => {
    expect(screenMoveFor('<', key(), lockedWithBox)).toEqual({
      move: 'pan box',
      by: -1,
    })
    expect(screenMoveFor('>', key(), lockedWithBox)).toEqual({
      move: 'pan box',
      by: 1,
    })
  })

  it('< and > do nothing when no box pans', () => {
    expect(screenMoveFor('<', key(), locked)).toBeUndefined()
    expect(screenMoveFor('>', key(), locked)).toBeUndefined()
  })

  it('Space is left to the playback box', () => {
    expect(screenMoveFor(' ', key(), lockedWithBox)).toBeUndefined()
  })
})

/** A tab 100 rows by 200 columns seen through 20 rows by 80 columns. */
const extent: TabExtent = {
  rows: 100,
  columns: 200,
  viewportRows: 20,
  viewportColumns: 80,
  boxOverflow: 0,
}

function at(
  active: ScreenState['active'],
  position: { readonly row: number; readonly column: number },
): ScreenState {
  return {
    ...openingScreen,
    active,
    positions: { ...openingScreen.positions, [active]: position },
  }
}

describe('moved: tabs', () => {
  it('Tab steps to the next tab and Shift+Tab back', () => {
    const next = moved(openingScreen, { move: 'tab', by: 1 }, extent)
    expect(next.active).toBe('transformation')
    expect(moved(next, { move: 'tab', by: -1 }, extent).active).toBe('casting')
  })

  it('stepping wraps around both ends, as today', () => {
    expect(moved(openingScreen, { move: 'tab', by: -1 }, extent).active).toBe(
      'emerging',
    )
    const last = { ...openingScreen, active: 'emerging' } as const
    expect(moved(last, { move: 'tab', by: 1 }, extent).active).toBe('casting')
  })

  it('a jump goes straight to its tab', () => {
    for (const tab of tabIds)
      expect(
        moved(openingScreen, { move: 'jump', to: tab }, extent).active,
      ).toBe(tab)
  })

  it('each tab keeps its own scroll and pan when another is shown', () => {
    const scrolled = at('standing', { row: 7, column: 3 })
    const away = moved(scrolled, { move: 'jump', to: 'emerging' }, extent)
    expect(away.positions.standing).toEqual({ row: 7, column: 3 })
    expect(away.positions.emerging).toEqual({ row: 0, column: 0 })
    const back = moved(away, { move: 'jump', to: 'standing' }, extent)
    expect(back.positions.standing).toEqual({ row: 7, column: 3 })
  })
})

describe('moved: scroll and pan', () => {
  it('scrolls the active tab only', () => {
    const state = at('standing', { row: 0, column: 0 })
    const next = moved(state, { move: 'scroll', by: 1 }, extent)
    expect(next.positions.standing).toEqual({ row: 1, column: 0 })
    for (const tab of ['casting', 'transformation', 'emerging'] as const)
      expect(next.positions[tab]).toEqual({ row: 0, column: 0 })
  })

  it('never scrolls above the top', () => {
    const next = moved(openingScreen, { move: 'scroll', by: -5 }, extent)
    expect(next.positions.casting.row).toBe(0)
  })

  it('never scrolls past the last full viewport', () => {
    const state = at('casting', { row: 75, column: 0 })
    const next = moved(state, { move: 'scroll', by: 24 }, extent)
    expect(next.positions.casting.row).toBe(80)
  })

  it('scrolls to the top and to the bottom', () => {
    const state = at('casting', { row: 40, column: 5 })
    expect(
      moved(state, { move: 'scroll to', end: 'top' }, extent).positions.casting,
    ).toEqual({ row: 0, column: 5 })
    expect(
      moved(state, { move: 'scroll to', end: 'bottom' }, extent).positions
        .casting,
    ).toEqual({ row: 80, column: 5 })
  })

  it('a tab that fits does not scroll', () => {
    const fits = { ...extent, rows: 12 }
    expect(
      moved(openingScreen, { move: 'scroll', by: 1 }, fits).positions.casting,
    ).toEqual({ row: 0, column: 0 })
    expect(
      moved(openingScreen, { move: 'scroll to', end: 'bottom' }, fits).positions
        .casting,
    ).toEqual({ row: 0, column: 0 })
  })

  it('pans by a column, within 0 and the widest row less the viewport', () => {
    const right = moved(openingScreen, { move: 'pan', by: 1 }, extent)
    expect(right.positions.casting).toEqual({ row: 0, column: 1 })
    expect(
      moved(openingScreen, { move: 'pan', by: -1 }, extent).positions.casting,
    ).toEqual({ row: 0, column: 0 })
    const edge = at('casting', { row: 0, column: 120 })
    expect(
      moved(edge, { move: 'pan', by: 1 }, extent).positions.casting.column,
    ).toBe(120)
  })

  it('a tab as narrow as its viewport does not pan', () => {
    const narrow = { ...extent, columns: 80 }
    expect(
      moved(openingScreen, { move: 'pan', by: 1 }, narrow).positions.casting,
    ).toEqual({ row: 0, column: 0 })
  })

  it('a position past a smaller extent is clamped first, then moved', () => {
    const state = at('standing', { row: 70, column: 0 })
    const taller = { ...extent, viewportRows: 60 }
    const next = moved(state, { move: 'scroll', by: -1 }, taller)
    expect(next.positions.standing.row).toBe(39)
  })

  it('a smaller extent, as after a resize, clamps the position a move leaves', () => {
    const state = at('standing', { row: 70, column: 100 })
    const taller = { ...extent, viewportRows: 60, viewportColumns: 150 }
    const next = moved(state, { move: 'scroll', by: 1 }, taller)
    expect(next.positions.standing).toEqual({ row: 40, column: 50 })
  })
})

describe('moved: the box below the tabs', () => {
  const box = { ...extent, boxOverflow: 3 }

  it('pans within 0 and its overflow', () => {
    let state = openingScreen
    for (let step = 0; step < 5; step += 1)
      state = moved(state, { move: 'pan box', by: 1 }, box)
    expect(state.boxPan).toBe(3)
    expect(moved(openingScreen, { move: 'pan box', by: -1 }, box).boxPan).toBe(
      0,
    )
  })

  it('does not pan a box that fits', () => {
    expect(
      moved(openingScreen, { move: 'pan box', by: 1 }, extent).boxPan,
    ).toBe(0)
  })

  it('leaves the tabs alone', () => {
    const next = moved(openingScreen, { move: 'pan box', by: 1 }, box)
    expect(next.positions).toEqual(openingScreen.positions)
    expect(next.active).toBe('casting')
  })
})

describe('moved: quitting', () => {
  it('quit and interrupt change nothing here', () => {
    const state = at('standing', { row: 4, column: 2 })
    expect(moved(state, { move: 'quit' }, extent)).toEqual(state)
    expect(moved(state, { move: 'interrupt' }, extent)).toEqual(state)
  })
})

describe('following: the Casting tab keeps the Line in view', () => {
  // The ledger as the Casting plays back: 31 rows; rows below are in the
  // Casting tab's text, from its first.
  const ledger: TabExtent = {
    rows: 31,
    columns: 111,
    viewportRows: 8,
    viewportColumns: 97,
    boxOverflow: 0,
  }

  it('seats the row one row above the viewport bottom', () => {
    const next = following(openingScreen, 20, ledger)
    expect(next.positions.casting.row).toBe(20 - (8 - 2))
  })

  it('pins a row near the end to the bottom', () => {
    const next = following(openingScreen, 30, ledger)
    expect(next.positions.casting.row).toBe(31 - 8)
  })

  it('clamps a row near the top to the top', () => {
    const next = following(openingScreen, 3, ledger)
    expect(next.positions.casting.row).toBe(0)
  })

  it('keeps the row in view on a one-row viewport', () => {
    const tiny = { ...ledger, viewportRows: 1 }
    expect(following(openingScreen, 20, tiny).positions.casting.row).toBe(20)
  })

  it('moves only the Casting tab and leaves its pan', () => {
    const state = at('casting', { row: 0, column: 4 })
    const next = following(state, 20, ledger)
    expect(next.positions.casting.column).toBe(4)
    for (const tab of ['transformation', 'standing', 'emerging'] as const)
      expect(next.positions[tab]).toEqual(state.positions[tab])
    expect(next.active).toBe('casting')
  })
})
