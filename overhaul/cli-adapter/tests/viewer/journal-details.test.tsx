import {
  isConsultationId,
  type ConsultationId,
} from '@hexagram/consultation-journal/consultation-id'
import { isDay } from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { UnreadableFile } from '@hexagram/consultation-journal/unreadable-file'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { unreadableReasonText } from '#src/commands/maintenance-reports.js'
import { textWidth } from '#src/readout/text-width.js'
import { JournalBrowser } from '#src/viewer/journal-browser.js'
import type {
  ConsultationRow,
  JournalListing,
  JournalSteps,
} from '#src/viewer/journal-flow.js'
import type { EscapeTo } from '#src/viewer/viewer-wording.js'

import { plainFrame, renderAt } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { ARROW_DOWN, ENTER, ESCAPE } from '../support/keystrokes.js'
import { inkSectionsFixture } from '../support/readout-cases.js'

// The Journal browser's filter (CLI manual, section 6.7), as the legacy
// app drew it: a blank row, the filter row, a blank row, the rows below
// them. The filter row is `Filter ` dim, the text bold, the cursor `_`,
// and the count dim at the inner width's end; a text too long for the row
// is cut at its start with `…`, so the cursor and the count stay. `Escape`
// with text typed clears it, the filter still open; on an empty filter it
// closes it; the focused row stays focused both times. Under NO_COLOR the
// bold and dim stay (ADR-0010).
//
// The list itself, as the legacy app drew it: the rows run from the title
// to the key line with no blank row between, whole rows only. The focused
// Consultation is a bold inverse bar across the inner width; the other
// rows keep the legacy colours, and without colour their bold and dim
// (ADR-0010). The key line starts with the scroll status, `▲ a–b of N ▼`,
// counting rows; the key line and the bottom line each start one space in.
//
// The words, as the legacy app had them but for `r record`, `Esc` and the
// Journal's name (CLI manual, section 6.7): the list's key line, an opened
// Consultation's `Esc back to the Journal`, and the empty Journal's two
// lines, centred on both axes, the second dim.
//
// Drawn by ink-testing-library at 80 or 120 by 12 to 14, over a listing the
// test gives, with steps that fail the row if run; no Journal is read and no bin is
// run. Every key waits for a witness (ADR-0012). Every Query, Id and file
// name is invented.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

function consultationId(suffix: string): ConsultationId {
  const text = `01M6E6AHA84T7V2M5N6P0R${suffix}`
  if (!isConsultationId(text)) throw new Error(`${text} is no ULID`)
  return text
}

/**
 * A Recorded Consultation's row on 2026-11-`day`: 乾, or 乾之姤 when the
 * first Line moves.
 */
function row(
  suffix: string,
  day: number,
  text: string,
  moving = false,
): ConsultationRow {
  const divinedAt = { precision: 'day', year: 2026, month: 11, day } as const
  if (!isQuery(text) || !isDay(divinedAt))
    throw new Error('invalid invented Consultation')
  const id = consultationId(suffix)
  return {
    consultation: {
      origin: 'recorded',
      id,
      query: text,
      divinedAt,
      transformation: [moving ? 9 : 7, 7, 7, 7, 7, 7],
    },
    standing: { receivedSequenceNumber: 1, name: '乾' },
    emerging: moving ? { receivedSequenceNumber: 44, name: '姤' } : undefined,
    file: `/journal/2026-11-0${day}--${id}.md`,
  }
}

// Newest first. "will" keeps the last two; "greyfen" the first.
// Each Query fits the row at 80 columns: 77 less the date.
const granary = row('0001', 9, 'Should the granary at Greyfen Hold be rebuilt?')
const embassy = row('0002', 8, "Will Steward Aelric's embassy succeed?")
const festival = row('0003', 7, 'Will the festival at Thornbury draw guilds?')
const listing: JournalListing = {
  rows: [granary, embassy, festival],
  unreadable: [],
}
const queries = listing.rows.map((each) => each.consultation.query)

/** Six rows, more than one screen holds; the second's first Line moves. */
const six: JournalListing = {
  rows: [
    granary,
    row('0004', 6, 'Will the ferry at Westmill run through winter?', true),
    embassy,
    row('0005', 5, 'Should the archive at Greyfen Hold be moved?'),
    festival,
    row('0006', 4, 'Will the toll road to Thornbury be finished?'),
  ],
  unreadable: [],
}

