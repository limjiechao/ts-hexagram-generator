import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import { movingLineMarks } from '@hexagram/presentation/moving-line-marks'
import type { FigureLine, HexagramFigure } from '@hexagram/presentation/readout'
import type { TrigramName } from '@hexagram/scripture-catalogue/trigram-name'

import type { Palette } from '#src/readout/palette.js'
import { textWidth } from '#src/readout/text-width.js'

/*
 * A Hexagram's Figure drawn as monospace rows (ADR-0022), Line 6 at the top.
 * A Moving Line's glyph carries its mark whether or not colour is on, so
 * the meaning survives `NO_COLOR` (ADR-0010).
 */

const lineGlyphs: Readonly<Record<LineValue, string>> = {
  6: `━━━ ${movingLineMarks[6]} ━━━`,
  7: '━━━━━━━━━',
  8: '━━━   ━━━',
  9: `━━━━${movingLineMarks[9]}━━━━`,
}

/** A Line's glyph, a Moving Line's carrying its mark: Home's banner draws them too. */
export const lineGlyph = (value: LineValue): string => lineGlyphs[value]

const positionLabels: Readonly<Record<LinePosition, string>> = {
  1: '（初, 1st）',
  2: '（二, 2nd）',
  3: '（三, 3rd）',
  4: '（四, 4th）',
  5: '（五, 5th）',
  6: '（上, 6th）',
}

/** How wide a Transformation tab Line row's Standing cell is, its indent included. */
export const standingLineWidth: number = textWidth(
  `  7  ${lineGlyphs[7]}  ${positionLabels[1]}`,
)

/** A Line's colour: a Moving Line's stands out. */
export const lineColour = (line: FigureLine, palette: Palette): string =>
  line.change === 'moving' ? palette.moving : palette.emphasis

/** The Lines top-down, as they are drawn. */
const topDown = (figure: {
  readonly lines: readonly FigureLine[]
}): readonly FigureLine[] => figure.lines.toReversed()

/**
 * The Transformation tab's Line rows: each Line of the Standing Hexagram
 * beside the Line it becomes in the Emerging Hexagram, an arrow joining a
 * Moving Line to its Changed Line, the Emerging cell starting at
 * `emergingColumn`. Only the Figures' Lines are read, so the Playground
 * draws them before a Readout is built.
 */
export function transformationRows(
  standing: { readonly lines: readonly FigureLine[] },
  emerging: { readonly lines: readonly FigureLine[] },
  palette: Palette,
  emergingColumn: number,
): readonly string[] {
  // The arrow, or the blank in its place, runs to the Emerging column.
  const reach = emergingColumn - standingLineWidth
  const movingArrow = `${'─'.repeat(reach - 2)}▶ `
  const staticGap = ' '.repeat(reach)
  const half = (line: FigureLine): string => {
    const colour = lineColour(line, palette)
    return (
      `${colour}${String(line.value)}${palette.reset}` +
      `  ${colour}${lineGlyphs[line.value]}${palette.reset}` +
      `  ${positionLabels[line.position]}`
    )
  }
  const becomes = topDown(emerging)
  return topDown(standing).map((line, index) => {
    const changed = becomes[index]
    const gap = line.change === 'moving' ? movingArrow : staticGap
    return `  ${half(line)}${gap}${changed === undefined ? '' : half(changed)}`
  })
}

/** The parts that hold text, joined by a space. */
const nonEmpty = (...parts: readonly string[]): string =>
  parts.filter((part) => part !== '').join(' ')

/** A Trigram's imagery in its first Edition, and in the others joined by " · ". */
const imagery = (
  names: readonly TrigramName[],
): { readonly first: string; readonly others: string } => ({
  first: names[0]?.imagery ?? '',
  others: names
    .slice(1)
    .map((each) => each.imagery)
    .join(' · '),
})

/**
 * A Hexagram tab's diagram rows: each Line, then a brace over each Trigram
 * naming its imagery, the first Edition's on the brace's middle row and the
 * others' below it.
 */
export function diagramRows(
  figure: HexagramFigure,
  palette: Palette,
): readonly string[] {
  const upper = imagery(figure.upperTrigram)
  const lower = imagery(figure.lowerTrigram)
  const braces = [
    '──┐',
    `──┼── ${upper.first}（上卦）`,
    `──┘   ${nonEmpty(upper.others, '(upper trigram)')}`,
    '──┐',
    `──┼── ${lower.first}（下卦）`,
    `──┘   ${nonEmpty(lower.others, '(lower trigram)')}`,
  ]
  return topDown(figure).map(
    (line, index) =>
      `  ${lineColour(line, palette)}${String(line.value)}  ${lineGlyphs[line.value]}  ${palette.reset}` +
      `${positionLabels[line.position]}${braces[index] ?? ''}`,
  )
}
