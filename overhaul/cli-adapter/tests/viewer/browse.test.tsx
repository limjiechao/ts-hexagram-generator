import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import {
  isConsultationId,
  type ConsultationId,
} from '@hexagram/consultation-journal/consultation-id'
import {
  isDay,
  isUtcOffset,
  type DivinedAt,
  type Moment,
} from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import type { UnreadableFile } from '@hexagram/consultation-journal/unreadable-file'
import type { Transformation } from '@hexagram/oracle/transformation'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import {
  consultationFileName,
  markdownConsultationStore,
} from '@hexagram/store-markdown/markdown-consultation-store'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import * as historyCommand from '#src/commands/hexagram-history.js'
import { historyFullScreenRun } from '#src/commands/history-full-screen.js'
import {
  journalFailureLine,
  unreadableReasonText,
} from '#src/commands/maintenance-reports.js'
import {
  portFailureLine,
  stdoutUnwritableLine,
} from '#src/commands/plain-casting-wording.js'
import { markdownBodyRenderer } from '#src/readout/markdown-body.js'
import { textWidth } from '#src/readout/text-width.js'
import {
  JournalBrowser,
  type JournalBrowserProps,
} from '#src/viewer/journal-browser.js'
import type {
  ConsultationRow,
  JournalListing,
  JournalSteps,
} from '#src/viewer/journal-flow.js'
import {
  emptyJournalLines,
  journalKeyHints,
  noMatchLine,
  recordTitle,
} from '#src/viewer/journal-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
  deferred,
  expectWrittenBelowTheScreen,
  fullScreenTerminal,
  type Terminal,
} from '../support/full-screen-terminal.js'
import {
  colourParameters,
  fitsTerminal,
  plainFrame,
  renderAt,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  ARROW_LEFT,
  ARROW_RIGHT,
  ARROW_UP,
  BACKSPACE,
  CTRL_C,
  ENTER,
  ESCAPE,
  TAB,
} from '../support/keystrokes.js'
import {
  brokenPipe,
  filesIn,
  idDraws,
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
} from '../support/plain-casting-ports.js'

// `hexagram-history`'s browse list (CLI manual, sections 5 and 6.7), in two
// parts. First the screens, `JournalBrowser`, drawn by ink-testing-library
// over a listing the test gives and steps that fail the row if any is run,
// since browsing the list opens, deletes and records nothing. Then the run,
// `historyFullScreenRun` and the command's entry point, driven in process
// on a recording terminal over the real Markdown Store in a fresh folder
// under the system's temporary directory, never the repository's own
// Journal, and the bundled Catalogue. Every key waits for a witness
// (ADR-0012), and a macrotask passes before the first key on a newly drawn
// filter row; no bin is run. Every Query, Id and file name is invented.

// Ink's colour library reads FORCE_COLOR once, when first loaded; the
// package's test script sets it, and this sets it too for a bare `vitest
// run`, so a row under `NO_COLOR` proves the colour is left out.
await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const PAGE_DOWN = '\u001B[6~'
const PAGE_UP = '\u001B[5~'
const CTRL_D = '\u0004'

const replacement = '�'

const line = (text: string): string => `${text}\n`

// --- Invented Consultations and Unreadable files -------------------------

function consultationId(suffix: string): ConsultationId {
  const text = `01M6E6AHA84T7V2M5N6P0R${suffix.padStart(4, '0')}`
  if (!isConsultationId(text)) throw new Error(`${text} is no ULID`)
  return text
}

/** A Moment at a wall-clock time in `offset`, from its UTC instant. */
function moment(utcMilliseconds: number, offset: string): Moment {
  if (!isUtcOffset(offset)) throw new Error(`${offset} is no offset`)
  return { precision: 'moment', epochMilliseconds: utcMilliseconds, offset }
}

function day(year: number, month: number, dayOfMonth: number): DivinedAt {
  const value = { precision: 'day', year, month, day: dayOfMonth } as const
  if (!isDay(value)) throw new Error('no such day')
  return value
}

function recorded(
  suffix: string,
  divinedAt: DivinedAt,
  text: string,
  transformation: Transformation,
): RecordedConsultation {
  if (!isQuery(text)) throw new Error('a blank Query')
  return {
    origin: 'recorded',
    id: consultationId(suffix),
    query: text,
    divinedAt,
    transformation,
  }
}

const granaryQuery =
  'Should the granary at Greyfen Hold be rebuilt before winter?'
const embassyQuery = "Will Steward Aelric's embassy to Westmill succeed?"
const festivalQuery = 'Will the Élan festival at Thornbury draw the guilds?'

// 乾之姤: Line 1 moving. 2026-11-02 21:14 at +08:00.
const granary = recorded(
  '0003',
  moment(Date.UTC(2026, 10, 2, 13, 14), '+08:00'),
  granaryQuery,
  [9, 7, 7, 7, 7, 7],
)
// 坤之坤, dated to the day only.
const embassy = recorded(
  '0002',
  day(2026, 10, 28),
  embassyQuery,
  [8, 8, 8, 8, 8, 8],
)
// 乾之坤, every Line moving. 2026-10-20 09:05 at -05:00.
const festival = recorded(
  '0001',
  moment(Date.UTC(2026, 9, 20, 14, 5), '-05:00'),
  festivalQuery,
  [9, 9, 9, 9, 9, 9],
)

const granaryRow: ConsultationRow = {
  consultation: granary,
  standing: { receivedSequenceNumber: 1, name: '乾' },
  emerging: { receivedSequenceNumber: 44, name: '姤' },
  file: `/journal/${consultationFileName(granary)}`,
}
const embassyRow: ConsultationRow = {
  consultation: embassy,
  standing: { receivedSequenceNumber: 2, name: '坤' },
  emerging: undefined,
  file: `/journal/${consultationFileName(embassy)}`,
}
const festivalRow: ConsultationRow = {
  consultation: festival,
  standing: { receivedSequenceNumber: 1, name: '乾' },
  emerging: { receivedSequenceNumber: 2, name: '坤' },
  file: `/journal/${consultationFileName(festival)}`,
}

