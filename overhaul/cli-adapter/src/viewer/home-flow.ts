import { transcriptionMinimumRows } from '#src/viewer/transcription-rows.js'

/*
 * `hexagram`'s Home as a pure state machine (ADR-0009): a banner over a
 * menu leading to the other commands (CLI manual, section 6.2). It calls
 * no port and reads no clock; the screen feeds it events, and the run
 * opens what is chosen. It is not a Viewer: no casting runs in it
 * (CONTEXT.md, Viewer).
 *
 * In order:
 *
 * 1. It opens with the first item focused, or, coming back from an item,
 *    with that item focused.
 * 2. `↑` and `↓` move, wrapping at the ends, as the browse list's do.
 * 3. `Enter` chooses the focused item, and Home ends with it, so the run
 *    can take the menu down and open the item. Physical Division on a
 *    terminal under 32 rows is not chosen: the `tooShortForPhysical` note
 *    shows instead, until the next key, and Home stays.
 * 4. `Escape` or `Ctrl+C` quits at once, with no confirmation, since
 *    nothing is lost on the menu; a `SIGINT` from outside is treated
 *    alike.
 */

/** The menu's items, in the order `homeItems` lists them. */
export type HomeItem =
  | 'virtual'
  | 'automatic'
  | 'physical'
  | 'record'
  | 'browse'
  | 'explore'

/**
 * The items in menu order: casting with each Division Method, as today's
 * menu orders them, Virtual first and focused; then Record a
 * Consultation, which today's menu lacks, before browsing, since both
 * reach the form (CLI manual, section 6.8); then the Playground.
 */
export const homeItems: readonly HomeItem[] = [
  'virtual',
  'automatic',
  'physical',
  'record',
  'browse',
  'explore',
]

export interface HomeState {
  readonly focus: HomeItem
  /** Physical Division was refused on a short terminal, until the next key. */
  readonly note:
    | { readonly note: 'too short'; readonly rows: number }
    | undefined
}

export type HomeEvent =
  | { readonly event: 'moved'; readonly by: 1 | -1 }
  /**
   * `Enter`, with the terminal's height as it is now, which decides
   * whether Physical Division can be chosen.
   */
  | { readonly event: 'chosen'; readonly rows: number }

/** How the menu ends; the run then takes it down. */
export type HomeEnding =
  /** An item was chosen; the run opens it, then shows the menu again. */
  | { readonly ending: 'chosen'; readonly item: HomeItem }
  /** Quit, by `Escape`, `Ctrl+C` or a `SIGINT`. */
  | { readonly ending: 'quit' }
  /** An error that is no port's failure, thrown once the terminal is restored. */
  | { readonly ending: 'threw'; readonly error: unknown }

/** The menu as it opens: `focus` focused, the first item when not given, no note. */
export function openingHome(focus?: HomeItem): HomeState {
  return { focus: focus ?? 'virtual', note: undefined }
}

/**
 * The state after an event, or the ending it makes. Any event clears the
 * note.
 */
export function nextHomeState(
  state: HomeState,
  event: HomeEvent,
): HomeState | Extract<HomeEnding, { readonly ending: 'chosen' }> {
  if (event.event === 'moved') {
    const at = homeItems.indexOf(state.focus) + event.by + homeItems.length
    return {
      focus: homeItems[at % homeItems.length] ?? state.focus,
      note: undefined,
    }
  }
  // `hexagram-manual` refuses to start under `transcriptionMinimumRows`
  // (CLI manual, section 6.5), so Home stays and says why.
  if (state.focus === 'physical' && event.rows < transcriptionMinimumRows)
    return { focus: state.focus, note: { note: 'too short', rows: event.rows } }
  return { ending: 'chosen', item: state.focus }
}
