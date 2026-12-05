import type { Hexagram } from '@hexagram/oracle/hexagram'
import type { LineValue } from '@hexagram/oracle/line-value'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { isEditionId } from '@hexagram/scripture-catalogue/edition-id'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { lineGlyph } from '#src/readout/figure-rows.js'
import { textWidth } from '#src/readout/text-width.js'
import { homeItems } from '#src/viewer/home-flow.js'
import {
  homeItemLabels,
  tooShortForPhysical,
} from '#src/viewer/home-wording.js'

import {
  catalogueNames,
  divider,
  keyLine,
  motto,
  mountHome,
  seal,
  tagline,
  unmountHomes,
  wordmark,
  type MountedHome,
} from '../support/home-screen.js'
import {
  colourParameters,
  fitsTerminal,
  plainFrame,
  sgrParameters,
} from '../support/ink-terminal.js'
import { waitFor, yieldMacrotask } from '../support/ink-waits.js'
import { ARROW_DOWN, ENTER } from '../support/keystrokes.js'

// Home's screen as the legacy app drew it (CLI manual, section 6.2, and the
// preamble's Home bullets; ADR-0014's identity; ADR-0010 for what stays
// without colour): the title, the identity block, the banner with its
// names, the menu and its focus bar, and the two-row footer, centred; the
// rows that go first on a short terminal, and what a narrow one cuts.
// Each banner here is given a fixed `random` and, where it moves, a tiny
// pace, and each frame it shows is waited for (ADR-0012).

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

afterEach(unmountHomes)

// --- Reading a frame ----------------------------------------------------------

/** A frame's `rows` rows, each without its escape codes or trailing blanks. */
function rowsOf(screen: MountedHome, rows: number): readonly string[] {
  const lines = screen.lines()
  expect(lines.length).toBeLessThanOrEqual(rows)
  return Array.from({ length: rows }, (_each, index) =>
    (lines[index] ?? '').trimEnd(),
  )
}

/** A wordmark row's middle: enough to find the row, or to prove it left out. */
const wordmarkMiddle = (row: string): string => row.slice(1, 41)

/** A row's Line Value, if it is drawn as `<Line Value>  <glyph>` and nothing else. */
function lineValueOf(row: string): LineValue | undefined {
  const values: readonly LineValue[] = [6, 7, 8, 9]
  return values.find(
    (value) => row.trim() === `${String(value)}  ${lineGlyph(value)}`,
  )
}

/** The Line Value of each row drawn as a Line, top first. */
function drawnLines(rows: readonly string[]): readonly LineValue[] {
  return rows.flatMap((row) => {
    const value = lineValueOf(row)
    return value === undefined ? [] : [value]
  })
}

/** What a row of Home shows, by the block it belongs to. */
function kindOf(
  row: string,
  index: number,
  nameRows: readonly string[],
): string {
  const text = row.trim()
  if (text === '') return 'blank'
  if (index === 0 && text === 'hexagram') return 'title'
  if (text === seal) return 'seal'
  if (text === motto) return 'motto'
  if (text === divider) return 'divider'
  if (wordmark.some((each) => text.includes(wordmarkMiddle(each))))
    return 'wordmark'
  if (text === tagline) return 'tagline'
  if (lineValueOf(text) !== undefined) return 'line'
  if (nameRows.includes(text)) return 'name'
  if (
    homeItems.some((item) =>
      text.replace(/^› /u, '').startsWith(homeItemLabels[item].slice(0, 30)),
    )
  )
    return 'item'
  if (text === keyLine.trim()) return 'keys'
  return `other: ${text}`
}

const times = (count: number, kind: string): readonly string[] =>
  Array.from({ length: count }, () => kind)

/** The kinds of row between the title and the footer, the blank rows that centre them left out. */
function contentKinds(
  rows: readonly string[],
  nameRows: readonly string[],
): readonly string[] {
  const kinds = rows.map((row, index) => kindOf(row, index, nameRows))
  expect(kinds[0]).toBe('title')
  expect(kinds.slice(-2)).toEqual(['keys', 'blank'])
  const content = kinds.slice(1, -2)
  const first = content.findIndex((kind) => kind !== 'blank')
  const last = content.findLastIndex((kind) => kind !== 'blank')
  return first === -1 ? [] : content.slice(first, last + 1)
}