const doesNotReplay: UnreadableFile = {
  location: '2026-10-01--01M6E6AHA84T7V2M5N6P0R1S2K.md',
  reason: { kind: 'casting-does-not-replay' },
}

/** Each row's two lines, as manual section 5 shows them. */
const granaryHeadline = `[2026-11-02 21:14] ${granaryQuery}`
const granaryHexagrams = '    #1 乾  ──▶ #44 姤'
const embassyHeadline = `[2026-10-28]       ${embassyQuery}`
const embassyHexagrams = '    #2 坤'
const festivalHeadline = `[2026-10-20 09:05] ${festivalQuery}`
const festivalHexagrams = '    #1 乾  ──▶ #2 坤'
const doesNotReplayRow = [
  `[unreadable] ${doesNotReplay.location}`,
  `    ${unreadableReasonText(doesNotReplay.reason)}`,
] as const

const listing: JournalListing = {
  rows: [granaryRow, embassyRow, festivalRow],
  unreadable: [doesNotReplay],
}
const emptyListing: JournalListing = { rows: [], unreadable: [] }

/** Three Unreadable files, so a footer note names which row is focused. */
const unreadableNames = [
  '2026-10-01--01M6E6AHA84T7V2M5N6P0R0AAA.md',
  '2026-10-02--01M6E6AHA84T7V2M5N6P0R0BBB.md',
  '2026-10-03--01M6E6AHA84T7V2M5N6P0R0CCC.md',
] as const
const [firstName, secondName, lastName] = unreadableNames
const unreadableOnly: JournalListing = {
  rows: [],
  unreadable: unreadableNames.map((location) => ({
    location,
    reason: { kind: 'no-frontmatter' as const },
  })),
}

const cannotDelete = (location: string): string =>
  `Cannot delete — ${location} is an Unreadable file; deal with it by hand.`
const cannotOpen = (reason: string): string => `Cannot open — ${reason}`

// --- The screens ----------------------------------------------------------

const unrun = (step: string) => (): never => {
  throw new Error(`the list ran the ${step} step`)
}

/** Steps that fail the row if run: browsing the list runs none. */
function unrunSteps() {
  return {
    list: vi.fn<JournalSteps['list']>(unrun('list')),
    open: vi.fn<JournalSteps['open']>(unrun('open')),
    remove: vi.fn<JournalSteps['remove']>(unrun('remove')),
    currentOffset: vi.fn<JournalSteps['currentOffset']>(unrun('offset')),
    recordReadout: vi.fn<JournalSteps['recordReadout']>(unrun('Readout')),
    record: vi.fn<JournalSteps['record']>(unrun('record')),
  }
}

function interruptSource() {
  const listeners = new Set<() => void>()
  return {
    signals: {
      on: (_event: 'SIGINT', listener: () => void) => {
        listeners.add(listener)
      },
      off: (_event: 'SIGINT', listener: () => void) => {
        listeners.delete(listener)
      },
    },
    interrupt: () => {
      for (const listener of Array.from(listeners)) listener()
    },
    listening: () => listeners.size,
  }
}

/** Draws the screens over `shown` at `columns` by `rows` and waits for the list's keys. */
async function mountBrowser(
  shown: JournalListing,
  options: {
    readonly columns?: number
    readonly rows?: number
    readonly colour?: boolean
  } = {},
) {
  const steps = unrunSteps()
  const interrupts = interruptSource()
  const onReady = vi.fn()
  const props: JournalBrowserProps = {
    listing: shown,
    steps,
    colour: options.colour ?? true,
    wrapWidth: 120,
    signals: interrupts.signals,
    onEnd: vi.fn(),
    onReady,
    onScreenReady: vi.fn(),
    onConfirmationReady: vi.fn(),
  }
  const screen = await renderAt(
    <JournalBrowser {...props} />,
    options.columns ?? 120,
    options.rows ?? 40,
  )
  await waitForReady(onReady)
  const frame = (): string => screen.lastFrame() ?? ''
  const plain = (): string => plainFrame(frame())
  const lines = (): readonly string[] => plain().split('\n')
  return {
    ...screen,
    props,
    steps,
    interrupts,
    frame,
    plain,
    lines,
    /** Writes `keys`, each its own chunk, a macrotask between them. */
    press: async (...keys: readonly string[]) => {
      for (const [index, key] of keys.entries()) {
        if (index > 0) await yieldMacrotask()
        screen.stdin.write(key)
      }
    },
  }
}

type Browser = Awaited<ReturnType<typeof mountBrowser>>

const mountedBrowsers: Browser[] = []

afterEach(() => {
  for (const each of mountedBrowsers.splice(0)) each.unmount()
})

async function browse(
  shown: JournalListing,
  options?: Parameters<typeof mountBrowser>[1],
): Promise<Browser> {
  const browser = await mountBrowser(shown, options)
  mountedBrowsers.push(browser)
  return browser
}

/** The index of the first line holding `text`, or -1. */
const lineIndex = (lines: readonly string[], text: string): number =>
  lines.findIndex((each) => each.includes(text))

/** Every step left unrun, and the screens not ended. */
function expectNothingRun(browser: Browser): void {
  for (const step of Object.values(browser.steps))
    expect(step).not.toHaveBeenCalled()
  expect(browser.props.onEnd).not.toHaveBeenCalled()
}

/** Opens the filter and waits for its row, then a macrotask for its keys. */
async function openFilter(browser: Browser): Promise<void> {
  browser.stdin.write('/')
  await waitFor(() => expect(browser.plain()).toContain('Filter:'))
  await yieldMacrotask()
}

/**
 * The focused Unreadable row's file, as `Ctrl+D` names it, once the note
 * any earlier key left is gone.
 */
async function focusedName(browser: Browser): Promise<string> {
  await waitFor(() => expect(browser.plain()).not.toContain('Cannot delete'))
  await yieldMacrotask()
  browser.stdin.write(CTRL_D)
  return waitFor(() => {
    const found = /Cannot delete — (\S+) is an Unreadable file/u.exec(
      browser.plain(),
    )
    if (found?.[1] === undefined) throw new Error('no cannotDelete note yet')
    return found[1]
  })
}

