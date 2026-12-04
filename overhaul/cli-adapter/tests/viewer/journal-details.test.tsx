import {
  isConsultationId,
  type ConsultationId,
} from '@hexagram/consultation-journal/consultation-id'
import { isDay } from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { JournalBrowser } from '#src/viewer/journal-browser.js'
import type {
  ConsultationRow,
  JournalListing,
  JournalSteps,
} from '#src/viewer/journal-flow.js'
import type { EscapeTo } from '#src/viewer/viewer-wording.js'

import { plainFrame, renderAt } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { ARROW_DOWN, ESCAPE } from '../support/keystrokes.js'

// The Journal browser's filter (CLI manual, section 6.7), as the legacy
// app drew it: a blank row, the filter row, a blank row, the rows below
// them. The filter row is `Filter ` dim, the text bold, the cursor `_`,
// and the count dim at the inner width's end; a text too long for the row
// is cut at its start with `…`, so the cursor and the count stay. `Escape`
// with text typed clears it, the filter still open; on an empty filter it
// closes it; the focused row stays focused both times. Under NO_COLOR the
// bold and dim stay (ADR-0010).
//
// Drawn by ink-testing-library at 80 by 12, or 14, over a listing the test
// gives, with steps that fail the row if run; no Journal is read and no bin is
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

/** A Recorded Consultation's row, 乾之乾, on 2026-11-`day`. */
function row(suffix: string, day: number, text: string): ConsultationRow {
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
      transformation: [7, 7, 7, 7, 7, 7],
    },
    standing: { receivedSequenceNumber: 1, name: '乾' },
    emerging: undefined,
    file: `/journal/2026-11-0${day}--${id}.md`,
  }
}

// Newest first. "will" keeps the last two; "greyfen" the first.
// Each Query fits the row at 80 columns: 77 less the marker and the date.
const granary = row('0001', 9, 'Should the granary at Greyfen Hold be rebuilt?')
const embassy = row('0002', 8, "Will Steward Aelric's embassy succeed?")
const festival = row('0003', 7, 'Will the festival at Thornbury draw guilds?')
const listing: JournalListing = {
  rows: [granary, embassy, festival],
  unreadable: [],
}
const queries = listing.rows.map((each) => each.consultation.query)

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

/** The list at 80 by `rows`, its filter open with `typed` in it. */
async function filtered(
  typed: string,
  options: {
    readonly colour?: boolean
    readonly escapeTo?: EscapeTo
    readonly rows?: number
  } = {},
) {
  const onReady = vi.fn()
  const onEnd = vi.fn()
  const screen = await renderAt(
    <JournalBrowser
      listing={listing}
      steps={steps}
      colour={options.colour ?? true}
      escapeTo={options.escapeTo}
      wrapWidth={80}
      signals={{ on: vi.fn(), off: vi.fn() }}
      onEnd={onEnd}
      onRecordDiscarded={vi.fn()}
      onReady={onReady}
    />,
    80,
    options.rows ?? 12,
  )
  unmounts.push(screen.unmount)
  await waitForReady(onReady)
  const raw = (): readonly string[] => (screen.lastFrame() ?? '').split('\n')
  const lines = () => raw().map(plainFrame)
  const plain = () => lines().join('\n')
  screen.stdin.write('/')
  await waitFor(() => expect(plain()).toContain('3 matches'))
  await yieldMacrotask()
  if (typed !== '') {
    screen.stdin.write(typed)
    // Every text typed here keeps fewer than all three.
    await waitFor(() => expect(plain()).not.toContain('3 matches'))
    await yieldMacrotask()
  }
  return { ...screen, onEnd, raw, lines, plain }
}

/** The bold and dim in force where `text` starts on a frame's row. */
function styleAt(raw: string, text: string) {
  const at = plainFrame(raw).indexOf(text)
  if (at === -1) throw new Error(`"${text}" is not on the row`)
  const active = new Set<number>()
  let seen = 0
  // oxlint-disable-next-line no-control-regex
  for (const part of raw.split(/(\u001B\[[\d;]*m)/u)) {
    // oxlint-disable-next-line no-control-regex
    const code = /^\u001B\[([\d;]*)m$/u.exec(part)
    if (code === null) {
      if (seen + part.length > at)
        return { bold: active.has(1), dim: active.has(2) }
      seen += part.length
      continue
    }
    for (const each of (code[1] || '0').split(';').map(Number)) {
      if (each === 0) active.clear()
      else if (each === 22) for (const off of [1, 2]) active.delete(off)
      else active.add(each)
    }
  }
  throw new Error(`"${text}" was not reached`)
}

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