/**
 * A row's two lines as drawn, before the padding and the scrollbar; the
 * date is the file name's, `/journal/2026-11-09--…`.
 */
const firstLine = (shown: ConsultationRow): string =>
  `[${shown.file.slice(9, 19)}]       ${shown.consultation.query}`
const secondLine = (shown: ConsultationRow): string =>
  shown.emerging === undefined ? '    #1 乾' : '    #1 乾  ──▶ #44 姤'

const unreadableFiles: readonly UnreadableFile[] = [
  {
    location: '2026-10-01--01M6E6AHA84T7V2M5N6P0R0AAA.md',
    reason: { kind: 'no-frontmatter' },
  },
  {
    location: '2026-10-02--01M6E6AHA84T7V2M5N6P0R0BBB.md',
    reason: { kind: 'casting-does-not-replay' },
  },
]
const unreadables: JournalListing = { rows: [], unreadable: unreadableFiles }
const mixed: JournalListing = { rows: [granary], unreadable: unreadableFiles }
const emptyJournal: JournalListing = { rows: [], unreadable: [] }

const clearFilter = 'Esc clear filter · Enter load · ^D delete'
const closeFilter = 'Esc close filter · Enter load · ^D delete'

// --- The screen -----------------------------------------------------------

const unrun = () => {
  throw new Error('the list ran a step')
}
const steps: JournalSteps = {
  list: unrun,
  open: unrun,
  remove: unrun,
  currentOffset: unrun,
  recordReadout: unrun,
  record: unrun,
}

const unmounts: (() => void)[] = []
afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount()
})

interface ListOptions {
  readonly listing?: JournalListing
  readonly colour?: boolean
  readonly escapeTo?: EscapeTo
  readonly rows?: number
  readonly columns?: number
  readonly open?: JournalSteps['open']
}

/** The list over `listing`, or the three rows, at `columns` (80) by `rows`. */
async function listed(options: ListOptions = {}) {
  const onReady = vi.fn()
  const onEnd = vi.fn()
  const screen = await renderAt(
    <JournalBrowser
      listing={options.listing ?? listing}
      steps={{ ...steps, open: options.open ?? unrun }}
      colour={options.colour ?? true}
      escapeTo={options.escapeTo}
      wrapWidth={80}
      signals={{ on: vi.fn(), off: vi.fn() }}
      onEnd={onEnd}
      onRecordDiscarded={vi.fn()}
      onReady={onReady}
    />,
    options.columns ?? 80,
    options.rows ?? 12,
  )
  unmounts.push(screen.unmount)
  await waitForReady(onReady)
  const raw = (): readonly string[] => (screen.lastFrame() ?? '').split('\n')
  const lines = () => raw().map(plainFrame)
  const plain = () => lines().join('\n')
  return { ...screen, onEnd, raw, lines, plain }
}

/** The list at 80 by `rows`, its filter open with `typed` in it. */
async function filtered(typed: string, options: ListOptions = {}) {
  const screen = await listed(options)
  const all = `${String((options.listing ?? listing).rows.length)} matches`
  screen.stdin.write('/')
  await waitFor(() => expect(screen.plain()).toContain(all))
  await yieldMacrotask()
  if (typed !== '') {
    screen.stdin.write(typed)
    // Every text typed here keeps fewer than all the rows.
    await waitFor(() => expect(screen.plain()).not.toContain(all))
    await yieldMacrotask()
  }
  return screen
}

const foreground = (code: number): boolean =>
  (code >= 30 && code <= 37) || (code >= 90 && code <= 97)