const qian: Hexagram = ['yang', 'yang', 'yang', 'yang', 'yang', 'yang']

/** The name rows under the banner for `hexagram`: the number with the first name, then one row per other. */
async function nameRowsFor(hexagram: Hexagram): Promise<readonly string[]> {
  const named = (await catalogueNames())(hexagram)
  if (named === undefined)
    throw new Error('the bundled Catalogue names no such Hexagram')
  const [first, ...others] = named.names
  if (first === undefined)
    throw new Error('the bundled Catalogue gives no name')
  return [`#${String(named.number)} ${first}`, ...others]
}

// --- Reading a row's styles ---------------------------------------------------

interface Style {
  readonly bold: boolean
  readonly dim: boolean
  readonly inverse: boolean
  readonly foreground: number | undefined
}

const plainStyle: Style = {
  bold: false,
  dim: false,
  inverse: false,
  foreground: undefined,
}

/** A style after one SGR parameter; an extended colour, `38;5;n` or `38;2;r;g;b`, kept as 38. */
function applied(style: Style, parameter: number): Style {
  switch (parameter) {
    case 0:
      return plainStyle
    case 1:
      return { ...style, bold: true }
    case 2:
      return { ...style, dim: true }
    case 22:
      return { ...style, bold: false, dim: false }
    case 7:
      return { ...style, inverse: true }
    case 27:
      return { ...style, inverse: false }
    case 39:
      return { ...style, foreground: undefined }
    default:
      return (parameter >= 30 && parameter <= 38) ||
        (parameter >= 90 && parameter <= 97)
        ? { ...style, foreground: parameter }
        : style
  }
}