describe('the list: its title', () => {
  it.each([
    {
      shown: 'two kinds, plural and singular',
      listing,
      title: 'Journal · 3 consultations · 1 unreadable',
    },
    {
      shown: 'one Consultation and no Unreadable file',
      listing: { rows: [granaryRow], unreadable: [] },
      title: 'Journal · 1 consultation · 0 unreadable',
    },
    {
      shown: 'no Consultation and three Unreadable files',
      listing: unreadableOnly,
      title: 'Journal · 0 consultations · 3 unreadable',
    },
    {
      shown: 'an empty Journal',
      listing: emptyListing,
      title: 'Journal · 0 consultations · 0 unreadable',
    },
  ])('$shown: "$title"', async ({ listing: shown, title }) => {
    const browser = await browse(shown)
    await waitFor(() => expect(browser.plain()).toContain(title))
  })

  it('counts the whole Journal while the filter narrows the rows', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    browser.stdin.write('granary')
    await waitFor(() => expect(browser.plain()).toContain('1 match'))
    expect(browser.plain()).toContain(
      'Journal · 3 consultations · 1 unreadable',
    )
  })
})

describe('the list: its rows', () => {
  it('shows each Consultation in two lines, in the listing’s order, newest first, then the Unreadable rows', async () => {
    const browser = await browse(listing)
    await waitFor(() => expect(browser.plain()).toContain(doesNotReplayRow[1]))
    const lines = browser.lines()
    const order = [
      granaryHeadline,
      granaryHexagrams,
      embassyHeadline,
      embassyHexagrams,
      festivalHeadline,
      festivalHexagrams,
      ...doesNotReplayRow,
    ].map((text) => lineIndex(lines, text))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect(order).toEqual(order.toSorted((left, right) => left - right))
    // Each row's second line comes right under its first.
    for (let at = 0; at < order.length; at += 2)
      expect(order[at + 1]).toBe((order[at] ?? -2) + 1)
  })

  it('names the Standing Hexagram alone, with no arrow, when no Line moves', async () => {
    const browser = await browse(listing)
    await waitFor(() => expect(browser.plain()).toContain(embassyHeadline))
    const hexagrams =
      browser.lines()[lineIndex(browser.lines(), embassyHeadline) + 1]
    expect(hexagrams?.trimEnd().endsWith(embassyHexagrams)).toBe(true)
    expect(hexagrams).not.toContain('──▶')
  })

  it('pads a date-only Divined At so each Query starts in one column', async () => {
    const browser = await browse(listing)
    await waitFor(() => expect(browser.plain()).toContain(embassyHeadline))
    const lines = browser.lines()
    const queryColumn = (headline: string, query: string): number => {
      const shown = lines[lineIndex(lines, headline)] ?? ''
      return textWidth(shown.slice(0, shown.indexOf(query)))
    }
    expect(queryColumn(embassyHeadline, embassyQuery)).toBe(
      queryColumn(granaryHeadline, granaryQuery),
    )
  })

  it('cuts a Query too long for the row at its end with …, within the terminal', async () => {
    const browser = await browse(listing, { columns: 60 })
    await waitFor(() =>
      expect(browser.plain()).toContain(
        '[2026-11-02 21:14] Should the granary',
      ),
    )
    const lines = browser.lines()
    const headline =
      lines[lineIndex(lines, '[2026-11-02 21:14] Should the granary')] ?? ''
    expect(headline).toContain('…')
    expect(headline).not.toContain('winter?')
    expect(fitsTerminal(browser.frame(), 60, 40)).toBe(true)
  })

  it.each([
    {
      shown: 'an escape sequence, each control character as U+FFFD',
      query: 'Will the granary\u001B]0;owned\u0007 hold?',
      expected: `Will the granary${replacement}]0;owned${replacement} hold?`,
    },
    {
      shown: 'a tab as U+FFFD',
      query: 'Will the weir\thold?',
      expected: `Will the weir${replacement}hold?`,
    },
    {
      shown: 'each run of line breaks as one space',
      query: 'Should the guild keep its old ledger?\r\nOr start\n\na new one?',
      expected: 'Should the guild keep its old ledger? Or start a new one?',
    },
    {
      shown: 'a lone CR as one space',
      query: 'Should the guild keep its ledger?\rOr not?',
      expected: 'Should the guild keep its ledger? Or not?',
    },
  ])('shows a Query on one line: $shown', async ({ query, expected }) => {
    const row: ConsultationRow = {
      ...granaryRow,
      consultation: recorded(
        '0003',
        granary.divinedAt,
        query,
        granary.transformation,
      ),
    }
    const browser = await browse({ rows: [row], unreadable: [] })
    await waitFor(() =>
      expect(browser.plain()).toContain(`[2026-11-02 21:14] ${expected}`),
    )
    expect(browser.frame()).not.toContain('\u001B]')
    expect(browser.frame()).not.toContain('\u0007')
    expect(browser.frame()).not.toContain('\t')
  })

  it('shows an Unreadable file’s name with each control character as U+FFFD', async () => {
    const browser = await browse({
      rows: [],
      unreadable: [
        {
          location: '2026-10-01--\u001B[2Jodd.md',
          reason: { kind: 'not-yaml' },
        },
      ],
    })
    await waitFor(() =>
      expect(browser.plain()).toContain(
        `[unreadable] 2026-10-01--${replacement}[2Jodd.md`,
      ),
    )
    expect(browser.frame()).not.toContain('\u001B[2J')
  })
})