/** A frame's row, character by character, with the SGR codes in force. */
function styled(raw: string): readonly (readonly [string, Set<number>])[] {
  const active = new Set<number>()
  const shown: [string, Set<number>][] = []
  // oxlint-disable-next-line no-control-regex
  for (const part of raw.split(/(\u001B\[[\d;]*m)/u)) {
    // oxlint-disable-next-line no-control-regex
    const code = /^\u001B\[([\d;]*)m$/u.exec(part)
    if (code === null) {
      for (const each of part) shown.push([each, new Set(active)])
      continue
    }
    for (const each of (code[1] || '0').split(';').map(Number)) {
      switch (each) {
        case 0:
          active.clear()
          break
        case 22:
          active.delete(1)
          active.delete(2)
          break
        case 27:
          active.delete(7)
          break
        default:
          if (each === 39 || foreground(each))
            for (const on of active) if (foreground(on)) active.delete(on)
          if (each !== 39) active.add(each)
      }
    }
  }
  return shown
}

/** The SGR codes in force where `text` starts on a frame's row. */
function codesAt(raw: string, text: string): ReadonlySet<number> {
  const shown = styled(raw)
  const characters = shown.map(([each]) => each)
  const at = characters.findIndex((_, index) =>
    characters.slice(index).join('').startsWith(text),
  )
  if (at === -1) throw new Error(`"${text}" is not on the row`)
  return shown[at]?.[1] ?? new Set()
}

/** The bold and dim in force where `text` starts on a frame's row. */
function styleAt(raw: string, text: string) {
  const codes = codesAt(raw, text)
  return { bold: codes.has(1), dim: codes.has(2) }
}

/** The text a frame's row draws inverse. */
const inverseOf = (raw: string): string =>
  styled(raw)
    .filter(([, codes]) => codes.has(7))
    .map(([each]) => each)
    .join('')

/** A key line one space in, `status` first, then three spaces, then the hints. */
const keyLineFrom = (status: string): RegExp =>
  new RegExp(String.raw`^  ${status} {3}\S`, 'u')

/** The two lines, as drawn, of the row whose first line holds `text`. */
function rowOf(
  raw: readonly string[],
  text: string,
): readonly [string, string] {
  const at = raw.findIndex((line) => plainFrame(line).includes(text))
  if (at === -1) throw new Error(`no row holds "${text}"`)
  return [raw[at] ?? '', raw[at + 1] ?? '']
}

/** `text` padded with spaces to `columns` terminal columns. */
const padded = (text: string, columns: number): string =>
  `${text}${' '.repeat(columns - textWidth(text))}`

/** The filter row as drawn at 80 columns: its text left, its count right. */
const filterRowOf = (text: string, count: string): string =>
  ` ${`Filter ${text}_`.padEnd(77 - count.length)}${count}`

describe('the screen: the open filter', () => {
  it.each([
    { typed: '', count: '3 matches' },
    { typed: 'greyfen', count: '1 match' },
  ])(
    '"$typed": a blank row, the filter row, a blank row, then the rows',
    async ({ typed, count }) => {
      const screen = await filtered(typed)
      await waitFor(() =>
        expect(screen.lines()[2]?.trimEnd()).toBe(filterRowOf(typed, count)),
      )
      const lines = screen.lines()
      expect(lines[1]?.trim()).toBe('')
      expect(lines[3]?.trim()).toBe('')
      expect(lines[4]).toContain(granary.consultation.query)
    },
  )

  it('cuts a filter too long for the row at its start, keeping the cursor and the count', async () => {
    const typed = `HEAD${'x'.repeat(82)}TAIL`
    const screen = await filtered(typed)
    await waitFor(() => {
      const filterRow = screen.lines()[2]?.trimEnd() ?? ''
      // A text field of 77 − 7 − 9 − 1 = 60: `…`, the last 58 characters
      // and `_`, then one space before the count.
      expect(filterRow).toBe(` Filter …${'x'.repeat(54)}TAIL_ 0 matches`)
    })
  })

  it.each([{ colour: true }, { colour: false }])(
    'colour $colour: "Filter " and the count dim, the text bold',
    async ({ colour }) => {
      const screen = await filtered('will', { colour })
      await waitFor(() => expect(screen.lines()[2]).toContain('2 matches'))
      const filterRow = screen.raw()[2] ?? ''
      expect(styleAt(filterRow, 'Filter ')).toStrictEqual({
        bold: false,
        dim: true,
      })
      expect(styleAt(filterRow, 'will')).toMatchObject({ bold: true })
      expect(styleAt(filterRow, '_')).toMatchObject({ bold: true })
      expect(styleAt(filterRow, '2 matches')).toMatchObject({ dim: true })
    },
  )
})

describe('the screen: Escape in the open filter', () => {
  it('with text typed clears it, the filter open and every row back; on the empty filter closes it; the focus kept', async () => {
    // Room for all three rows under the open filter.
    const screen = await filtered('will', { rows: 14 })
    screen.stdin.write(ARROW_DOWN)
    await waitFor(() => expect(screen.lines().at(-1)).toContain(festival.file))
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(screen.lines()[2]?.trimEnd()).toBe(filterRowOf('', '3 matches'))
      for (const query of queries) expect(screen.plain()).toContain(query)
      expect(screen.lines().at(-1)).toContain(festival.file)
    })
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(screen.plain()).not.toContain('3 matches')
      expect(screen.lines().at(-1)).toContain(festival.file)
    })
    expect(screen.onEnd).not.toHaveBeenCalled()
  })
})

