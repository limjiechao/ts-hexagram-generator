import type { Key } from 'ink'

import type { InkSections } from '#src/readout/ink-sections.js'

/*
 * The full-screen Readout's state, pure: its four tabs, each tab's scroll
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
 * Whether a tab's text wraps at the wrap width: the two Hexagram tabs'
 * prose does; the Casting ledger and the Transformation's side-by-side
 * Figures never wrap and are panned instead (CLI manual, section 2).
 */
export function wrapsText(tab: TabId): boolean {
  throw new Error('not built', { cause: { tab } })
}

/**
 * What the screen shows in its tabs. While the Casting plays back, only the
 * Casting tab has text and the tab bar is locked to it; once the Readout is
 * built, all four have the Ink sections' text.
 */
export type ScreenSections =
  | { readonly locked: true; readonly casting: string }
  | { readonly locked: false; readonly sections: InkSections }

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
 * `Shift+Tab`, `]` and `[`, and the digits 1 to 4 change tab, `↑`, `↓`,
 * `PgUp`, `PgDn`, `g`, `G`, `Home` and `End` scroll by a row, by a
 * viewport less one row, or to an end, and `<` and `>` pan by a column.
 */
export function screenMoveFor(
  input: string,
  key: Key,
  screen: {
    readonly locked: boolean
    readonly boxPans: boolean
    readonly viewportRows: number
  },
): ScreenMove | undefined {
  throw new Error('not built', { cause: { input, key, screen } })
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
 * The state after a move, clamped to the extent. `quit` and `interrupt`
 * change nothing here.
 */
export function moved(
  state: ScreenState,
  move: ScreenMove,
  extent: TabExtent,
): ScreenState {
  throw new Error('not built', { cause: { state, move, extent } })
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
  throw new Error('not built', { cause: { state, row, extent } })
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