describe('the list: an empty Journal', () => {
  it('shows the empty-Journal text and its key hints in the list’s place', async () => {
    const browser = await browse(emptyListing)
    await waitFor(() => {
      for (const text of emptyJournalLines)
        expect(browser.plain()).toContain(text)
    })
    expect(browser.plain()).toContain(journalKeyHints.empty)
    expect(browser.plain()).not.toContain(journalKeyHints.list)
  })

  it.each([
    { key: 'Enter', bytes: ENTER },
    { key: 'Ctrl+D', bytes: CTRL_D },
  ])('$key does nothing', async ({ bytes }) => {
    const browser = await browse(emptyListing)
    await waitFor(() =>
      expect(browser.plain()).toContain(emptyJournalLines[0] ?? 'no text'),
    )
    const before = browser.frame()
    browser.stdin.write(bytes)
    await yieldMacrotask()
    expect(browser.frame()).toBe(before)
    expectNothingRun(browser)
    expect(browser.props.onConfirmationReady).not.toHaveBeenCalled()
  })
})

describe('the list: its key hints', () => {
  it('shows the list’s hints, then the filter’s while it is open', async () => {
    const browser = await browse(listing)
    await waitFor(() => expect(browser.plain()).toContain(journalKeyHints.list))
    await openFilter(browser)
    await waitFor(() =>
      expect(browser.plain()).toContain(journalKeyHints.filtering),
    )
    expect(browser.plain()).not.toContain(journalKeyHints.list)
  })
})

describe('the list: moving the focus', () => {
  it('↓ moves to the next row and wraps from the last to the first', async () => {
    const browser = await browse(unreadableOnly)
    await browser.press(ARROW_DOWN)
    expect(await focusedName(browser)).toBe(secondName)
    await browser.press(ARROW_DOWN)
    expect(await focusedName(browser)).toBe(lastName)
    await browser.press(ARROW_DOWN)
    expect(await focusedName(browser)).toBe(firstName)
  })

  it('↑ wraps from the first row to the last, then moves up', async () => {
    const browser = await browse(unreadableOnly)
    await browser.press(ARROW_UP)
    expect(await focusedName(browser)).toBe(lastName)
    await browser.press(ARROW_UP)
    expect(await focusedName(browser)).toBe(secondName)
  })

  it('G jumps to the last row and g to the first', async () => {
    const browser = await browse(unreadableOnly)
    await browser.press('G')
    expect(await focusedName(browser)).toBe(lastName)
    await browser.press('g')
    expect(await focusedName(browser)).toBe(firstName)
  })

  it('PgDn stops at the last row and PgUp at the first, never wrapping', async () => {
    const browser = await browse(unreadableOnly)
    await browser.press(PAGE_DOWN, PAGE_DOWN, PAGE_DOWN)
    expect(await focusedName(browser)).toBe(lastName)
    await browser.press(PAGE_DOWN)
    expect(await focusedName(browser)).toBe(lastName)
    await browser.press(PAGE_UP, PAGE_UP, PAGE_UP)
    expect(await focusedName(browser)).toBe(firstName)
    await browser.press(PAGE_UP)
    expect(await focusedName(browser)).toBe(firstName)
  })
})

describe('the list: the filter', () => {
  it('/ opens it, its row reading "Filter: " with the count of Consultations it keeps', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    await waitFor(() => expect(browser.plain()).toContain('3 matches'))
  })

  it('narrows the rows, as each key is typed, to the Consultations whose Query contains it, ignoring case', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    await browser.press('W', 'I', 'L', 'L')
    await waitFor(() => {
      expect(browser.plain()).toContain('Filter: WILL')
      expect(browser.plain()).toContain('2 matches')
    })
    expect(browser.plain()).toContain(embassyHeadline)
    expect(browser.plain()).toContain(festivalHeadline)
    expect(browser.plain()).not.toContain(granaryHeadline)
    await browser.press('o', 'w')
    await waitFor(() => expect(browser.plain()).toContain('No Consultation'))
  })

  it('shows "1 match" for one', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    browser.stdin.write('greyfen')
    await waitFor(() => expect(browser.plain()).toContain('1 match'))
    expect(browser.plain()).not.toContain('1 matches')
    expect(browser.plain()).toContain(granaryHeadline)
    expect(browser.plain()).not.toContain(embassyHeadline)
  })

  it('takes every printable key, those the list itself uses among them', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    await browser.press('G', 'g', 'r', '/', 'q', ' ')
    await waitFor(() => expect(browser.plain()).toContain('Filter: Ggr/q '))
    expect(browser.plain()).not.toContain(recordTitle)
    expectNothingRun(browser)
  })

  it('shows the no-match text with the Unreadable rows still listed', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    browser.stdin.write('Ostmere')
    await waitFor(() => expect(browser.plain()).toContain(noMatchLine))
    expect(browser.plain()).toContain(doesNotReplayRow[0])
    expect(browser.plain()).toContain(doesNotReplayRow[1])
    for (const headline of [granaryHeadline, embassyHeadline, festivalHeadline])
      expect(browser.plain()).not.toContain(headline)
  })

  it('one Escape clears and closes it, every row back; a second quits', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    browser.stdin.write('greyfen')
    await waitFor(() => expect(browser.plain()).toContain('1 match'))
    browser.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(browser.plain()).not.toContain('Filter:')
      expect(browser.plain()).toContain(embassyHeadline)
      expect(browser.plain()).toContain(journalKeyHints.list)
    })
    expect(browser.props.onEnd).not.toHaveBeenCalled()
    await yieldMacrotask()
    browser.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(browser.props.onEnd).toHaveBeenCalledWith({ ending: 'quit' }),
    )
    expect(browser.props.onEnd).toHaveBeenCalledTimes(1)
  })

  it.each([
    {
      shown: 'a run of line breaks as one space',
      chunk: 'granary\r\n\r\nat',
      typed: 'granary at',
    },
    { shown: 'a tab as one space', chunk: 'granary\tat', typed: 'granary at' },
    {
      shown: 'any other control character dropped',
      chunk: 'gran\u0007ary',
      typed: 'granary',
    },
  ])(
    'types a pasted chunk by the Query box’s rule: $shown',
    async ({ chunk, typed }) => {
      const browser = await browse(listing)
      await openFilter(browser)
      browser.stdin.write(chunk)
      await waitFor(() => {
        expect(browser.plain()).toContain(`Filter: ${typed}`)
        expect(browser.plain()).toContain('1 match')
      })
      expect(browser.plain()).toContain(granaryHeadline)
    },
  )

  it.each([
    { key: 'Enter', bytes: ENTER },
    { key: 'Ctrl+D', bytes: CTRL_D },
  ])(
    '$key while it matches no Consultation and no Unreadable row is listed does nothing',
    async ({ bytes }) => {
      const browser = await browse({ rows: listing.rows, unreadable: [] })
      await openFilter(browser)
      browser.stdin.write('Ostmere')
      await waitFor(() => expect(browser.plain()).toContain(noMatchLine))
      await yieldMacrotask()
      const before = browser.frame()
      browser.stdin.write(bytes)
      await yieldMacrotask()
      expect(browser.frame()).toBe(before)
      expectNothingRun(browser)
      expect(browser.props.onConfirmationReady).not.toHaveBeenCalled()
    },
  )
})

