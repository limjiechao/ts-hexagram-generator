import type { CompleteCasting } from '@hexagram/oracle/casting'

import type { Palette } from '#src/readout/palette.js'

/*
 * The Casting tab while Automatic Division plays back (CLI manual, section
 * 6.3): the ledger fills Round by Round, Line 1's first Round first, at the
 * bottom of the ledger, since the ledger runs from Line 6 down to Line 1.
 * Its title, Division Method line, headings and column widths are the
 * finished Readout's, so nothing moves when the Readout replaces it.
 */

/**
 * The Casting tab's text before the Readout is built: while the Query is
 * typed (no Casting yet, every Round to come), and while the Casting plays
 * back (`roundsShown` of its eighteen Rounds shown). A Round still to come
 * keeps its row, with `·` in every cell, as today's ledger does; a Line's
 * Line Value shows once its third Round is shown. Without a Casting there
 * is no Division Method line's value yet, so the line reads as Automatic,
 * the only Division Method this tab plays back.
 */
export function castingPlaybackSection(
  casting: CompleteCasting | undefined,
  roundsShown: number,
  palette: Palette,
): string {
  throw new Error('not built', { cause: { casting, roundsShown, palette } })
}

/**
 * The row of `castingPlaybackSection`'s text, from its first, that the
 * Casting tab keeps in view: the first Round of the last Line completed,
 * or of Line 1 before any is, so a Line stays on screen through its third
 * Round.
 */
export function playbackFollowRow(roundsShown: number): number {
  throw new Error('not built', { cause: { roundsShown } })
}
