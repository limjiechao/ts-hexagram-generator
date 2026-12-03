import type { Key } from 'ink'

import type {
  ExploredSections,
  InkSections,
} from '#src/readout/ink-sections.js'

/*
 * The full-screen Readout's state, pure: its four tabs, or a
 * Transformation explored's three, each tab's scroll
 * and pan, the keys that move them, and the footer's content (CLI manual,
 * section 6.1; ADR-0009). The Readout screen holds one `ScreenState` and
 * draws it; nothing here reads the terminal or a clock, so every move is
 * checked without mounting Ink (ADR-0012).
 */

/** The four tabs, in tab order: the Emerging Hexagram tab is always present. */
export const tabIds = [
  'casting',
  'transformation',
  'standing',
  'emerging',
] as const

export type TabId = (typeof tabIds)[number]

/**
 * The tabs of a Transformation explored in the Playground, in tab order:
 * nothing is cast, so there is no Casting tab (CLI manual, section 5).
 */
export const exploredTabIds = [
  'transformation',
  'standing',
  'emerging',
] as const

/** A Readout's tabs, in tab order, the digit that jumps to each its place. */
export type Tabs = typeof tabIds | typeof exploredTabIds

/** The tabs the sections have: three for a Transformation explored, else four. */
export function tabsOf(sections: ScreenSections): Tabs {
  return 'explored' in sections ? exploredTabIds : tabIds
}

/**
 * Whether a tab's text wraps at the wrap width: the two Hexagram tabs'
 * prose does; the Casting ledger and the Transformation's side-by-side
 * Figures never wrap and are panned instead (CLI manual, section 2).
 */
export function wrapsText(tab: TabId): boolean {
  return tab === 'standing' || tab === 'emerging'
}

/**
 * What the screen shows in its tabs. While the Casting plays back, only the
 * Casting tab has text and the tab bar is locked to it; once the Readout is
 * built, all four have the Ink sections' text. A Transformation explored
 * has its three tabs only, never locked.
 */
export type ScreenSections =
  | { readonly locked: true; readonly casting: string }
  | { readonly locked: false; readonly sections: InkSections }
  | { readonly locked: false; readonly explored: ExploredSections }

/** Where one tab is scrolled to and panned to, both from 0. */
export interface TabPosition {
  readonly row: number
  readonly column: number
}

/**
 * The screen's state: the active tab, each tab's position, and the pan of
 * the box below the tabs (the settling slider), which a new Round resets.
 */
export interface ScreenState {
  readonly active: TabId
  readonly positions: Readonly<Record<TabId, TabPosition>>
  readonly boxPan: number
}

/**
 * The screen as it opens on `tabs`: on `first`, else their first tab,
 * nothing scrolled or panned.
 */
export function openingScreenOf(
  tabs: Tabs,
  first: TabId = tabs[0],
): ScreenState {
  return { ...openingScreen, active: first }
}

/** The screen as it opens: the Casting tab, nothing scrolled or panned. */
export const openingScreen: ScreenState = {
  active: 'casting',
  positions: {
    casting: { row: 0, column: 0 },
    transformation: { row: 0, column: 0 },
    standing: { row: 0, column: 0 },
    emerging: { row: 0, column: 0 },
  },
  boxPan: 0,
}

/**
 * What a key asks of the screen. `quit` is `Escape`, and `interrupt` is
 * `Ctrl+C`; the Viewer decides whether either needs a confirmation first.
 */
export type ScreenMove =
  | { readonly move: 'tab'; readonly by: 1 | -1 }
  | { readonly move: 'jump'; readonly to: TabId }
  | { readonly move: 'scroll'; readonly by: number }
  | { readonly move: 'scroll to'; readonly end: 'top' | 'bottom' }
  | { readonly move: 'pan'; readonly by: 1 | -1 }
  | { readonly move: 'pan box'; readonly by: 1 | -1 }
  | { readonly move: 'quit' }
  | { readonly move: 'interrupt' }

/**
 * The move a key makes, or undefined for a key the screen leaves alone
 * (one the Query box or the playback box may take instead). `Escape` and
 * `Ctrl+C` always move. While `locked`, only scrolling the Casting tab,
 * and `<` and `>` on a box that pans, move; once unlocked, `Tab` and
 * `Shift+Tab`, `]` and `[`, and the digits 1 to 4, or 1 to 3 for a
 * Transformation explored, change tab, `↑`, `↓`, `PgUp`, `PgDn`, `g`, `G`,
 * `Home` and `End` scroll by a row, by a viewport less one row, or to an
 * end, and `<` and `>` pan by a column. `Shift+↑` and `Shift+↓` scroll
 * nothing: the Playground chooses a Line with them. `tabs` are the four
 * unless given.
 */