describe('the screen: the filter’s key line', () => {
  it.each([
    { typed: 'greyfen', escapeTo: 'quit', hints: clearFilter },
    { typed: '', escapeTo: 'quit', hints: closeFilter },
    { typed: 'greyfen', escapeTo: 'Home', hints: clearFilter },
    { typed: '', escapeTo: 'Home', hints: closeFilter },
  ] as const)(
    '"$typed", opened to Escape to $escapeTo: "$hints"',
    async ({ typed, escapeTo, hints }) => {
      const screen = await filtered(typed, { escapeTo })
      await waitFor(() =>
        expect(screen.lines().at(-2)?.trimEnd().slice(-hints.length)).toBe(
          hints,
        ),
      )
      expect(screen.lines().at(-2)).not.toMatch(/move|Esc quit|Esc Home/u)
    },
  )
})

// --- The list's drawing ---------------------------------------------------

describe('the screen: the rows from the title to the key line', () => {
  it.each([
    // 13 rows: the title, five rows of two lines, the footer.
    {
      shown: 'the list',
      typed: undefined,
      rows: 13,
      top: 1,
      status: '▲ 1–5 of 6 ▼',
    },
    // 14 rows: the title, the filter's three, four rows, the footer.
    {
      shown: 'the open filter',
      typed: '',
      rows: 14,
      top: 4,
      status: '▲ 1–4 of 6 ▼',
    },
  ])(
    '$shown: the first row under the head, the last row on the key line, the bottom line one space in',
    async ({ typed, rows, top, status }) => {
      const screen =
        typed === undefined
          ? await listed({ listing: six, rows })
          : await filtered(typed, { listing: six, rows })
      const last = six.rows[(rows - top - 2) / 2 - 1]
      if (last === undefined) throw new Error('no last row in view')
      await waitFor(() =>
        expect(screen.lines().at(-2)).toMatch(keyLineFrom(status)),
      )
      const lines = screen.lines()
      expect(lines[top]?.startsWith(` ${firstLine(granary)}`)).toBe(true)
      expect(lines.at(-3)?.startsWith(` ${secondLine(last)}`)).toBe(true)
      expect(lines.at(-1)).toMatch(/^ {2}\/journal\//u)
    },
  )

  it('an odd number of lines for the rows shows whole rows only, a blank row left over', async () => {
    const screen = await listed({ listing: six, rows: 12 })
    await waitFor(() =>
      expect(screen.lines().at(-2)).toMatch(keyLineFrom('▲ 1–4 of 6 ▼')),
    )
    const lines = screen.lines()
    expect(lines[1]).toContain(granary.consultation.query)
    expect(lines[8]?.startsWith(` ${secondLine(six.rows[3] ?? granary)}`)).toBe(
      true,
    )
    // The scrollbar's column aside.
    expect(lines[9]?.slice(0, 78).trim()).toBe('')
  })
})

describe('the screen: the rows’ drawing', () => {
  it.each([{ colour: true }, { colour: false }])(
    'colour $colour: the focused Consultation a bold inverse bar across the inner width with no marker or colour; another’s Divined At grey, its Query bold bright white, its second line plain but for the bold red arrow and Emerging Hexagram',
    async ({ colour }) => {
      const screen = await listed({ listing: six, colour })
      const ferry = six.rows[1]
      if (ferry === undefined) throw new Error('no second row')
      await waitFor(() =>
        expect(screen.plain()).toContain(ferry.consultation.query),
      )
      const [focused, focusedSecond] = rowOf(
        screen.raw(),
        granary.consultation.query,
      )
      expect(inverseOf(focused)).toBe(padded(firstLine(granary), 77))
      expect(inverseOf(focusedSecond)).toBe(padded(secondLine(granary), 77))
      for (const [line, text] of [
        [focused, '[2026-11-09]'],
        [focused, granary.consultation.query],
        [focusedSecond, '#1 乾'],
      ] as const)
        expect(codesAt(line, text), text).toStrictEqual(new Set([1, 7]))
      const [first, second] = rowOf(screen.raw(), ferry.consultation.query)
      // No marker's indent: one column in, as the title.
      expect(plainFrame(first).startsWith(` ${firstLine(ferry)}`)).toBe(true)
      expect(plainFrame(second).startsWith(` ${secondLine(ferry)}`)).toBe(true)
      expect(inverseOf(first) + inverseOf(second)).toBe('')
      for (const [line, text, withColour, without] of [
        [first, '[2026-11-06]', [90], []],
        [first, ferry.consultation.query, [1, 97], [1]],
        [second, '#1 乾', [], []],
        [second, '──▶', [1, 91], [1]],
        [second, '#44 姤', [1, 91], [1]],
      ] as const)
        expect(codesAt(line, text), text).toStrictEqual(
          new Set(colour ? withColour : without),
        )
    },
  )

  it.each([{ colour: true }, { colour: false }])(
    'colour $colour: an Unreadable row’s first line bold red, its second dim; focused, inverse over its text alone',
    async ({ colour }) => {
      const screen = await listed({ listing: unreadables, colour })
      const drawn = async (file: UnreadableFile | undefined) => {
        if (file === undefined) throw new Error('no Unreadable file')
        const reason = unreadableReasonText(file.reason)
        await waitFor(() => expect(screen.plain()).toContain(reason))
        return { file, reason, lines: rowOf(screen.raw(), file.location) }
      }
      const [focusedFile, otherFile] = unreadableFiles
      const focused = await drawn(focusedFile)
      const [focusedFirst, focusedSecond] = focused.lines
      expect(inverseOf(focusedFirst)).toBe(
        `[unreadable] ${focused.file.location}`,
      )
      expect(inverseOf(focusedSecond)).toBe(`    ${focused.reason}`)
      expect(codesAt(focusedFirst, '[unreadable]')).toStrictEqual(
        new Set(colour ? [1, 7, 91] : [1, 7]),
      )
      expect(codesAt(focusedSecond, focused.reason)).toStrictEqual(
        new Set([2, 7]),
      )
      const other = await drawn(otherFile)
      const [first, second] = other.lines
      expect(codesAt(first, '[unreadable]')).toStrictEqual(
        new Set(colour ? [1, 91] : [1]),
      )
      expect(codesAt(second, other.reason)).toStrictEqual(new Set([2]))
    },
  )

  it.each([{ colour: true }, { colour: false }])(
    'colour $colour: the `Cannot open —` note is bold red, one space in',
    async ({ colour }) => {
      const screen = await listed({ listing: unreadables, colour })
      await waitFor(() => expect(screen.plain()).toContain('[unreadable]'))
      screen.stdin.write(ENTER)
      await waitFor(() =>
        expect(screen.lines().at(-1)).toContain('Cannot open — '),
      )
      expect(codesAt(screen.raw().at(-1) ?? '', 'Cannot open')).toStrictEqual(
        new Set(colour ? [1, 91] : [1]),
      )
      expect(screen.lines().at(-1)).toMatch(/^ {2}Cannot open — /u)
    },
  )
})

describe('the screen: the scroll status', () => {
  it.each([
    { shown: 'three rows, all in view', listing, status: '▲ 1–3 of 3 ▼' },
    {
      shown: 'a Consultation and two Unreadable rows',
      listing: mixed,
      status: '▲ 1–3 of 3 ▼',
    },
    {
      shown: 'a filter keeping two',
      listing,
      typed: 'will',
      status: '▲ 1–2 of 2 ▼',
    },
    {
      shown: 'a filter keeping none',
      listing,
      typed: 'zzz',
      status: '▲ 0–0 of 0 ▼',
    },
  ])(
    '$shown: the key line starts `$status`, three spaces, then the hints',
    async ({ listing: shown, typed, status }) => {
      const screen =
        typed === undefined
          ? await listed({ listing: shown })
          : await filtered(typed, { listing: shown })
      await waitFor(() =>
        expect(screen.lines().at(-2)).toMatch(keyLineFrom(status)),
      )
    },
  )

  it.each([
    { shown: 'all in view', listing, colour: true, grey: true },
    { shown: 'more than in view', listing: six, colour: true, grey: false },
    { shown: 'all in view', listing, colour: false, grey: false },
  ])(
    '$shown, colour $colour: the arrows grey $grey',
    async ({ listing: shown, colour, grey }) => {
      const screen = await listed({ listing: shown, colour })
      await waitFor(() => expect(screen.lines().at(-2)).toMatch(/^ {2}▲ /u))
      const keyLine = screen.raw().at(-2) ?? ''
      for (const arrow of ['▲', '▼'])
        expect(codesAt(keyLine, arrow).has(90)).toBe(grey)
    },
  )

  it('the empty Journal has no status; its key line starts one space in, over a blank bottom line', async () => {
    const screen = await listed({ listing: emptyJournal })
    await waitFor(() => expect(screen.lines().at(-2)).toMatch(/^ {2}\S/u))
    expect(screen.plain()).not.toContain('▲')
    expect(screen.lines().at(-1)?.trim()).toBe('')
  })
})

// --- The wording ----------------------------------------------------------

const listHints = (escape: string): string =>
  `↑/↓ nav · PgUp/PgDn page · g/G first/last · Enter load · / filter · r record · ^D delete · Esc ${escape}`

describe('the screen: the key line’s words', () => {
  // 120 columns, so the list's line is not cut at its end.
  it.each([
    {
      shown: listing,
      escapeTo: 'quit',
      keyLine: `▲ 1–3 of 3 ▼   ${listHints('quit')}`,
    },
    {
      shown: listing,
      escapeTo: 'Home',
      keyLine: `▲ 1–3 of 3 ▼   ${listHints('Home')}`,
    },
    { shown: emptyJournal, escapeTo: 'quit', keyLine: 'r record · Esc quit' },
    { shown: emptyJournal, escapeTo: 'Home', keyLine: 'r record · Esc Home' },
  ] as const)(
    'opened to Escape to $escapeTo: " $keyLine"',
    async ({ shown, escapeTo, keyLine }) => {
      const screen = await listed({ listing: shown, escapeTo, columns: 120 })
      await waitFor(() =>
        expect(screen.lines().at(-2)?.trimEnd()).toBe(`  ${keyLine}`),
      )
    },
  )

  it('an opened Consultation’s key line ends `Esc back to the Journal`', async () => {
    const open = vi.fn<JournalSteps['open']>(() =>
      Promise.resolve({
        outcome: 'opened' as const,
        consultation: granary.consultation,
        sections: inkSectionsFixture('ink-recorded-moment.json'),
        file: granary.file,
      }),
    )
    // 120 columns, so the line is not cut before the scroll status.
    const screen = await listed({ open, columns: 120 })
    await waitFor(() => expect(screen.plain()).toContain(granary.file))
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain('Tab switch'))
    expect(screen.plain()).toContain(' · g/G ends · Esc back to the Journal')
  })
})

