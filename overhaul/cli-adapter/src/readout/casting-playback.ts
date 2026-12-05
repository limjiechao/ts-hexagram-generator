import type { DivisionMethod } from '@hexagram/consultation-journal/division-method'
import type { Casting, CompleteCasting } from '@hexagram/oracle/casting'
import type { LinePosition } from '@hexagram/oracle/line-position'
import { ledgerOf, partialLedgerOf } from '@hexagram/presentation/ledger'

import type { LedgerRow, RoundToCome } from '#src/readout/ledger-grid.js'
import type { Palette } from '#src/readout/palette.js'
import { ledgerSection } from '#src/readout/readout-sections.js'

/*
 * The Casting tab while Automatic Division plays back (CLI manual, section
 * 6.3), and while the user makes the Divisions of Virtual or Physical
 * Division (sections 6.4 and 6.5): the ledger fills Round by Round, Line
 * 1's first Round first, at the bottom of the ledger, since the ledger
 * runs from Line 6 down to Line 1. Its title, Division Method line,
 * headings and column widths are the finished Readout's, so nothing moves
 * when the Readout replaces it.
 */

/**
 * The Casting tab's text before the Readout is built: while the Query is
 * typed (no Casting yet, every Round to come), and while the Casting plays
 * back (`roundsShown` of its eighteen Rounds shown). A Round still to come
 * keeps its row, with `·` in every cell, as today's ledger does; a Line's
 * Line Value shows once its third Round is shown. Without a Casting there
 * is no Division Method line's value yet, so the line reads as Automatic,
 * the Division Method this tab plays back; the tab of a Casting the user
 * makes is `dividingSection`'s.
 */
export function castingPlaybackSection(
  casting: CompleteCasting | undefined,
  roundsShown: number,
  palette: Palette,
): string {
  const rows: readonly LedgerRow[] = (
    casting ? ledgerOf(casting) : roundsToCome
  ).map((row) =>
    roundIndexOf(row) < roundsShown
      ? row
      : { toCome: true, line: row.line, round: row.round },
  )
  return ledgerSection('automatic', rows, palette)
}

/** Every Round as still to come, in the ledger's order. */
const roundsToCome: readonly RoundToCome[] = (
  [6, 5, 4, 3, 2, 1] as const
).flatMap((line: LinePosition) =>
  ([3, 2, 1] as const).map(
    (round): RoundToCome => ({ toCome: true, line, round }),
  ),
)

/** A Round's place in the Casting, 0 being Line 1's first. */
const roundIndexOf = ({ line, round }: LedgerRow): number =>
  (line - 1) * 3 + round - 1

/**
 * The rows of `castingPlaybackSection`'s text above Line 6's third Round:
 * the title, a blank row, the Division Method line, a blank row, the
 * banner, the two heading rows and the rule.
 */
const headRows = 8

/** The ledger's rows for a Line: its three Rounds and the rule below. */
const rowsPerLine = 4

/**
 * The row of `castingPlaybackSection`'s text, from its first, that the
 * Casting tab keeps in view: the first Round of the last Line completed,
 * or of Line 1 before any is, so a Line stays on screen through its third
 * Round.
 */
export function playbackFollowRow(roundsShown: number): number {
  const followed = Math.max(1, Math.floor(roundsShown / 3))
  // A Line's first Round is its third row, below its third and second.
  return headRows + (6 - followed) * rowsPerLine + 2
}

/**
 * The Rounds counted while the user makes a Casting's Divisions (CLI
 * manual, sections 6.4 and 6.5): a Round counts once its Pick has been
 * shown, so while the Pick, or the resolved Round, is still `showing`,
 * the Round just taken is not counted yet. The progress line, the ledger
 * and the Casting tab's follow all read this one count, so they move
 * together, as the legacy app's did.
 */
export function roundsCounted(taken: number, showing: boolean): number {
  return showing ? taken - 1 : taken
}

/**
 * The Casting tab's text while the user makes a Casting's Divisions, by
 * Virtual or Physical Division (CLI manual, sections 6.4 and 6.5): the
 * first `counted` Rounds of the Casting shown, Line 1's first at the
 * bottom, every other still to come with `·` in each cell, a Line's Line
 * Value once its third Round is counted, and the Division Method line
 * reading `divisionMethod`, with the finished Readout's widths, as
 * `castingPlaybackSection` draws Automatic Division's. Without a Casting,
 * at the Query box, every Round is to come. The Casting tab follows
 * `playbackFollowRow` of the Rounds counted.
 *
 * The ledger of a partial Casting, its Line Values included, comes from
 * `@hexagram/presentation`'s `partialLedgerOf`.
 */
export function dividingSection(
  divisionMethod: DivisionMethod,
  casting: Casting | undefined,
  counted: number,
  palette: Palette,
): string {
  const taken = casting ? partialLedgerOf(casting) : []
  const rows: readonly LedgerRow[] = roundsToCome.map(
    (toCome) =>
      taken.find(
        (row) =>
          roundIndexOf(row) === roundIndexOf(toCome) &&
          roundIndexOf(row) < counted,
      ) ?? toCome,
  )
  return ledgerSection(divisionMethod, rows, palette)
}

/**
 * `dividingSection` reading Virtual, by its earlier name, every Round of
 * the Casting counted.
 */
export function virtualDividingSection(
  casting: Casting | undefined,
  palette: Palette,
): string {
  return dividingSection('virtual', casting, roundsToCome.length, palette)
}