export function screenMoveFor(
  input: string,
  key: Key,
  screen: {
    readonly tabs?: Tabs
    readonly locked: boolean
    readonly boxPans: boolean
    readonly viewportRows: number
  },
): ScreenMove | undefined {
  if (key.escape) return { move: 'quit' }
  if (key.ctrl && input === 'c') return { move: 'interrupt' }
  if (key.ctrl || key.meta) return undefined
  const scroll = scrollMoveFor(input, key, screen.viewportRows)
  if (scroll !== undefined) return scroll
  if (input === '<' || input === '>') {
    const by = input === '<' ? -1 : 1
    if (!screen.locked) return { move: 'pan', by }
    return screen.boxPans ? { move: 'pan box', by } : undefined
  }
  if (screen.locked) return undefined
  if (key.tab) return { move: 'tab', by: key.shift ? -1 : 1 }
  if (input === ']') return { move: 'tab', by: 1 }
  if (input === '[') return { move: 'tab', by: -1 }
  const digit = Number(input)
  const jumpedTo =
    input.length === 1 && digit >= 1
      ? (screen.tabs ?? tabIds)[digit - 1]
      : undefined
  return jumpedTo === undefined ? undefined : { move: 'jump', to: jumpedTo }
}

function scrollMoveFor(
  input: string,
  key: Key,
  viewportRows: number,
): ScreenMove | undefined {
  // A page keeps one row of the last view in sight, and moves at least
  // one row on the smallest viewport.
  const page = Math.max(1, viewportRows - 1)
  if (key.upArrow) return key.shift ? undefined : { move: 'scroll', by: -1 }
  if (key.downArrow) return key.shift ? undefined : { move: 'scroll', by: 1 }
  if (key.pageUp) return { move: 'scroll', by: -page }
  if (key.pageDown) return { move: 'scroll', by: page }
  if (key.home || input === 'g') return { move: 'scroll to', end: 'top' }
  if (key.end || input === 'G') return { move: 'scroll to', end: 'bottom' }
  return undefined
}

/**
 * The size of what the active tab shows: its rows after wrapping, the
 * widest row's columns, and the room it has. A move clamps within them,
 * so a resize never leaves a tab scrolled past its end.
 */
export interface TabExtent {
  readonly rows: number
  readonly columns: number
  readonly viewportRows: number
  readonly viewportColumns: number
  /** How far the box below the tabs can pan; 0 when it fits. */
  readonly boxOverflow: number
}

/**
 * The state after a move, clamped to the extent, `tab` moving through
 * `tabs`, the four unless given, wrapping. `quit` and `interrupt` change
 * nothing here.
 */
export function moved(
  state: ScreenState,
  move: ScreenMove,
  extent: TabExtent,
  tabs: Tabs = tabIds,
): ScreenState {
  switch (move.move) {
    case 'tab': {
      const order: readonly TabId[] = tabs
      const index = order.indexOf(state.active) + move.by + order.length
      return { ...state, active: order[index % order.length] ?? tabs[0] }
    }
    case 'jump':
      return { ...state, active: move.to }
    case 'scroll': {
      const at = clamped(state.positions[state.active], extent)
      const next = { ...at, row: at.row + move.by }
      return withPosition(state, state.active, clamped(next, extent))
    }
    case 'scroll to': {
      const at = state.positions[state.active]
      const row = move.end === 'top' ? 0 : extent.rows
      return withPosition(state, state.active, clamped({ ...at, row }, extent))
    }
    case 'pan': {
      const at = clamped(state.positions[state.active], extent)
      const next = { ...at, column: at.column + move.by }
      return withPosition(state, state.active, clamped(next, extent))
    }
    case 'pan box':
      return {
        ...state,
        boxPan: clamp(state.boxPan + move.by, 0, extent.boxOverflow),
      }
    case 'quit':
    case 'interrupt':
      return state
  }
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high))
}

function clamped(position: TabPosition, extent: TabExtent): TabPosition {
  return {
    row: clamp(position.row, 0, extent.rows - extent.viewportRows),
    column: clamp(position.column, 0, extent.columns - extent.viewportColumns),
  }
}

function withPosition(
  state: ScreenState,
  tab: TabId,
  position: TabPosition,
): ScreenState {
  return { ...state, positions: { ...state.positions, [tab]: position } }
}

/**
 * Scrolls the Casting tab so that a ledger row stays in view one row above
 * the viewport's bottom, as the Casting plays back Line by Line; it moves
 * only when the row changes, so the user's own scrolling between Lines is
 * kept.
 */
export function following(
  state: ScreenState,
  row: number,
  extent: TabExtent,
): ScreenState {
  // One row of the ledger stays below the followed row, unless the
  // viewport is too short to spare it.
  const fromTop = clamp(extent.viewportRows - 2, 0, extent.viewportRows - 1)
  const position = state.positions.casting
  return withPosition(state, 'casting', {
    ...position,
    row: clamp(row - fromTop, 0, extent.rows - extent.viewportRows),
  })
}

/**
 * The footer's two lines: the key hints, with the scroll and pan status
 * and the wrap chip to their right, cut at the end when too wide; and the
 * bottom line (progress, the keep's state, or the kept file), cut at its
 * start when too wide, so a file's name survives.
 */
export interface FooterContent {
  readonly keyHints: string
  readonly status: readonly string[]
  readonly bottomLine: string
}