describe('the list: the filter, further', () => {
  it('shows "0 matches" beside the no-match text', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    browser.stdin.write('Ostmere')
    await waitFor(() => {
      expect(browser.plain()).toContain(noMatchLine)
      expect(browser.plain()).toContain('0 matches')
    })
  })

  it('PgDn and PgUp move the focus while it is open, stopping at the ends', async () => {
    const browser = await browse(unreadableOnly)
    await openFilter(browser)
    await browser.press(PAGE_DOWN, PAGE_DOWN, PAGE_DOWN)
    expect(await focusedName(browser)).toBe(lastName)
    await browser.press(PAGE_UP, PAGE_UP, PAGE_UP)
    expect(await focusedName(browser)).toBe(firstName)
    expect(browser.plain()).toContain('Filter:')
  })

  it('Backspace on it empty leaves it open and changes nothing', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    await waitFor(() => expect(browser.plain()).toContain('3 matches'))
    const before = browser.frame()
    browser.stdin.write(BACKSPACE)
    await yieldMacrotask()
    expect(browser.frame()).toBe(before)
    expect(browser.plain()).toContain('Filter:')
    expect(browser.plain()).toContain(journalKeyHints.filtering)
    expectNothingRun(browser)
  })
})

describe('the list: an Unreadable row opens and deletes nothing', () => {
  it('Enter on it shows "Cannot open — <reason>" in the footer, and opens nothing', async () => {
    const browser = await browse(listing)
    await browser.press('G')
    await yieldMacrotask()
    browser.stdin.write(ENTER)
    await waitFor(() =>
      expect(browser.plain()).toContain(
        cannotOpen('its Casting does not replay to its Transformation'),
      ),
    )
    expectNothingRun(browser)
  })

  it('Ctrl+D on it names its whole file in the footer, asks nothing, and deletes nothing', async () => {
    const browser = await browse(listing)
    await browser.press('G')
    await yieldMacrotask()
    browser.stdin.write(CTRL_D)
    await waitFor(() =>
      expect(browser.plain()).toContain(cannotDelete(doesNotReplay.location)),
    )
    expectNothingRun(browser)
    expect(browser.props.onConfirmationReady).not.toHaveBeenCalled()
  })

  it('Ctrl+D names a file holding a control character with it shown as U+FFFD', async () => {
    const browser = await browse({
      rows: [],
      unreadable: [
        {
          location: '2026-10-01--\u001B[2Jodd.md',
          reason: { kind: 'not-yaml' },
        },
      ],
    })
    browser.stdin.write(CTRL_D)
    await waitFor(() =>
      expect(browser.plain()).toContain(
        cannotDelete(`2026-10-01--${replacement}[2Jodd.md`),
      ),
    )
    expect(browser.frame()).not.toContain('\u001B[2J')
  })

  it('Enter on a duplicate shows a control character in the first file’s name as U+FFFD in the note', async () => {
    const browser = await browse({
      rows: [],
      unreadable: [
        {
          location: '2026-10-02--01M6E6AHA84T7V2M5N6P0R1S2M.md',
          reason: {
            kind: 'duplicate-id',
            firstLocation: '2026-10-01--\u001B[2Jfirst.md',
          },
        },
      ],
    })
    browser.stdin.write(ENTER)
    await waitFor(() =>
      expect(browser.plain()).toContain(
        cannotOpen(
          `its Consultation Id is already held by 2026-10-01--${replacement}[2Jfirst.md`,
        ),
      ),
    )
    expect(browser.frame()).not.toContain('\u001B[2J')
    expectNothingRun(browser)
  })

  it('the note goes at the next key', async () => {
    const browser = await browse(listing)
    await browser.press('G')
    await yieldMacrotask()
    browser.stdin.write(ENTER)
    await waitFor(() => expect(browser.plain()).toContain('Cannot open'))
    await yieldMacrotask()
    browser.stdin.write(ARROW_UP)
    await waitFor(() => expect(browser.plain()).not.toContain('Cannot open'))
  })
})

describe('the list: any key clears a footer note', () => {
  it.each([
    { key: 'x', bytes: 'x' },
    { key: '←', bytes: ARROW_LEFT },
    { key: '→', bytes: ARROW_RIGHT },
    { key: 'Tab', bytes: TAB },
  ])(
    '$key, which the list does not act on, clears the cannotOpen note and changes nothing else',
    async ({ bytes }) => {
      const browser = await browse(listing)
      await browser.press('G')
      await waitFor(() =>
        expect(browser.plain()).toContain(doesNotReplay.location),
      )
      await yieldMacrotask()
      const beforeNote = browser.frame()
      browser.stdin.write(ENTER)
      await waitFor(() => expect(browser.plain()).toContain('Cannot open'))
      await yieldMacrotask()
      browser.stdin.write(bytes)
      await waitFor(() => expect(browser.plain()).not.toContain('Cannot open'))
      expect(browser.frame()).toBe(beforeNote)
      expectNothingRun(browser)
    },
  )

  // The Record form is not yet drawn, so r only clears the note for now.
  it('r clears the cannotOpen note', async () => {
    const browser = await browse(listing)
    await browser.press('G')
    await yieldMacrotask()
    browser.stdin.write(ENTER)
    await waitFor(() => expect(browser.plain()).toContain('Cannot open'))
    await yieldMacrotask()
    browser.stdin.write('r')
    await waitFor(() => expect(browser.plain()).not.toContain('Cannot open'))
  })
})