/** Each character of a drawn row, with the style it is drawn in. */
function styledCells(
  row: string,
): readonly { readonly text: string; readonly style: Style }[] {
  const cells: { text: string; style: Style }[] = []
  let style = plainStyle
  // oxlint-disable-next-line no-control-regex
  for (const match of row.matchAll(/\u001B\[([\d;]*)m|([^\u001B])/gu)) {
    const character = match[2]
    if (character !== undefined) {
      cells.push({ text: character, style })
      continue
    }
    const parameters = (match[1] ?? '').split(';').map(Number)
    for (let at = 0; at < parameters.length; at += 1) {
      const parameter = parameters[at] ?? 0
      style = applied(style, parameter)
      if (parameter === 38) at += parameters[at + 1] === 5 ? 2 : 4
    }
  }
  return cells
}

/** The styles `text` is drawn in, the first time it is drawn on any row of the frame. */
function stylesOf(frame: string, text: string): readonly Style[] {
  for (const row of frame.split('\n')) {
    const cells = styledCells(row)
    const plain = cells.map((cell) => cell.text).join('')
    const found = plain.indexOf(text)
    if (found === -1) continue
    // Counted in characters, as the cells are.
    const at = Array.from(plain.slice(0, found)).length
    return cells
      .slice(at, at + Array.from(text).length)
      .map((cell) => cell.style)
  }
  throw new Error(`no row draws ${JSON.stringify(text)}`)
}

/** The styles of each character of a Line row's digit and of its glyph, the row found by its text. */
function lineStyles(
  frame: string,
  value: LineValue,
): { readonly digit: Style; readonly glyph: readonly Style[] } {
  const [digit, ...rest] = stylesOf(
    frame,
    `${String(value)}  ${lineGlyph(value)}`,
  )
  if (digit === undefined) throw new Error('no digit')
  return { digit, glyph: rest.slice(2) }
}

const allDrawnIn = (
  styles: readonly Style[],
  expected: Partial<Style>,
): void => {
  expect(styles.length).toBeGreaterThan(0)
  for (const style of styles) expect(style).toMatchObject(expected)
}

// --- Banners from a fixed `random` --------------------------------------------

/** These numbers in order, then 0.9, which moves no Line, ever after. */
function drawing(...numbers: readonly number[]): () => number {
  const left = [...numbers]
  return () => left.shift() ?? 0.9
}

/** Draws that give these Young Lines, Line Position 1 first. */
const young = (...values: readonly (7 | 8)[]): readonly number[] =>
  values.map((value) => (value === 7 ? 0.1 : 0.6))

/** 既濟, #63, none of its Lines moving but Line 2, forced: 8 7 8 7 6 7 from the top. */
const jiJiLine2Moving = (): (() => number) =>
  drawing(...young(7, 8, 7, 8, 7, 8), 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.2)

// --- The rows -----------------------------------------------------------------

describe('the title', () => {
  it.each([true, false])(
    '`hexagram` on row 1 at column 2, bold, grey only with colour (colour %s)',
    async (colour) => {
      const screen = await mountHome({ colour, animated: false, rows: 29 })
      expect(rowsOf(screen, 29)[0]).toBe(' hexagram')
      allDrawnIn(stylesOf(screen.frame(), 'hexagram'), {
        bold: true,
        foreground: colour ? 90 : undefined,
      })
    },
  )
})

describe('the whole screen, at 120 × 29', () => {
  it('title, identity, two blank rows, the banner and its names, two blank rows, the menu, then the key line over a blank bottom line', async () => {
    const screen = await mountHome({ animated: false, rows: 29 })
    const names = await nameRowsFor(qian)
    expect(names).toHaveLength(2)
    const rows = rowsOf(screen, 29).map((row) => row.trim())
    expect(rows).toEqual([
      'hexagram',
      seal,
      motto,
      divider,
      ...wordmark,
      tagline,
      '',
      '',
      ...times(6, `9  ${lineGlyph(9)}`),
      ...names,
      '',
      '',
      `› ${homeItemLabels.virtual}`,
      ...homeItems.slice(1).map((item) => homeItemLabels[item]),
      keyLine.trim(),
      '',
    ])
  })

  it('the key line exactly, with its leading space, at column 2', async () => {
    const screen = await mountHome({ animated: false, rows: 29 })
    expect(rowsOf(screen, 29)[27]).toBe(` ${keyLine}`)
  })
})

describe('the identity, in the legacy colours', () => {
  it.each([
    { text: seal, foreground: 37 },
    { text: motto, foreground: 90 },
    { text: divider, foreground: 90 },
    ...wordmark.map((text) => ({ text, foreground: 37 })),
    { text: tagline, foreground: 90 },
  ])('$text: colour $foreground, not bold', async ({ text, foreground }) => {
    const screen = await mountHome({ animated: false })
    allDrawnIn(stylesOf(screen.frame(), text), { foreground, bold: false })
  })
})

describe('centring', () => {
  /** How far a row's drawn text starts into the content, and how wide it is. */
  function placed(row: string): {
    readonly left: number
    readonly width: number
  } {
    const label = homeItems
      .map((item) => homeItemLabels[item])
      .find((each) => row.includes(each))
    if (label !== undefined) {
      // A menu row is its marker or two spaces, the label, then two spaces.
      return { left: row.indexOf(label) - 2 - 1, width: textWidth(label) + 4 }
    }
    const text = row.trim()
    return {
      left: row.length - row.trimStart().length - 1,
      width: textWidth(text),
    }
  }

  it.each(['virtual', 'automatic', 'record'] as const)(
    'each content row is centred on its own within the padded width less the scrollbar slot, `›` moving with its label (%s focused)',
    async (focus) => {
      const columns = 120
      const content = columns - 2 - 1
      const screen = await mountHome({
        animated: false,
        columns,
        rows: 29,
        focus,
      })
      const rows = rowsOf(screen, 29).slice(1, -2)
      for (const row of rows.filter((each) => each.trim() !== '')) {
        const { left, width } = placed(row)
        const right = content - width - left
        expect(left, row).toBeGreaterThanOrEqual(0)
        // The left margin is the floor of half the spare columns.
        expect(right - left, row).toBeGreaterThanOrEqual(0)
        expect(right - left, row).toBeLessThanOrEqual(1)
      }
      const focused = rows.find((row) => row.includes(homeItemLabels[focus]))
      expect(focused?.indexOf('›')).toBe(
        (focused ?? '').indexOf(homeItemLabels[focus]) - 2,
      )
    },
  )

  it('vertically: at 28 rows, the 3 spare rows split one above and two below', async () => {
    const screen = await mountHome({ animated: false, rows: 28 })
    const rows = rowsOf(screen, 28).map((row) => row.trim())
    expect(rows[1]).toBe('')
    expect(rows[2]).toBe(seal)
    expect(rows[23]).toBe(homeItemLabels.explore)
    expect(rows[24]).toBe('')
    expect(rows[25]).toBe('')
    expect(rows[26]).toBe(keyLine.trim())
  })

  it('vertically: at 31 rows, the 2 spare rows split one above and one below', async () => {
    const screen = await mountHome({ animated: false, rows: 31 })
    const rows = rowsOf(screen, 31).map((row) => row.trim())
    expect(rows[0]).toBe('hexagram')
    expect(rows[1]).toBe('')
    expect(rows[2]).toBe(seal)
    expect(rows[27]).toBe(homeItemLabels.explore)
    expect(rows[28]).toBe('')
    expect(rows[29]).toBe(keyLine.trim())
    expect(rows[30]).toBe('')
  })
})

describe('the banner’s rows', () => {
  it('each row `<Line Value>  <glyph>`, top first, then `#63 既濟` and one row per other name shown', async () => {
    const screen = await mountHome({
      animated: false,
      rows: 29,
      random: jiJiLine2Moving(),
    })
    const rows = rowsOf(screen, 29).map((row) => row.trim())
    expect(drawnLines(rows)).toEqual([8, 7, 8, 7, 6, 7])
    const lastLine = rows.findLastIndex((row) => lineValueOf(row) !== undefined)
    const names = await nameRowsFor([
      'yang',
      'yin',
      'yang',
      'yin',
      'yang',
      'yin',
    ])
    expect(names[0]).toBe('#63 既濟')
    expect(rows.slice(lastLine + 1, lastLine + 1 + names.length)).toEqual(names)
    expect(rows[lastLine + 1 + names.length]).toBe('')
  })

  it('with colour, still: a Static Line’s digit grey and its bar bold grey; the names grey', async () => {
    const screen = await mountHome({
      animated: false,
      random: jiJiLine2Moving(),
    })
    const { digit, glyph } = lineStyles(screen.frame(), 7)
    expect(digit).toMatchObject({ foreground: 90, bold: false })
    allDrawnIn(glyph, { foreground: 90, bold: true })
    for (const name of await nameRowsFor([
      'yang',
      'yin',
      'yang',
      'yin',
      'yang',
      'yin',
    ]))
      allDrawnIn(stylesOf(screen.frame(), name), { foreground: 90 })
  })

  it('with colour, moving: a Moving Line’s digit and bar pulse bold red, then dim red; Static Lines stay grey', async () => {
    const screen = await mountHome({
      random: jiJiLine2Moving(),
      bannerPace: { halfMs: 60, beatMs: 30 },
    })
    const movingIn = (frame: string): LineValue | undefined =>
      drawnLines(plainFrame(frame).split('\n')).find(
        (value) => value === 6 || value === 9,
      )
    await waitFor(() => {
      const frame = screen.frame()
      const value = movingIn(frame)
      if (value === undefined) throw new Error('no Moving Line drawn')
      const { digit, glyph } = lineStyles(frame, value)
      expect(digit).toMatchObject({ foreground: 91, bold: true, dim: false })
      allDrawnIn(glyph, { foreground: 91, bold: true, dim: false })
      const staticValue = drawnLines(plainFrame(frame).split('\n')).find(
        (each) => each === 7 || each === 8,
      )
      if (staticValue === undefined) throw new Error('no Static Line drawn')
      const still = lineStyles(frame, staticValue)
      expect(still.digit).toMatchObject({ foreground: 90, bold: false })
      allDrawnIn(still.glyph, { foreground: 90, bold: true })
    })
    await waitFor(() => {
      const frame = screen.frame()
      const value = movingIn(frame)
      if (value === undefined) throw new Error('no Moving Line drawn')
      const { digit, glyph } = lineStyles(frame, value)
      expect(digit).toMatchObject({ foreground: 91, dim: true, bold: false })
      allDrawnIn(glyph, { foreground: 91, dim: true, bold: false })
    })
  })

  it('without colour: a static bar keeps bold, its digit plain; a Moving Line’s digit and bar bold', async () => {
    const screen = await mountHome({
      colour: false,
      animated: false,
      random: jiJiLine2Moving(),
    })
    const moving = lineStyles(screen.frame(), 6)
    expect(moving.digit).toMatchObject({ bold: true })
    allDrawnIn(moving.glyph, { bold: true })
    const still = lineStyles(screen.frame(), 7)
    expect(still.digit).toMatchObject({ bold: false })
    allDrawnIn(still.glyph, { bold: true })
  })

  it('two Translations: the number with the Chinese name, then a row for each Translation', async () => {
    const preference = {
      ...defaultReadingPreference,
      translations: ['legge-1882', 'wilhelm-baynes-1967'].filter(isEditionId),
    }
    const names = await catalogueNames(preference)
    const shown = names(['yang', 'yin', 'yang', 'yin', 'yang', 'yin'])
    expect(shown?.names).toHaveLength(3)
    const screen = await mountHome({
      animated: false,
      rows: 31,
      random: jiJiLine2Moving(),
      names,
    })
    const rows = rowsOf(screen, 31).map((row) => row.trim())
    const lastLine = rows.findLastIndex((row) => lineValueOf(row) !== undefined)
    expect(rows.slice(lastLine + 1, lastLine + 5)).toEqual([
      `#63 ${shown?.names[0] ?? ''}`,
      shown?.names[1],
      shown?.names[2],
      '',
    ])
  })

  it('an empty names list: the number alone', async () => {
    const names = await catalogueNames()
    const screen = await mountHome({
      animated: false,
      random: jiJiLine2Moving(),
      names: (hexagram) => {
        const named = names(hexagram)
        return named === undefined
          ? undefined
          : { number: named.number, names: [] }
      },
    })
    const rows = screen.lines().map((row) => row.trim())
    const lastLine = rows.findLastIndex((row) => lineValueOf(row) !== undefined)
    expect(rows.slice(lastLine + 1, lastLine + 3)).toEqual(['#63', ''])
  })
})

describe('the focus bar', () => {
  it.each([true, false])(
    'the focused row `› ` + label + two spaces, bold and inverse; the others two spaces + label + two spaces, bold, bright white only with colour (colour %s)',
    async (colour) => {
      const screen = await mountHome({
        colour,
        animated: false,
        focus: 'record',
      })
      const frame = screen.frame()
      allDrawnIn(stylesOf(frame, `› ${homeItemLabels.record}  `), {
        bold: true,
        inverse: true,
        foreground: undefined,
      })
      for (const item of homeItems.filter((each) => each !== 'record'))
        allDrawnIn(stylesOf(frame, `  ${homeItemLabels[item]}  `), {
          bold: true,
          inverse: false,
          foreground: colour ? 97 : undefined,
        })
    },
  )
})

describe('the key line', () => {
  it.each([true, false])('drawn dim, not bold (colour %s)', async (colour) => {
    const screen = await mountHome({ colour, animated: false })
    allDrawnIn(stylesOf(screen.frame(), keyLine.trim()), {
      dim: true,
      bold: false,
    })
  })
})

describe('the bottom line', () => {
  it.each(homeItems)('blank with %s focused', async (focus) => {
    const screen = await mountHome({ animated: false, rows: 31, focus })
    const rows = rowsOf(screen, 31)
    expect(rows[29]).toBe(` ${keyLine}`)
    expect(rows[30]).toBe('')
  })

  it('Physical Division under 34 rows: the bottom line holds its note, under the key line, until the next key', async () => {
    const screen = await mountHome({ animated: false, rows: 31 })
    screen.stdin.write(ARROW_DOWN)
    await yieldMacrotask()
    screen.stdin.write(ARROW_DOWN)
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(rowsOf(screen, 31)[30]?.trim()).toBe(tooShortForPhysical(31)),
    )
    expect(rowsOf(screen, 31)[29]).toBe(` ${keyLine}`)
    screen.stdin.write(ARROW_DOWN)
    await waitFor(() => expect(rowsOf(screen, 31)[30]).toBe(''))
  })
})

