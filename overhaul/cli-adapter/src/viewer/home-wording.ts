import type { HomeItem } from '#src/viewer/home-flow.js'
import { transcriptionMinimumRows } from '#src/viewer/transcription-rows.js'

/*
 * Every string `hexagram`'s Home draws (CLI manual, section 6.2): its
 * title, the identity block, the menu, its key line and its one note.
 * Each says whether it is today's, edited to the glossary's terms, or
 * new. What each item opens draws its own command's strings,
 * unchanged.
 *
 * Nothing here relies on colour alone (ADR-0010): the focused item is
 * marked by text.
 */

/** The title, on the screen's first row. Today's. */
export const homeTitle = 'hexagram'

/**
 * The identity block's rows of text, as today's draws them: the
 * product's name and tagline as ADR-0014 writes them, spaced with
 * ideographic spaces (U+3000) as a matter of layout, then the divider and
 * the English tagline. The wordmark sits between the divider and the
 * English tagline.
 */
export const homeIdentity = {
  seal: '易　筮　占',
  motto: '黑窗問易　受命終端',
  divider: '──── ◇ ────',
  tagline: 'Yijing Yarrow Oracle in your terminal',
} as const

/** The block-letter `HEXAGRAM` wordmark, its rows all one width. Today's. */
export const homeWordmark: readonly string[] = [
  '▗▖ ▗▖▗▄▄▄▖▗▖  ▗▖ ▗▄▖  ▗▄▄▖▗▄▄▖  ▗▄▖ ▗▖  ▗▖',
  '▐▌ ▐▌▐▌    ▝▚▞▘ ▐▌ ▐▌▐▌   ▐▌ ▐▌▐▌ ▐▌▐▛▚▞▜▌',
  '▐▛▀▜▌▐▛▀▀▘  ▐▌  ▐▛▀▜▌▐▌▝▜▌▐▛▀▚▖▐▛▀▜▌▐▌  ▐▌',
  '▐▌ ▐▌▐▙▄▄▖▗▞▘▝▚▖▐▌ ▐▌▝▚▄▞▘▐▌ ▐▌▐▌ ▐▌▐▌  ▐▌',
]

/**
 * Each menu item's label, one line, in the glossary's terms (CLI manual,
 * section 6.2: casting with each Division Method, recording, browsing and
 * the Playground). Today's menu reads `New interactive consultation`,
 * `New random consultation`, `New manual consultation`, `Browse history`
 * and `Playground`, and has no Record item.
 */
export const homeItemLabels: Readonly<Record<HomeItem, string>> = {
  virtual: 'Cast a Consultation · Virtual Division',
  automatic: 'Cast a Consultation · Automatic Division',
  physical: 'Cast a Consultation · Physical Division',
  record: 'Record a Consultation',
  browse: 'Browse the Journal',
  explore: 'Explore a Transformation',
}

/**
 * What marks the focused item, before its label; the others take two
 * spaces. Today's.
 */
export const homeFocusMarker = '› '

/** The key line, over the bottom line. Today's, its leading space kept. */
export const homeKeyHints = ' ↑/↓ nav · Enter select · Esc quit'

/**
 * The footer's bottom line, blank but for this note until the next key,
 * when Physical Division is chosen on a terminal under 34 rows:
 * `hexagram-manual` refuses to start there (CLI manual, section
 * 6.5), and Home stays on its menu rather than end. New: today opens the
 * manual flow at any height.
 */
export function tooShortForPhysical(rows: number): string {
  return `Physical Division needs a terminal at least ${String(transcriptionMinimumRows)} rows tall; yours is ${String(rows)}.`
}