describe('the list: its scrollbar', () => {
  /** The scrollbar's cells, top to bottom: each line's last track or handle cell. */
  const scrollbarCells = (plain: string): readonly string[] =>
    plain
      .split('\n')
      .map((each) => [...each].filter((cell) => cell === '░' || cell === '█'))
      .filter((cells) => cells.length > 0)
      .map((cells) => cells.at(-1) ?? '')

  it('five Consultations at 60×9: the handle at the top as it opens, and in the bottom cell after G', async () => {
    const more = (suffix: string, dayOfMonth: number): ConsultationRow => {
      const consultation = recorded(
        suffix,
        day(2026, 9, dayOfMonth),
        `Will the invented mill number ${suffix} turn?`,
        [7, 7, 7, 7, 7, 7],
      )
      return {
        consultation,
        standing: { receivedSequenceNumber: 1, name: '乾' },
        emerging: undefined,
        file: `/journal/${consultationFileName(consultation)}`,
      }
    }
    const five: JournalListing = {
      rows: [
        granaryRow,
        embassyRow,
        festivalRow,
        more('0009', 20),
        more('0008', 10),
      ],
      unreadable: [],
    }
    const browser = await browse(five, { columns: 60, rows: 9 })
    await waitFor(() => {
      const cells = scrollbarCells(browser.plain())
      expect(cells).toContain('░')
      expect(cells[0]).toBe('█')
    })
    await yieldMacrotask()
    browser.stdin.write('G')
    await waitFor(() => {
      const cells = scrollbarCells(browser.plain())
      expect(cells).toContain('░')
      expect(cells.at(-1)).toBe('█')
    })
  })
})

describe('the list: quitting', () => {
  it.each([
    { key: 'Escape', act: (browser: Browser) => browser.stdin.write(ESCAPE) },
    { key: 'Ctrl+C', act: (browser: Browser) => browser.stdin.write(CTRL_C) },
    {
      key: 'a SIGINT',
      act: (browser: Browser) => browser.interrupts.interrupt(),
    },
  ])('$key quits at once, asking nothing', async ({ act }) => {
    const browser = await browse(listing)
    act(browser)
    await waitFor(() =>
      expect(browser.props.onEnd).toHaveBeenCalledWith({ ending: 'quit' }),
    )
    expect(browser.props.onEnd).toHaveBeenCalledTimes(1)
    expect(browser.props.onConfirmationReady).not.toHaveBeenCalled()
  })

  it('Ctrl+C quits at once while the filter is open', async () => {
    const browser = await browse(listing)
    await openFilter(browser)
    browser.stdin.write('granary')
    await waitFor(() => expect(browser.plain()).toContain('1 match'))
    await yieldMacrotask()
    browser.stdin.write(CTRL_C)
    await waitFor(() =>
      expect(browser.props.onEnd).toHaveBeenCalledWith({ ending: 'quit' }),
    )
    expect(browser.props.onConfirmationReady).not.toHaveBeenCalled()
  })

  it('removes its SIGINT listener as it ends', async () => {
    const browser = await browse(listing)
    await waitFor(() => expect(browser.interrupts.listening()).toBe(1))
    browser.stdin.write(CTRL_C)
    await waitFor(() => expect(browser.props.onEnd).toHaveBeenCalled())
    await waitFor(() => expect(browser.interrupts.listening()).toBe(0))
  })
})

describe('the list: without colour', () => {
  it('draws no colour with colour off', async () => {
    const browser = await browse(listing, { colour: false })
    await waitFor(() => expect(browser.plain()).toContain(granaryHeadline))
    expect(colourParameters(browser.frame())).toEqual([])
  })
})

// --- The run --------------------------------------------------------------

afterEach(removeTemporaryJournals)

const temporaryJournal = () => temporaryJournalIn('history-full-screen-')

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

/** Keeps `consultations` in the Journal folder through a fresh real Store. */
async function keepAll(
  journalFolder: string,
  consultations: readonly RecordedConsultation[],
): Promise<void> {
  const { consultationStore } = markdownConsultationStore({
    journalFolder,
    renderBody: markdownBodyRenderer({
      scriptureCatalogue: bundledScriptureCatalogue,
    }),
  })
  for (const consultation of consultations)
    await consultationStore.keep(consultation)
}

/** A file with no frontmatter, which the Store lists as Unreadable. */
const strayName = '2026-09-30--01M6E6AHA84T7V2M5N6P0R1S2K.md'

async function writeStray(journalFolder: string): Promise<void> {
  await mkdir(journalFolder, { recursive: true })
  await writeFile(path.join(journalFolder, strayName), 'no frontmatter here\n')
}

function portsOver(
  journalFolder: string,
  touched: string[],
  overrides: Partial<CommandPorts> = {},
): CommandPorts {
  return {
    ...recordingPorts(
      { journalFolder },
      { moment: moment(Date.UTC(2026, 10, 30), '+00:00'), draws: idDraws },
      touched,
    ),
    ...overrides,
  }
}

const command = 'hexagram-history'

const failing = (): Promise<never> =>
  Promise.reject(new Error('the Catalogue failed'))
const journalReadFailed = line(journalFailureLine(command, 'read'))
const catalogueFailed = line(
  portFailureLine(command, 'the Scripture Catalogue cannot be read'),
)
// Written out: the stream lines' command type names hexagram-history only
// once the run is built.
const stdinLine = line('hexagram-history: stdin cannot be read')
const stdoutLine = line(stdoutUnwritableLine(command))

interface Started {
  readonly terminal: Terminal
  readonly screen: RecordingMount
  readonly running: Promise<PromiseSettledResult<ExitCode>>
}

/**
 * Starts `historyFullScreenRun`, in the mode `NO_COLOR` gives, or the
 * command's entry point with `argv`, without waiting for a screen.
 */