describe('the screen: the empty Journal', () => {
  it.each([{ colour: true }, { colour: false }])(
    'colour $colour: its two lines centred between the title and the key line, the first plain, the second dim',
    async ({ colour }) => {
      // 80 by 13: ten rows between the title and the key line, four blank
      // above the two lines and four below.
      const screen = await listed({ listing: emptyJournal, colour, rows: 13 })
      const words = [
        'No consultations yet.',
        'Run hexagram-random, hexagram-interactive or hexagram-manual first.',
      ]
      await waitFor(() => expect(screen.lines()[5]).toContain(words[0]))
      const lines = screen.lines()
      for (const [at, text] of words.entries()) {
        const line = lines[5 + at] ?? ''
        expect(line.trim()).toBe(text)
        // Centred on the 80 columns to within one column either way.
        const left = line.length - line.trimStart().length
        expect(Math.abs(2 * left + text.length - 80)).toBeLessThanOrEqual(2)
      }
      for (const at of [1, 2, 3, 4, 7, 8, 9, 10])
        expect(lines[at]?.trim(), String(at)).toBe('')
      expect(codesAt(screen.raw()[5] ?? '', 'No')).toStrictEqual(new Set())
      expect(codesAt(screen.raw()[6] ?? '', 'Run')).toStrictEqual(new Set([2]))
    },
  )
})
