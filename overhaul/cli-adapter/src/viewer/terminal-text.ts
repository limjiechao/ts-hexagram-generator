import { textWidth } from '#src/readout/text-width.js'

/*
 * The full-screen Readout's text arithmetic over terminal columns: a tab's
 * text cut into rows, wrapped or not, and a row's window of columns as it
 * is panned. Escape codes take no column and ride with the text, so a
 * coloured section scrolls and pans with its colours (ADR-0022, ADR-0010).
 * Only the SGR codes the Readout's palette writes are understood.
 */

// oxlint-disable-next-line no-control-regex
const sgr = /\u001B\[[\d;]*m/gu
const reset = '\u001B[0m'

type Token =
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'char'; readonly text: string; readonly width: number }

function tokens(text: string): readonly Token[] {
  const result: Token[] = []
  let from = 0
  for (const match of text.matchAll(sgr)) {
    pushChars(result, text.slice(from, match.index))
    result.push({ kind: 'code', text: match[0] })
    from = match.index + match[0].length
  }
  pushChars(result, text.slice(from))
  return result
}

function pushChars(into: Token[], text: string): void {
  for (const char of text)
    into.push({ kind: 'char', text: char, width: textWidth(char) })
}

const joined = (row: readonly Token[]): string =>
  row.map((token) => token.text).join('')

/** `text` without its escape codes. */
export function withoutCodes(text: string): string {
  return text.replaceAll(sgr, '')
}

/** The columns `text` takes, its escape codes taking none. */
export function columnsOf(text: string): number {
  return textWidth(withoutCodes(text))
}

/**
 * `text`'s rows, each line wrapped at `width` columns when one is given:
 * at a space where one falls within the width, and inside a word longer
 * than the width, a character wider than the width taking a row of its
 * own; a line's own indent is kept where it fits, and no row is left empty
 * but an empty line's. Each row opens the colours
 * still open from the rows above it and closes its own, so any one row
 * can be drawn alone.
 */
export function rowsOf(text: string, width?: number): readonly string[] {
  const lines = text.split('\n')
  const rows =
    width === undefined
      ? lines
      : lines.flatMap((line) => wrapped(line, Math.max(1, width)))
  return carryingCodes(rows)
}

function wrapped(line: string, width: number): readonly string[] {
  const rows: string[] = []
  let row: Token[] = []
  let used = 0
  const endRow = (): void => {
    rows.push(joined(row))
    row = []
    used = 0
  }
  for (const piece of pieces(tokens(line))) {
    const pieceWidth = piece.reduce(
      (sum, token) => sum + (token.kind === 'char' ? token.width : 0),
      0,
    )
    if (used + pieceWidth <= width) {
      row.push(...piece)
      used += pieceWidth
    } else if (piece.some((token) => token.text === ' ')) {
      // The spaces a row breaks at, or an indent wider than the width,
      // are dropped; their codes are kept.
      row.push(...piece.filter((token) => token.kind === 'code'))
      if (used > 0) endRow()
    } else {
      if (used > 0 && pieceWidth <= width) endRow()
      for (const token of piece) {
        if (token.kind === 'char' && used > 0 && used + token.width > width)
          endRow()
        row.push(token)
        if (token.kind === 'char') used += token.width
      }
    }
  }
  if (used > 0 || rows.length === 0) endRow()
  else if (row.length > 0) rows.push(`${rows.pop() ?? ''}${joined(row)}`)
  return rows
}

/** Runs of spaces and runs of anything else, each code in the run it is in. */
function pieces(line: readonly Token[]): readonly (readonly Token[])[] {
  const result: Token[][] = []
  let current: Token[] = []
  let spaces: boolean | undefined
  for (const token of line) {
    if (token.kind === 'char') {
      const isSpace = token.text === ' '
      if (spaces !== undefined && isSpace !== spaces) {
        result.push(current)
        current = []
      }
      spaces = isSpace
    }
    current.push(token)
  }
  if (current.length > 0) result.push(current)
  return result
}

function carryingCodes(rows: readonly string[]): readonly string[] {
  let open: string[] = []
  return rows.map((row) => {
    const opening = open.join('')
    for (const [code] of row.matchAll(sgr))
      open = code === reset || code === '\u001B[m' ? [] : [...open, code]
    return opening + row + (open.length > 0 ? reset : '')
  })
}

/**
 * The `width` columns of `row` from column `from`, every escape code kept.
 * A wide character cut by either edge leaves a space for each of its
 * columns still inside, so the columns after it stay where they were.
 */
export function columnWindow(row: string, from: number, width: number): string {
  const to = from + width
  let column = 0
  let window = ''
  for (const token of tokens(row)) {
    if (token.kind === 'code') {
      window += token.text
      continue
    }
    const start = column
    column += token.width
    if (token.width === 0) {
      if (start > from && start <= to) window += token.text
    } else if (start >= from && column <= to) window += token.text
    else if (column > from && start < to)
      window += ' '.repeat(Math.min(column, to) - Math.max(start, from))
  }
  return window
}

const ellipsis = '…'

/** Plain `text` cut to `width` columns at its end, `…` marking the cut. */
export function cutAtEnd(text: string, width: number): string {
  if (width <= 0) return ''
  if (textWidth(text) <= width) return text
  return keptWithin([...text], width - 1).join('') + ellipsis
}

/** Plain `text` cut to `width` columns at its start, `…` marking the cut. */
export function cutAtStart(text: string, width: number): string {
  if (width <= 0) return ''
  if (textWidth(text) <= width) return text
  return (
    ellipsis +
    keptWithin([...text].toReversed(), width - 1)
      .toReversed()
      .join('')
  )
}

function keptWithin(chars: readonly string[], width: number): string[] {
  const kept: string[] = []
  let used = 0
  for (const char of chars) {
    used += textWidth(char)
    if (used > width) break
    kept.push(char)
  }
  return kept
}