function startRun(options: {
  readonly ports: CommandPorts
  readonly env?: CommandIo['env']
  readonly argv?: readonly string[]
}): Started {
  const log: string[] = []
  const screen = recordingMount({ columns: 220, rows: 40 }, log)
  recordingMounts.push(screen)
  const env = options.env ?? {}
  const terminal = fullScreenTerminal(env, screen, log)
  const mode =
    env.NO_COLOR === undefined
      ? ('full-screen' as const)
      : ('full-screen, no colour, typed input' as const)
  const running = Promise.allSettled([
    Promise.resolve().then(() =>
      options.argv === undefined
        ? historyFullScreenRun(
            terminal.io,
            options.ports,
            defaultReadingPreference,
            mode,
          )
        : historyCommand.run(options.argv, terminal.io, options.ports),
    ),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  return { terminal, screen, running }
}

/** Starts the run and waits for its screens' list keys. */
async function start(options: Parameters<typeof startRun>[0]) {
  const started = startRun(options)
  const { terminal, screen, running } = started
  const browser: MountedScreen = await Promise.race([
    screen.mounted(),
    running.then((outcome) => {
      throw new Error(
        outcome.status === 'rejected'
          ? `the run ended before mounting its screens: ${String(outcome.reason)}`
          : `the run ended with ${String(outcome.value)} before mounting its screens: ${terminal.stderr()}`,
      )
    }),
  ])
  await waitForReady(browser.onReady)
  const exitCode = async (): Promise<ExitCode> => {
    const outcome = await running
    expect(terminal.listening()).toEqual({
      stdinData: 0,
      stdinEnd: 0,
      stdinError: 0,
      stdoutError: 0,
      stdoutResize: 0,
      stderrError: 0,
      stderrResize: 0,
      interrupt: 0,
    })
    expect(terminal.unheardErrors()).toBe(0)
    expect(screen.screens.every((each) => each.unmounted())).toBe(true)
    expectWrittenBelowTheScreen(terminal)
    if (outcome.status === 'rejected') throw outcome.reason
    return outcome.value
  }
  return { terminal, screen, browser, exitCode }
}

/** The run's ending when it ends before drawing anything. */
async function endedUnmounted(started: Started): Promise<ExitCode> {
  const outcome = await started.running
  if (outcome.status === 'rejected') throw outcome.reason
  expect(started.screen.screens).toEqual([])
  return outcome.value
}

const keptPath = (journalFolder: string, consultation: RecordedConsultation) =>
  path.resolve(journalFolder, consultationFileName(consultation))

const streamEndings = [
  {
    stream: 'stdin ends',
    act: (terminal: Terminal) => terminal.endStdin(),
    expected: stdinLine,
  },
  {
    stream: 'stdin cannot be read',
    act: (terminal: Terminal) =>
      terminal.failStdin(new Error('EIO: i/o error, read')),
    expected: stdinLine,
  },
  {
    stream: 'stdout cannot be written',
    act: (terminal: Terminal) => terminal.failStdout(brokenPipe()),
    expected: stdoutLine,
  },
] as const

describe('the run: the Journal read before anything is drawn', () => {
  it('lists the Journal, then draws its rows, newest first, each named through the Catalogue, the Unreadable file last', async () => {
    const journalFolder = await temporaryJournal()
    await keepAll(journalFolder, [festival, granary, embassy])
    await writeStray(journalFolder)
    const before = await filesIn(journalFolder)
    const touched: string[] = []
    const run = await start({ ports: portsOver(journalFolder, touched) })
    await waitFor(() =>
      expect(run.browser.plain()).toContain(
        'Journal · 3 consultations · 1 unreadable',
      ),
    )
    const lines = run.browser.plain().split('\n')
    const order = [
      granaryHeadline,
      granaryHexagrams,
      embassyHeadline,
      embassyHexagrams,
      festivalHeadline,
      festivalHexagrams,
      `[unreadable] ${strayName}`,
      `    ${unreadableReasonText({ kind: 'no-frontmatter' })}`,
    ].map((text) => lineIndex(lines, text))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect(order).toEqual(order.toSorted((left, right) => left - right))
    expect(run.browser.mode).toBe('full-screen')
    expect(touched).not.toContain('Clock')
    expect(touched).not.toContain('Random Source')

    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe('')
    expect(run.terminal.stdout()).toBe('')
    expect(await filesIn(journalFolder)).toEqual(before)
  })

  it('draws nothing until the Journal is listed', async () => {
    const journalFolder = await temporaryJournal()
    await keepAll(journalFolder, [granary])
    const touched: string[] = []
    const ports = portsOver(journalFolder, touched)
    const listed = deferred()
    const listStarted = deferred()
    const store = ports.consultationStore
    const started = startRun({
      ports: {
        ...ports,
        consultationStore: {
          ...store,
          list: async () => {
            listStarted.settle()
            await listed.promise
            return store.list()
          },
        },
      },
    })
    await Promise.race([
      listStarted.promise,
      started.running.then((outcome) => {
        throw new Error(
          `the run ended without listing the Journal: ${JSON.stringify(outcome)}`,
        )
      }),
    ])
    await yieldMacrotask()
    expect(started.screen.screens).toEqual([])
    listed.settle()
    const browser = await started.screen.mounted()
    await waitForReady(browser.onReady)
    await waitFor(() => expect(browser.plain()).toContain(granaryHeadline))
    browser.stdin.write(ESCAPE)
    const outcome = await started.running
    expect(outcome).toEqual({ status: 'fulfilled', value: 0 })
  })

  it('the Journal cannot be read: its one line, exit 1, nothing drawn', async () => {
    const journalFolder = await temporaryJournal()
    const ports = portsOver(journalFolder, [])
    const started = startRun({
      ports: {
        ...ports,
        consultationStore: {
          ...ports.consultationStore,
          list: () => Promise.reject(new Error('an invented read failure')),
        },
      },
    })
    expect(await endedUnmounted(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(journalReadFailed)
    expect(started.terminal.stdout()).toBe('')
  })

  it('the Catalogue cannot name the rows: its one line, exit 1, nothing drawn', async () => {
    const journalFolder = await temporaryJournal()
    await keepAll(journalFolder, [granary])
    const started = startRun({
      ports: portsOver(journalFolder, [], {
        scriptureCatalogue: {
          ...bundledScriptureCatalogue,
          hexagramNames: failing,
          receivedSequenceNumber: failing,
          trigramNames: failing,
          passageTexts: failing,
        },
      }),
    })
    expect(await endedUnmounted(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(catalogueFailed)
    expect(started.terminal.stdout()).toBe('')
  })

  it('an empty Journal, its folder not yet made: the empty-Journal text; Escape exits 0 and makes no folder', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({ ports: portsOver(journalFolder, []) })
    await waitFor(() => {
      for (const text of emptyJournalLines)
        expect(run.browser.plain()).toContain(text)
    })
    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe('')
    expect(await filesIn(path.dirname(journalFolder))).toEqual([])
  })
})

describe('the run: the footer names the focused row’s file', () => {
  it('the newest Consultation’s file as it opens, and the next one’s after ↓', async () => {
    const journalFolder = await temporaryJournal()
    await keepAll(journalFolder, [embassy, granary])
    const run = await start({ ports: portsOver(journalFolder, []) })
    await waitFor(() =>
      expect(run.browser.plain()).toContain(keptPath(journalFolder, granary)),
    )
    expect(run.browser.plain()).not.toContain(keptPath(journalFolder, embassy))
    run.browser.stdin.write(ARROW_DOWN)
    await waitFor(() => {
      expect(run.browser.plain()).toContain(keptPath(journalFolder, embassy))
      expect(run.browser.plain()).not.toContain(
        keptPath(journalFolder, granary),
      )
    })
    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
  })
})

describe('the run: an Unreadable file', () => {
  it('Enter gives "Cannot open — <reason>" and Ctrl+D its whole name; the file stays and no Deletion Record is made', async () => {
    const journalFolder = await temporaryJournal()
    await keepAll(journalFolder, [granary])
    await writeStray(journalFolder)
    const before = await filesIn(journalFolder)
    const touched: string[] = []
    const run = await start({ ports: portsOver(journalFolder, touched) })
    run.browser.stdin.write('G')
    await yieldMacrotask()
    run.browser.stdin.write(ENTER)
    await waitFor(() =>
      expect(run.browser.plain()).toContain(
        cannotOpen(unreadableReasonText({ kind: 'no-frontmatter' })),
      ),
    )
    await yieldMacrotask()
    run.browser.stdin.write(CTRL_D)
    await waitFor(() =>
      expect(run.browser.plain()).toContain(cannotDelete(strayName)),
    )
    expect(run.browser.onConfirmationReady).not.toHaveBeenCalled()

    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
    expect(await filesIn(journalFolder)).toEqual(before)
    expect(touched).not.toContain('Clock')
  })
})

interface Running {
  readonly browser: MountedScreen
  readonly terminal: Terminal
}

describe('the run: quitting', () => {
  it.each([
    { key: 'Escape', act: (run: Running) => run.browser.stdin.write(ESCAPE) },
    { key: 'Ctrl+C', act: (run: Running) => run.browser.stdin.write(CTRL_C) },
    { key: 'a SIGINT', act: (run: Running) => run.terminal.interrupt() },
  ])(
    '$key on the list: the screen taken down, nothing written, exit 0',
    async ({ act }) => {
      const journalFolder = await temporaryJournal()
      await keepAll(journalFolder, [granary])
      const run = await start({ ports: portsOver(journalFolder, []) })
      act(run)
      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe('')
      expect(run.terminal.stdout()).toBe('')
    },
  )
})

describe('the run: a stream that ends or fails', () => {
  it.each(streamEndings)(
    '$stream on the list: its line below the screen, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      await keepAll(journalFolder, [granary])
      const run = await start({ ports: portsOver(journalFolder, []) })
      act(run.terminal)
      expect(await run.exitCode()).toBe(1)
      expect(run.terminal.stderr()).toBe(expected)
      expect(run.terminal.stdout()).toBe('')
    },
  )

  it.each(streamEndings)(
    '$stream while the filter is open: its line below the screen, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      await keepAll(journalFolder, [granary])
      const run = await start({ ports: portsOver(journalFolder, []) })
      run.browser.stdin.write('/')
      await waitFor(() => expect(run.browser.plain()).toContain('Filter:'))
      act(run.terminal)
      expect(await run.exitCode()).toBe(1)
      expect(run.terminal.stderr()).toBe(expected)
    },
  )
})

describe('the run: NO_COLOR', () => {
  it('in its mode, the screens draw no colour', async () => {
    const journalFolder = await temporaryJournal()
    await keepAll(journalFolder, [granary])
    const run = await start({
      ports: portsOver(journalFolder, []),
      env: { NO_COLOR: '1' },
    })
    await waitFor(() => expect(run.browser.plain()).toContain(granaryHeadline))
    expect(run.browser.mode).toBe('full-screen, no colour, typed input')
    expect(colourParameters(run.browser.frame())).toEqual([])
    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
  })
})

describe('the run through the entry point', () => {
  it.each([
    { shown: 'a TTY', env: {}, mode: 'full-screen' },
    {
      shown: 'a TTY with NO_COLOR',
      env: { NO_COLOR: '1' },
      mode: 'full-screen, no colour, typed input',
    },
  ] as const)(
    'with no option, on $shown: the screens in their mode over the Journal; Escape exits 0',
    async ({ env, mode }) => {
      const journalFolder = await temporaryJournal()
      await keepAll(journalFolder, [granary])
      const run = await start({
        ports: portsOver(journalFolder, []),
        env,
        argv: [],
      })
      await waitFor(() =>
        expect(run.browser.plain()).toContain(granaryHeadline),
      )
      expect(run.screen.screens.map((each) => each.mode)).toEqual([mode])
      if (mode !== 'full-screen')
        expect(colourParameters(run.browser.frame())).toEqual([])
      run.browser.stdin.write(ESCAPE)
      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe('')
    },
  )
})