describe('no colour', () => {
  it('no colour at all; bold and inverse kept', async () => {
    const screen = await mountHome({ colour: false, animated: false })
    expect(colourParameters(screen.frame())).toEqual([])
    const kept = sgrParameters(screen.frame())
    expect(kept.has(1)).toBe(true)
    expect(kept.has(7)).toBe(true)
  })
})

// --- A short terminal ---------------------------------------------------------

const identity = [
  'seal',
  'motto',
  'divider',
  ...times(4, 'wordmark'),
  'tagline',
]
const banner = [...times(6, 'line'), 'name', 'name']
const menu = times(6, 'item')

describe('a short terminal: rows go in order, the title, menu and footer kept', () => {
  it.each([
    {
      rows: 29,
      shown: 'everything, at full height',
      expected: [
        ...identity,
        'blank',
        'blank',
        ...banner,
        'blank',
        'blank',
        ...menu,
      ],
    },
    {
      rows: 28,
      shown: 'the wordmark gone',
      expected: [
        'seal',
        'motto',
        'divider',
        'tagline',
        'blank',
        'blank',
        ...banner,
        'blank',
        'blank',
        ...menu,
      ],
    },
    {
      rows: 25,
      shown: 'the wordmark gone, exactly fitting',
      expected: [
        'seal',
        'motto',
        'divider',
        'tagline',
        'blank',
        'blank',
        ...banner,
        'blank',
        'blank',
        ...menu,
      ],
    },
    {
      rows: 24,
      shown: 'each gap one row (80 × 24 fits)',
      expected: [
        'seal',
        'motto',
        'divider',
        'tagline',
        'blank',
        ...banner,
        'blank',
        ...menu,
      ],
    },
    {
      rows: 23,
      shown: 'each gap one row, exactly fitting',
      expected: [
        'seal',
        'motto',
        'divider',
        'tagline',
        'blank',
        ...banner,
        'blank',
        ...menu,
      ],
    },
    {
      rows: 22,
      shown: 'the divider and the tagline gone',
      expected: ['seal', 'motto', 'blank', ...banner, 'blank', ...menu],
    },
    {
      rows: 21,
      shown: 'the divider and the tagline gone, exactly fitting',
      expected: ['seal', 'motto', 'blank', ...banner, 'blank', ...menu],
    },
    {
      rows: 20,
      shown: 'the names gone',
      expected: [
        'seal',
        'motto',
        'blank',
        ...times(6, 'line'),
        'blank',
        ...menu,
      ],
    },
    {
      rows: 19,
      shown: 'the names gone, exactly fitting',
      expected: [
        'seal',
        'motto',
        'blank',
        ...times(6, 'line'),
        'blank',
        ...menu,
      ],
    },
    {
      rows: 18,
      shown: 'the seal and the motto gone',
      expected: [...times(6, 'line'), 'blank', ...menu],
    },
    {
      rows: 16,
      shown: 'the seal and the motto gone, with their gap, exactly fitting',
      expected: [...times(6, 'line'), 'blank', ...menu],
    },
    {
      rows: 15,
      shown: 'the Figure and its gap gone',
      expected: menu,
    },
    {
      rows: 12,
      shown: 'the Figure and its gap gone',
      expected: menu,
    },
    {
      rows: 9,
      shown: 'the title, the menu and the footer, exactly fitting',
      expected: menu,
    },
  ])('$rows rows: $shown', async ({ rows, expected }) => {
    const screen = await mountHome({ animated: false, rows })
    const names = await nameRowsFor(qian)
    expect(contentKinds(rowsOf(screen, rows), names)).toEqual(expected)
    expect(fitsTerminal(screen.frame(), 120, rows)).toBe(true)
  })

  it('exactly fitting leaves no blank row to centre: 25, 23, 21, 19, 16 and 9 rows', async () => {
    const names = await nameRowsFor(qian)
    for (const rows of [25, 23, 21, 19, 16, 9]) {
      const screen = await mountHome({ animated: false, rows })
      const kinds = rowsOf(screen, rows).map((row, index) =>
        kindOf(row, index, names),
      )
      expect(kinds[1], `${String(rows)} rows`).not.toBe('blank')
      expect(kinds.at(-3), `${String(rows)} rows`).toBe('item')
    }
  })

  it('15 rows: the menu alone, its 6 spare rows split 3 above and 3 below', async () => {
    const screen = await mountHome({ animated: false, rows: 15 })
    const rows = rowsOf(screen, 15).map((row) => row.trim())
    expect(rows.slice(0, 4)).toEqual(['hexagram', '', '', ''])
    expect(rows[4]).toBe(`› ${homeItemLabels.virtual}`)
    expect(rows.slice(10)).toEqual(['', '', '', keyLine.trim(), ''])
  })

  it('8 rows: the content cut at the bottom, the footer kept', async () => {
    const screen = await mountHome({ animated: false, rows: 8 })
    const rows = rowsOf(screen, 8).map((row) => row.trim())
    expect(rows).toEqual([
      'hexagram',
      `› ${homeItemLabels.virtual}`,
      ...homeItems.slice(1, 5).map((item) => homeItemLabels[item]),
      keyLine.trim(),
      '',
    ])
    expect(fitsTerminal(screen.frame(), 120, 8)).toBe(true)
  })
})

