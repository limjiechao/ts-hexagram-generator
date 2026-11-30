import type { HomeItem } from '#src/viewer/home-flow.js'
import { transcriptionMinimumRows } from '#src/viewer/transcription-rows.js'

/*
 * Every string `hexagram`'s Home draws (CLI manual, section 6.2): the
 * banner's identity lines, the menu, its key hints and its notes. Each
 * says whether it is today's, edited to the glossary's terms, or new.
 * What each item opens draws its own command's strings, unchanged.
 *
 * The identity lines are ADR-0014's fixed identity, as written there:
 * new surfaces align to it and coin no competing name. The banner's
 * animated Figure carries no text but its Line Values and their marks;
 * how it moves is the banner's own.
 *
 * Nothing here relies on colour alone (ADR-0010): the focused item is
 * marked by text.
 */

/**
 * The banner's identity lines, above the animated Figure: the product's
 * Chinese name, its Chinese tagline and its English name, each as
 * ADR-0014 writes it. Today's draws `易　筮　占` spaced, the tagline as
 * `黑窗問易　受命終端`, a divider, a block-letter `HEXAGRAM` wordmark,
 * and `Yijing Yarrow Oracle in your terminal`; the wordmark names the
 * command, not the product, so it is not carried over.
 */
export const homeIdentity = {
  name: '易筮占',
  tagline: '黑窗問易，受命終端',
  englishName: 'Yijing Yarrow Oracle',
} as const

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
 * The footer's bottom line while an item is focused: what it does, in one
 * sentence, so the labels stay short. New.
 */
export const homeItemNotes: Readonly<Record<HomeItem, string>> = {
  virtual: 'Divide the stalks on screen, Round by Round.',
  automatic: 'The machine divides the stalks.',
  physical: 'Divide real stalks and transcribe each Round.',
  record: 'Keep a Consultation divined elsewhere, from its Transformation.',
  browse: 'Open or delete the Consultations kept in the Journal.',
  explore: 'Set any Transformation and read it; nothing is kept.',
}

/** The footer's key hints on the menu. Today's reads ` ↑/↓ nav · Enter select · Esc quit`. */
export const homeKeyHints = '↑↓ move · Enter choose · Esc quit'

/**
 * The footer's bottom line, in place of the focused item's note until
 * the next key, when Physical Division is chosen on a terminal under 32
 * rows: `hexagram-manual` refuses to start there (CLI manual, section
 * 6.5), and Home stays on its menu rather than end. New: today opens the
 * manual flow at any height.
 */
export function tooShortForPhysical(rows: number): string {
  return `Physical Division needs a terminal at least ${String(transcriptionMinimumRows)} rows tall; yours is ${String(rows)}.`
}
