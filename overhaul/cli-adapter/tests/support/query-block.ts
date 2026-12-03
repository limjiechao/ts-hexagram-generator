import { expect } from 'vitest'

// The full-screen Readouts' Query block as a frame draws it (CLI manual,
// section 5): `QUERY:`, a blank, the Query box's rows, each starting with
// its `▌`, a blank, then the tab bar; and the title row above it.

/** Where the Query block and the tab bar are in a frame. */
export interface QueryBlock {
  /** The `QUERY:` row's index. */
  readonly heading: number
  /** The box's rows, trimmed. */
  readonly box: readonly string[]
  /** The tab bar's row index. */
  readonly tabBar: number
}

/**
 * The frame's Query block, asserted row by row: `QUERY:`, a blank, the
 * box's rows, a blank, then the tab bar.
 */
export function queryBlockOf(plain: string): QueryBlock {
  const rows = plain.split('\n')
  const heading = rows.findIndex((row) => row.trim() === 'QUERY:')
  expect(heading, `no QUERY: row in\n${plain}`).toBeGreaterThanOrEqual(0)
  expect(rows[heading + 1]?.trim()).toBe('')
  const box: string[] = []
  let at = heading + 2
  for (
    let row = rows[at];
    row?.trimStart().startsWith('▌') === true;
    row = rows[at]
  ) {
    box.push(row.trim())
    at += 1
  }
  expect(box.length, `no box under QUERY: in\n${plain}`).toBeGreaterThan(0)
  expect(rows[at]?.trim()).toBe('')
  expect(rows[at + 1]).toMatch(/<\d> /u)
  return { heading, box, tabBar: at + 1 }
}

/** The title row, trimmed. */
export function titleRow(plain: string, title: string): string {
  const row = plain.split('\n').find((each) => each.includes(title))
  expect(row, `no title row in\n${plain}`).toBeDefined()
  return (row ?? '').trim()
}

/** How many times `text` is in `plain`. */
export const occurrences = (plain: string, text: string): number =>
  plain.split(text).length - 1