// --- A narrow terminal --------------------------------------------------------

describe('a narrow terminal: nothing wraps', () => {
  it('60 columns: every row whole, centred', async () => {
    const screen = await mountHome({ animated: false, columns: 60, rows: 29 })
    const names = await nameRowsFor(qian)
    const rows = rowsOf(screen, 29)
    expect(rows.map((row) => row.trim())).toContain(wordmark[0])
    expect(contentKinds(rows, names)).toEqual([
      ...identity,
      'blank',
      'blank',
      ...banner,
      'blank',
      'blank',
      ...menu,
    ])
    for (const item of homeItems)
      expect(rows.some((row) => row.includes(homeItemLabels[item]))).toBe(true)
    expect(fitsTerminal(screen.frame(), 60, 29)).toBe(true)
  })

  it('45 columns: the wordmark shown whole; no row wraps', async () => {
    const screen = await mountHome({ animated: false, columns: 45, rows: 31 })
    const names = await nameRowsFor(qian)
    const rows = rowsOf(screen, 31)
    const trimmed = rows.map((row) => row.trim())
    for (const each of wordmark) expect(trimmed).toContain(each)
    expect(contentKinds(rows, names)).toEqual([
      ...identity,
      'blank',
      'blank',
      ...banner,
      'blank',
      'blank',
      ...menu,
    ])
    expect(fitsTerminal(screen.frame(), 45, 31)).toBe(true)
  })

  it('44 columns: the wordmark left out; a row too wide cut at its end; no row wraps', async () => {
    const screen = await mountHome({ animated: false, columns: 44, rows: 31 })
    const names = await nameRowsFor(qian)
    const rows = rowsOf(screen, 31)
    for (const each of wordmark)
      expect(rows.some((row) => row.includes(wordmarkMiddle(each)))).toBe(false)
    expect(contentKinds(rows, names)).toEqual([
      'seal',
      'motto',
      'divider',
      'tagline',
      'blank',
      'blank',
      ...banner,
      'blank',
      'blank',
      ...menu,
    ])
    // `› Cast a Consultation · Virtual Division  ` is 42 columns, the content 41.
    expect(rows.find((row) => row.includes('› '))?.indexOf('›')).toBe(1)
    const focused = rows.find((row) => row.includes('› '))?.trim() ?? ''
    expect(focused.startsWith('› Cast a Consultation · Virtual')).toBe(true)
    expect(focused).not.toContain(`${homeItemLabels.virtual}  `)
    expect(fitsTerminal(screen.frame(), 44, 31)).toBe(true)
  })

  it.each([
    { columns: 40, whole: true },
    { columns: 39, whole: false },
  ])(
    '$columns columns: the 37-column tagline whole is $whole, the content being the padded width less the scrollbar slot',
    async ({ columns, whole }) => {
      const screen = await mountHome({ animated: false, columns, rows: 31 })
      const rows = rowsOf(screen, 31).map((row) => row.trim())
      expect(rows.includes(tagline)).toBe(whole)
      expect(rows.some((row) => row.startsWith('Yijing Yarrow Oracle'))).toBe(
        true,
      )
      expect(fitsTerminal(screen.frame(), columns, 31)).toBe(true)
    },
  )
})
