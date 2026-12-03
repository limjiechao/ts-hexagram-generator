import path from 'node:path'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { Consultation } from '@hexagram/consultation-journal/consultation'
import {
  isConsultationId,
  type ConsultationId,
} from '@hexagram/consultation-journal/consultation-id'
import {
  isDay,
  isUtcOffset,
  type DivinedAt,
  type Moment,
  type UtcOffset,
} from '@hexagram/consultation-journal/divined-at'
import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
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
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import { historyFullScreenRun } from '#src/commands/history-full-screen.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  blankQueryLine,
  consultationKeptLine,
  portFailureLine,
  stdoutUnwritableLine,
} from '#src/commands/plain-casting-wording.js'
import { markdownBodyRenderer } from '#src/readout/markdown-body.js'
import { paletteFor } from '#src/readout/palette.js'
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
  discardRecord,
  discardRecorded,
  divinedAtHint,
  divinedAtPlaceholders,
  journalKeyHints,
  recordKeyHints,
  recordLabels,
  recordRefusals,
  recordTitle,
  transformationHint,
} from '#src/viewer/journal-wording.js'
import type { RecordEntry } from '#src/viewer/record-flow.js'
import {
  keepFailedLine,
  keepingLine,
  keyHints,
  queryPlaceholder,
  tabLabels,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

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
import { plainFrame, renderAt } from '../support/ink-terminal.js'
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
  SPACE,
  TAB,
} from '../support/keystrokes.js'
import {
  brokenPipe,
  filesIn,
  idDraws,
  idRandomPart,
  keptConsultations,
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
  timeCharacters,
} from '../support/plain-casting-ports.js'
import { inkSectionsFixture } from '../support/readout-cases.js'

// `hexagram-history`'s Record a Consultation form (CLI manual, sections
// 6.1 and 6.8), in two parts. First the screens, `JournalBrowser`, drawn by
// ink-testing-library over a listing and steps each row scripts: `r` opens
// the form holding the Clock's offset; its fields, keys and check; Enter
// builds the Readout, then keeps it; a failed keep and its retry; leaving
// the form or a Readout whose keep failed; and the keys held while a step
// runs. Then the run, `historyFullScreenRun`, driven in process on a
// recording terminal over the real Markdown Store in a fresh folder under
// the system's temporary directory, never the repository's own Journal:
// what it keeps, and the lines it writes below the restored screen, in the
// order their events happened. Every key waits for a witness (ADR-0012),
// and a macrotask passes before the keys of a newly drawn field; no bin is
// run. Every Query is invented.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const SHIFT_TAB = '\u001B[Z'

const line = (text: string): string => `${text}\n`

// --- Invented Consultations -------------------------------------------------

function consultationId(suffix: string): ConsultationId {
  const text = `01M6E6AHA84T7V2M5N6P0R${suffix.padStart(4, '0')}`
  if (!isConsultationId(text)) throw new Error(`${text} is no ULID`)
  return text
}

function queryOf(text: string): Query {
  if (!isQuery(text)) throw new Error('a blank Query')
  return text
}

function offsetOf(text: string): UtcOffset {
  if (!isUtcOffset(text)) throw new Error(`${text} is no offset`)
  return text
}

function momentOf(utcMilliseconds: number, offset: string): Moment {
  return {
    precision: 'moment',
    epochMilliseconds: utcMilliseconds,
    offset: offsetOf(offset),
  }
}

function dayOf(year: number, month: number, dayOfMonth: number): DivinedAt {
  const value = { precision: 'day', year, month, day: dayOfMonth } as const
  if (!isDay(value)) throw new Error('no such day')
  return value
}

const granaryQuery =
  'Should the granary at Greyfen Hold be rebuilt before winter?'
const granary: RecordedConsultation = {
  origin: 'recorded',
  id: consultationId('0003'),
  query: queryOf(granaryQuery),
  divinedAt: momentOf(Date.UTC(2026, 10, 2, 13, 14), '+08:00'),
  transformation: [9, 7, 7, 7, 7, 7],
}
const granaryRow: ConsultationRow = {
  consultation: granary,
  standing: { receivedSequenceNumber: 1, name: '乾' },
  emerging: { receivedSequenceNumber: 44, name: '姤' },
  file: `/journal/${consultationFileName(granary)}`,
}

const listing: JournalListing = {
  rows: [granaryRow],
  unreadable: [
    {
      location: '2026-10-01--01M6E6AHA84T7V2M5N6P0R1S2K.md',
      reason: { kind: 'casting-does-not-replay' },
    },
  ],
}

const weirQuery = 'Will the invented weir at Fallowmere hold?'

/** The Recorded Consultation a fake `record` keeps from `entry`. */
function keptFrom(entry: RecordEntry, suffix = '0009'): RecordedConsultation {
  return {
    origin: 'recorded',
    id: consultationId(suffix),
    query: entry.query,
    divinedAt: entry.divinedAt,
    transformation: entry.transformation,
  }
}

const sections = inkSectionsFixture('ink-recorded-moment.json')

const recordedTitle = 'Consultation · Recorded'

/** A Line of the Transformation field, as the form draws it. */
const lineText = (position: number, value?: 6 | 7 | 8 | 9): string => {
  const names = { 6: 'Old Yin', 7: 'Young Yang', 8: 'Young Yin', 9: 'Old Yang' }
  return value === undefined
    ? `Line ${String(position)}  ·`
    : `Line ${String(position)}  ${String(value)} ${names[value]}`
}

const refused = {
  query: `✗ ${blankQueryLine}`,
  ...recordRefusals,
} as const

// --- The screens --------------------------------------------------------------

const unrun = (step: string) => (): never => {
  throw new Error(`the screens ran the ${step} step`)
}

function scriptedSteps() {
  return {
    list: vi.fn<JournalSteps['list']>(() =>
      Promise.resolve({ outcome: 'listed' as const, listing }),
    ),
    open: vi.fn<JournalSteps['open']>(unrun('open')),
    remove: vi.fn<JournalSteps['remove']>(unrun('remove')),
    currentOffset: vi.fn<JournalSteps['currentOffset']>(() => ({
      outcome: 'read',
      offset: offsetOf('+08:00'),
    })),
    recordReadout: vi.fn<JournalSteps['recordReadout']>(() =>
      Promise.resolve({ outcome: 'built' as const, sections }),
    ),
    record: vi.fn<JournalSteps['record']>((entry) => {
      const consultation = keptFrom(entry)
      return Promise.resolve({
        outcome: 'kept' as const,
        consultation,
        file: `/journal/${consultationFileName(consultation)}`,
      })
    }),
  }
}

type Steps = ReturnType<typeof scriptedSteps>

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
  }
}

const fullSize = { columns: 120, rows: 50 } as const

async function mountBrowser(
  overrides: Partial<Steps> = {},
  shown: JournalListing = listing,
  size: { readonly columns: number; readonly rows: number } = fullSize,
) {
  const steps = { ...scriptedSteps(), ...overrides }
  const interrupts = interruptSource()
  const onReady = vi.fn()
  const onScreenReady = vi.fn()
  const onConfirmationReady = vi.fn()
  const onEnd = vi.fn()
  const props: JournalBrowserProps = {
    listing: shown,
    steps,
    colour: true,
    wrapWidth: 120,
    signals: interrupts.signals,
    onEnd,
    onRecordDiscarded: vi.fn(),
    onReady,
    onScreenReady,
    onConfirmationReady,
  }
  const screen = await renderAt(
    <JournalBrowser {...props} />,
    size.columns,
    size.rows,
  )
  await waitForReady(onReady)
  const plain = (): string => plainFrame(screen.lastFrame() ?? '')
  return {
    ...screen,
    steps,
    interrupts,
    onEnd,
    onScreenReady,
    onConfirmationReady,
    plain,
  }
}

type Browser = Awaited<ReturnType<typeof mountBrowser>>

const mounted: Browser[] = []

afterEach(() => {
  for (const each of mounted.splice(0)) each.unmount()
})

async function browse(
  overrides?: Partial<Steps>,
  shown?: JournalListing,
  size?: { readonly columns: number; readonly rows: number },
): Promise<Browser> {
  const browser = await mountBrowser(overrides, shown, size)
  mounted.push(browser)
  return browser
}

/** Anything that takes keys and shows a plain frame: the screens or the run's. */
interface Keyed {
  readonly stdin: { readonly write: (data: string) => void }
  readonly plain: () => string
}

/** Writes each key on its own, a macrotask after each. */
async function press(target: Keyed, ...keys: readonly string[]): Promise<void> {
  for (const key of keys) {
    target.stdin.write(key)
    await yieldMacrotask()
  }
}

/** Types `text` a character at a time. */
const typeText = (target: Keyed, text: string): Promise<void> =>
  press(target, ...text)

/** `r` on the list, then the form drawn and its keys bound. */
async function openForm(
  target: Keyed,
  screenReady: { readonly mock: { readonly calls: readonly unknown[] } },
): Promise<void> {
  const before = screenReady.mock.calls.length
  target.stdin.write('r')
  await waitFor(() => {
    expect(target.plain()).toContain(recordTitle)
    expect(screenReady.mock.calls.length).toBeGreaterThan(before)
  })
  await yieldMacrotask()
}

interface Typed {
  readonly query?: string
  readonly date?: string
  readonly time?: string
  /** Typed over the offset the form opened with. */
  readonly offset?: string
  /** Line Position 1 first. */
  readonly lines?: readonly (6 | 7 | 8 | 9)[]
}

/**
 * Fills the form from its opening, the Query focused, field by field in
 * Tab order; the Lines typed from Line 1, each digit choosing the Line
 * above.
 */
async function fill(target: Keyed, typed: Typed): Promise<void> {
  await typeText(target, typed.query ?? '')
  await press(target, TAB)
  await typeText(target, typed.date ?? '')
  await press(target, TAB)
  await typeText(target, typed.time ?? '')
  await press(target, TAB)
  if (typed.offset !== undefined) {
    await press(target, ...Array.from({ length: 6 }, () => BACKSPACE))
    await typeText(target, typed.offset)
  }
  await press(target, TAB)
  await press(target, ...(typed.lines ?? []).map(String))
}

const allSet = [9, 7, 7, 7, 7, 7] as const

async function confirmationOn(
  target: Keyed,
  witness: { readonly mock: { readonly calls: readonly unknown[] } },
  wording: ConfirmationWording,
  times = 1,
): Promise<void> {
  await waitFor(() => {
    expect(target.plain()).toContain(wording.title)
    for (const row of wording.body) expect(target.plain()).toContain(row)
    expect(target.plain()).toContain(wording.prompt)
    expect(witness.mock.calls.length).toBeGreaterThanOrEqual(times)
  })
}

describe('opening the form', () => {
  it('r on the list opens it, reading the Clock’s offset then and not before', async () => {
    const browser = await browse()
    await yieldMacrotask()
    expect(browser.steps.currentOffset).not.toHaveBeenCalled()
    await openForm(browser, browser.onScreenReady)
    expect(browser.steps.currentOffset).toHaveBeenCalledTimes(1)
  })

  it('draws its title, labels, placeholders, the offset it holds, every Line unset from 6 down to 1, its hints and key hints', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    const plain = browser.plain()
    for (const text of [
      recordTitle,
      recordLabels.query,
      recordLabels.divinedAt,
      recordLabels.transformation,
      queryPlaceholder,
      divinedAtPlaceholders.date,
      divinedAtPlaceholders.time,
      '+08:00',
      divinedAtHint,
      transformationHint,
      recordKeyHints,
    ])
      expect(plain).toContain(text)
    expect(plain).not.toContain(divinedAtPlaceholders.offset)
    const rows = plain.split('\n')
    const at = [6, 5, 4, 3, 2, 1].map((position) =>
      rows.findIndex((row) => row.includes(lineText(position))),
    )
    expect(at.every((index) => index >= 0)).toBe(true)
    expect(at).toEqual(at.toSorted((left, right) => left - right))
  })

  it('the Transformation field’s hint names the digits, the steps, the flip and the choosing', () => {
    expect(transformationHint).toBe(
      'Type 6, 7, 8 or 9, step with ←/→ or flip with Space. ↑↓ choose the Line.',
    )
  })

  it('shows the offset placeholder once the offset is emptied', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(
      browser,
      TAB,
      TAB,
      TAB,
      ...Array.from({ length: 6 }, () => BACKSPACE),
    )
    await waitFor(() =>
      expect(browser.plain()).toContain(divinedAtPlaceholders.offset),
    )
  })

  it('returning from the form shows no footer note left from before', async () => {
    const browser = await browse()
    await press(browser, 'G', ENTER)
    await waitFor(() => expect(browser.plain()).toContain('Cannot open'))
    await openForm(browser, browser.onScreenReady)
    browser.stdin.write(ESCAPE)
    await waitFor(() => expect(browser.plain()).not.toContain(recordTitle))
    expect(browser.plain()).not.toContain('Cannot open')
    expect(browser.onConfirmationReady).not.toHaveBeenCalled()
  })

  it('the Clock failing for the offset ends the screens with it', async () => {
    const browser = await browse({
      currentOffset: vi.fn<JournalSteps['currentOffset']>(() => ({
        outcome: 'failed',
        failure: 'clock',
      })),
    })
    browser.stdin.write('r')
    await waitFor(() =>
      expect(browser.onEnd).toHaveBeenCalledWith({
        ending: 'failed',
        failure: 'clock',
      }),
    )
  })
})

describe('the form’s fields', () => {
  it('the Query is typed on one line; a pasted chunk folds line breaks and tabs to spaces and drops other control characters', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    browser.stdin.write('one\r\ntwo\tthree\u0007')
    await waitFor(() => expect(browser.plain()).toContain('one two three'))
    await yieldMacrotask()
    await press(browser, TAB)
    await typeText(browser, '2026-11-02')
    await press(browser, TAB, TAB, TAB, ...allSet.map(String))
    browser.stdin.write(ENTER)
    await waitFor(() =>
      expect(browser.steps.recordReadout).toHaveBeenCalledWith({
        query: 'one two three',
        divinedAt: dayOf(2026, 11, 2),
        transformation: [9, 7, 7, 7, 7, 7],
      }),
    )
  })

  it('6 to 9 set the chosen Line and choose the Line above; ↓ chooses the Line below, from Line 1', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, SHIFT_TAB, '8', '6', ARROW_DOWN, '9')
    await waitFor(() => {
      expect(browser.plain()).toContain(lineText(1, 8))
      expect(browser.plain()).toContain(lineText(2, 9))
      expect(browser.plain()).toContain(lineText(3))
    })
  })

  it('a digit on each Line in turn sets all six, Line 1 first', async () => {
    const values = [9, 8, 7, 6, 9, 8] as const
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, SHIFT_TAB, ...values.map(String))
    await waitFor(() => {
      for (const [index, value] of values.entries())
        expect(browser.plain()).toContain(lineText(index + 1, value))
    })
  })

  it('a digit on Line 6 sets it and Line 6 stays chosen', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    // From Line 5: the first digit sets it and chooses Line 6, the second
    // sets Line 6, and → then steps Line 6, still chosen.
    await press(browser, SHIFT_TAB, ARROW_UP, ARROW_UP, ARROW_UP, ARROW_UP)
    await press(browser, '9', '8', ARROW_RIGHT)
    await waitFor(() => {
      expect(browser.plain()).toContain(lineText(5, 9))
      expect(browser.plain()).toContain(lineText(6, 6))
    })
    expect(browser.plain()).toContain(lineText(1))
  })

  it('further digits on Line 6 set it again', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    // From Line 5: 9 sets it and chooses Line 6; 8, then 7, set Line 6;
    // → then steps its 7 to 9.
    await press(browser, SHIFT_TAB, ARROW_UP, ARROW_UP, ARROW_UP, ARROW_UP)
    await press(browser, '9', '8', '7', ARROW_RIGHT)
    await waitFor(() => {
      expect(browser.plain()).toContain(lineText(5, 9))
      expect(browser.plain()).toContain(lineText(6, 9))
    })
  })

  it('→ sets an unset Line to 7, ← an unset Line to 6', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, SHIFT_TAB, ARROW_RIGHT)
    await waitFor(() => expect(browser.plain()).toContain(lineText(1, 7)))
    await press(browser, ARROW_UP, ARROW_LEFT)
    await waitFor(() => expect(browser.plain()).toContain(lineText(2, 6)))
    expect(browser.plain()).toContain(lineText(1, 7))
  })

  it('→ steps a set Line 7, 9, 8, 6 and round to 7; ← steps back the other way', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, SHIFT_TAB, ARROW_RIGHT)
    await waitFor(() => expect(browser.plain()).toContain(lineText(1, 7)))
    for (const value of [9, 8, 6, 7] as const) {
      await press(browser, ARROW_RIGHT)
      await waitFor(() => expect(browser.plain()).toContain(lineText(1, value)))
    }
    for (const value of [6, 8, 9, 7] as const) {
      await press(browser, ARROW_LEFT)
      await waitFor(() => expect(browser.plain()).toContain(lineText(1, value)))
    }
  })

  it.each([
    { from: 7, to: 8 },
    { from: 8, to: 7 },
    { from: 9, to: 6 },
    { from: 6, to: 9 },
  ] as const)(
    'Space flips a set Line from $from to $to',
    async ({ from, to }) => {
      const browser = await browse()
      await openForm(browser, browser.onScreenReady)
      // The digit sets Line 1 and chooses Line 2; ↓ comes back to Line 1.
      await press(browser, SHIFT_TAB, String(from), ARROW_DOWN)
      await waitFor(() => expect(browser.plain()).toContain(lineText(1, from)))
      await press(browser, SPACE)
      await waitFor(() => expect(browser.plain()).toContain(lineText(1, to)))
      expect(browser.plain()).toContain(lineText(2))
    },
  )

  it('Space on an unset Line sets nothing and leaves it chosen', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, SHIFT_TAB, SPACE, ARROW_UP, '9')
    await waitFor(() => expect(browser.plain()).toContain(lineText(2, 9)))
    expect(browser.plain()).toContain(lineText(1))
  })

  it('Tab moves through the fields in order and wraps; Shift+Tab goes back', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    // Five Tabs come back to the Query.
    await press(browser, TAB, TAB, TAB, TAB, TAB)
    await typeText(browser, 'Will')
    await waitFor(() => expect(browser.plain()).toContain('Will'))
    // Shift+Tab from the Query wraps to the Transformation.
    await press(browser, SHIFT_TAB, '7')
    await waitFor(() => expect(browser.plain()).toContain(lineText(1, 7)))
    // And once more back is the offset.
    await press(browser, SHIFT_TAB, BACKSPACE)
    await waitFor(() => expect(browser.plain()).toContain('+08:0'))
    expect(browser.plain()).not.toContain('+08:00')
  })
})

describe('the check at Enter', () => {
  it.each([
    { shown: 'a blank Query', typed: {}, refusal: refused.query },
    {
      shown: 'no date',
      typed: { query: weirQuery },
      refusal: refused.date,
    },
    {
      shown: 'a date that does not exist',
      typed: { query: weirQuery, date: '2026-02-30', lines: allSet },
      refusal: refused.date,
    },
    {
      shown: 'a time past the day',
      typed: {
        query: weirQuery,
        date: '2026-11-02',
        time: '24:00',
        lines: allSet,
      },
      refusal: refused.time,
    },
    {
      shown: 'an offset past +14:00 with a time',
      typed: {
        query: weirQuery,
        date: '2026-11-02',
        time: '21:14',
        offset: '+15:00',
        lines: allSet,
      },
      refusal: refused.offset,
    },
    {
      shown: 'Lines unset',
      typed: {
        query: weirQuery,
        date: '2026-11-02',
        lines: [9, 7, 7] as const,
      },
      refusal: refused.lines,
    },
  ])(
    '$shown: refused, naming that field, nothing built',
    async ({ typed, refusal }) => {
      const browser = await browse()
      await openForm(browser, browser.onScreenReady)
      await fill(browser, typed)
      browser.stdin.write(ENTER)
      await waitFor(() => expect(browser.plain()).toContain(refusal))
      for (const other of Object.values(refused))
        if (other !== refusal) expect(browser.plain()).not.toContain(other)
      expect(browser.steps.recordReadout).not.toHaveBeenCalled()
      expect(browser.steps.record).not.toHaveBeenCalled()
      expect(browser.plain()).toContain(recordTitle)
    },
  )

  it('any edit clears the check', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    browser.stdin.write(ENTER)
    await waitFor(() => expect(browser.plain()).toContain(refused.query))
    await yieldMacrotask()
    browser.stdin.write('W')
    await waitFor(() => expect(browser.plain()).not.toContain(refused.query))
  })

  it('an offset that would not pass is ignored with no time', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await fill(browser, {
      query: weirQuery,
      date: '2026-11-02',
      offset: '+15:00',
      lines: allSet,
    })
    browser.stdin.write(ENTER)
    await waitFor(() =>
      expect(browser.steps.recordReadout).toHaveBeenCalledWith({
        query: weirQuery,
        divinedAt: dayOf(2026, 11, 2),
        transformation: [9, 7, 7, 7, 7, 7],
      }),
    )
  })

  it('a date in the future is accepted', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2999-01-01', lines: allSet })
    browser.stdin.write(ENTER)
    await waitFor(() => expect(browser.steps.recordReadout).toHaveBeenCalled())
    expect(browser.plain()).not.toContain(refused.date)
  })
})

describe('Enter builds the Readout, then keeps it', () => {
  it('a date and time in the offset typed: the Readout first, Recorded, then kept through use case 2, the footer naming its file', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await fill(browser, {
      query: weirQuery,
      date: '2026-11-02',
      time: '21:14',
      offset: '-05:00',
      lines: [6, 7, 8, 9, 7, 8],
    })
    browser.stdin.write(ENTER)
    const entry: RecordEntry = {
      query: queryOf(weirQuery),
      divinedAt: momentOf(Date.UTC(2026, 10, 3, 2, 14), '-05:00'),
      transformation: [6, 7, 8, 9, 7, 8],
    }
    const kept = keptFrom(entry)
    await waitFor(() => {
      expect(browser.plain()).toContain(recordedTitle)
      expect(browser.plain()).toContain(
        consultationKeptLine(
          `/journal/${consultationFileName(kept)}`,
          paletteFor(false),
        ),
      )
      expect(browser.plain()).toContain(journalKeyHints.readout)
    })
    expect(browser.steps.recordReadout).toHaveBeenCalledTimes(1)
    expect(browser.steps.recordReadout).toHaveBeenCalledWith(entry)
    expect(browser.steps.record).toHaveBeenCalledTimes(1)
    expect(browser.steps.record).toHaveBeenCalledWith(entry)
    expect(
      browser.steps.recordReadout.mock.invocationCallOrder[0] ?? 0,
    ).toBeLessThan(browser.steps.record.mock.invocationCallOrder[0] ?? 0)
  })

  it('shows the Readout with the keeping line while the keep runs', async () => {
    const held = deferred()
    const record = vi.fn<JournalSteps['record']>(async (entry) => {
      await held.promise
      const consultation = keptFrom(entry)
      return { outcome: 'kept', consultation, file: '/journal/kept.md' }
    })
    const browser = await browse({ record })
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await waitFor(() => {
      expect(browser.plain()).toContain(recordedTitle)
      expect(browser.plain()).toContain(keepingLine)
    })
    held.settle()
    await waitFor(() =>
      expect(browser.plain()).toContain(
        'Consultation kept in /journal/kept.md.',
      ),
    )
  })

  it('Escape from the kept Readout lists the Journal again, the new Consultation focused, no filter', async () => {
    const entry: RecordEntry = {
      query: queryOf(weirQuery),
      divinedAt: dayOf(2026, 11, 2),
      transformation: [9, 7, 7, 7, 7, 7],
    }
    const kept = keptFrom(entry)
    const keptRow: ConsultationRow = {
      consultation: kept,
      standing: { receivedSequenceNumber: 1, name: '乾' },
      emerging: { receivedSequenceNumber: 44, name: '姤' },
      file: `/journal/${consultationFileName(kept)}`,
    }
    const list = vi.fn<JournalSteps['list']>(() =>
      Promise.resolve({
        outcome: 'listed' as const,
        listing: { ...listing, rows: [granaryRow, keptRow] },
      }),
    )
    const browser = await browse({ list })
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await waitFor(() =>
      expect(browser.plain()).toContain(journalKeyHints.readout),
    )
    await yieldMacrotask()
    browser.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(browser.plain()).toContain(
        'Journal · 2 consultations · 1 unreadable',
      )
      expect(browser.plain()).toContain(keptRow.file)
    })
    expect(list).toHaveBeenCalledTimes(1)
    expect(browser.plain()).not.toContain('Filter:')
  })
})

describe('a keep that fails', () => {
  const failingThenKept = () => {
    let calls = 0
    return vi.fn<JournalSteps['record']>((entry) => {
      calls += 1
      if (calls === 1) return Promise.resolve({ outcome: 'not kept' as const })
      const consultation = keptFrom(entry, `000${String(calls)}`)
      return Promise.resolve({
        outcome: 'kept' as const,
        consultation,
        file: `/journal/${consultationFileName(consultation)}`,
      })
    })
  }

  async function failedKeep(record: Steps['record']): Promise<Browser> {
    const browser = await browse({ record })
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await waitFor(() => {
      expect(browser.plain()).toContain(recordedTitle)
      expect(browser.plain()).toContain(keepFailedLine)
      expect(browser.plain()).toContain(keyHints.keepFailed)
    })
    await yieldMacrotask()
    return browser
  }

  it('stays on the Readout with keepFailedLine; r keeps it again through use case 2', async () => {
    const record = failingThenKept()
    const browser = await failedKeep(record)
    browser.stdin.write('r')
    await waitFor(() =>
      expect(browser.plain()).toContain('Consultation kept in /journal/'),
    )
    expect(record).toHaveBeenCalledTimes(2)
    expect(browser.steps.recordReadout).toHaveBeenCalledTimes(1)
    expect(browser.onEnd).not.toHaveBeenCalled()
  })

  it('Escape asks discardRecorded; N stays; Y returns to the list, nothing kept', async () => {
    const browser = await failedKeep(failingThenKept())
    browser.stdin.write(ESCAPE)
    await confirmationOn(browser, browser.onConfirmationReady, discardRecorded)
    browser.stdin.write('n')
    await waitFor(() =>
      expect(browser.plain()).not.toContain(discardRecorded.title),
    )
    expect(browser.plain()).toContain(keepFailedLine)
    await yieldMacrotask()
    browser.stdin.write(ESCAPE)
    await confirmationOn(
      browser,
      browser.onConfirmationReady,
      discardRecorded,
      2,
    )
    browser.stdin.write('y')
    await waitFor(() =>
      expect(browser.plain()).toContain(
        'Journal · 1 consultation · 1 unreadable',
      ),
    )
    expect(browser.steps.record).toHaveBeenCalledTimes(1)
    expect(browser.onEnd).not.toHaveBeenCalled()
  })

  it('Ctrl+C asks discardRecorded; Y quits', async () => {
    const browser = await failedKeep(failingThenKept())
    browser.stdin.write(CTRL_C)
    await confirmationOn(browser, browser.onConfirmationReady, discardRecorded)
    browser.stdin.write('y')
    await waitFor(() =>
      expect(browser.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'interrupt',
      }),
    )
  })
})

describe('the Catalogue fails while the Readout is built', () => {
  it('it is kept all the same, then the screens end with the Catalogue’s failure', async () => {
    const browser = await browse({
      recordReadout: vi.fn<JournalSteps['recordReadout']>(() =>
        Promise.resolve({
          outcome: 'failed' as const,
          failure: 'catalogue' as const,
        }),
      ),
    })
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await waitFor(() =>
      expect(browser.onEnd).toHaveBeenCalledWith({
        ending: 'failed',
        failure: 'catalogue',
      }),
    )
    expect(browser.steps.record).toHaveBeenCalledTimes(1)
  })
})

describe('leaving the form', () => {
  it.each([
    { shown: 'nothing touched', keys: [] },
    { shown: 'a bare Tab', keys: [TAB] },
    { shown: 'a Line chosen', keys: [SHIFT_TAB, ARROW_UP] },
  ])('$shown: Escape returns to the list at once', async ({ keys }) => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, ...keys)
    browser.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(browser.plain()).not.toContain(recordTitle)
      expect(browser.plain()).toContain(journalKeyHints.list)
    })
    expect(browser.onConfirmationReady).not.toHaveBeenCalled()
    expect(browser.onEnd).not.toHaveBeenCalled()
  })

  it('nothing touched: Ctrl+C quits at once', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    browser.stdin.write(CTRL_C)
    await waitFor(() =>
      expect(browser.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'interrupt',
      }),
    )
    expect(browser.onConfirmationReady).not.toHaveBeenCalled()
  })

  it.each([
    { shown: 'a Query typed', keys: ['W'] },
    { shown: 'the offset changed', keys: [TAB, TAB, TAB, BACKSPACE] },
    { shown: 'a Line set', keys: [SHIFT_TAB, '7'] },
  ])(
    '$shown: Escape asks discardRecord; N keeps the form; Y returns to the list',
    async ({ keys }) => {
      const browser = await browse()
      await openForm(browser, browser.onScreenReady)
      await press(browser, ...keys)
      browser.stdin.write(ESCAPE)
      await confirmationOn(browser, browser.onConfirmationReady, discardRecord)
      browser.stdin.write('n')
      await waitFor(() =>
        expect(browser.plain()).not.toContain(discardRecord.title),
      )
      expect(browser.plain()).toContain(recordTitle)
      await yieldMacrotask()
      browser.stdin.write(ESCAPE)
      await confirmationOn(
        browser,
        browser.onConfirmationReady,
        discardRecord,
        2,
      )
      browser.stdin.write('y')
      await waitFor(() => {
        expect(browser.plain()).not.toContain(recordTitle)
        expect(browser.plain()).toContain(journalKeyHints.list)
      })
      expect(browser.onEnd).not.toHaveBeenCalled()
      expect(browser.steps.record).not.toHaveBeenCalled()
    },
  )

  it('a Query typed: Ctrl+C asks discardRecord; Y quits', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, 'W')
    browser.stdin.write(CTRL_C)
    await confirmationOn(browser, browser.onConfirmationReady, discardRecord)
    browser.stdin.write('y')
    await waitFor(() =>
      expect(browser.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'interrupt',
      }),
    )
    expect(browser.steps.record).not.toHaveBeenCalled()
  })
})

describe('Ctrl+C is held while a step runs', () => {
  it.each([
    { key: 'Ctrl+C', act: (browser: Browser) => browser.stdin.write(CTRL_C) },
    {
      key: 'a SIGINT',
      act: (browser: Browser) => browser.interrupts.interrupt(),
    },
  ])(
    '$key while the Readout is built: it is built and kept all the same',
    async ({ act }) => {
      const held = deferred()
      const started = deferred()
      const recordReadout = vi.fn<JournalSteps['recordReadout']>(async () => {
        started.settle()
        await held.promise
        return { outcome: 'built', sections }
      })
      const browser = await browse({ recordReadout })
      await openForm(browser, browser.onScreenReady)
      await fill(browser, {
        query: weirQuery,
        date: '2026-11-02',
        lines: allSet,
      })
      browser.stdin.write(ENTER)
      await started.promise
      act(browser)
      await yieldMacrotask()
      held.settle()
      await waitFor(() =>
        expect(browser.plain()).toContain('Consultation kept in /journal/'),
      )
      expect(browser.onEnd).not.toHaveBeenCalled()
      expect(browser.steps.record).toHaveBeenCalledTimes(1)
    },
  )

  it.each([
    { key: 'Ctrl+C', act: (browser: Browser) => browser.stdin.write(CTRL_C) },
    {
      key: 'a SIGINT',
      act: (browser: Browser) => browser.interrupts.interrupt(),
    },
  ])('$key while the keep runs: it is kept all the same', async ({ act }) => {
    const held = deferred()
    const started = deferred()
    const record = vi.fn<JournalSteps['record']>(async (entry) => {
      started.settle()
      await held.promise
      return {
        outcome: 'kept',
        consultation: keptFrom(entry),
        file: '/journal/kept.md',
      }
    })
    const browser = await browse({ record })
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await started.promise
    act(browser)
    await yieldMacrotask()
    held.settle()
    await waitFor(() =>
      expect(browser.plain()).toContain(
        'Consultation kept in /journal/kept.md.',
      ),
    )
    expect(browser.onEnd).not.toHaveBeenCalled()
  })
})

// --- The run ------------------------------------------------------------------

afterEach(removeTemporaryJournals)

const temporaryJournal = () => temporaryJournalIn('history-record-')

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

const command = 'hexagram-history'
const catalogueFailed = line(
  portFailureLine(command, 'the Scripture Catalogue cannot be read'),
)
const clockFailed = line(portFailureLine(command, 'the Clock cannot be read'))
const journalWriteFailed = line(journalFailureLine(command, 'written'))
const journalReadFailed = line(journalFailureLine(command, 'read'))
const stdinLine = line('hexagram-history: stdin cannot be read')
const stdoutLine = line(stdoutUnwritableLine(command))

/** The Clock's reads: 2026-11-30 at 09:00 +08:00, a minute later at each read. */
function minuteClock(): () => Moment {
  let reads = 0
  return () => {
    const read = momentOf(Date.UTC(2026, 10, 30, 1, reads), '+08:00')
    reads += 1
    return read
  }
}

/** The Clock's read at `index` (0 first), as `minuteClock` gives it. */
const clockRead = (index: number): number => Date.UTC(2026, 10, 30, 1, index)

/** Enough draws for `ids` Consultation Ids. */
const drawsFor = (ids: number): readonly number[] =>
  Array.from({ length: ids }, () => idDraws).flat()

function portsOver(
  journalFolder: string,
  touched: string[],
  overrides: Partial<CommandPorts> = {},
): CommandPorts {
  return {
    ...recordingPorts(
      { journalFolder, clock: minuteClock(), draws: drawsFor(4) },
      { moment: momentOf(clockRead(0), '+08:00'), draws: idDraws },
      touched,
    ),
    ...overrides,
  }
}

async function keepAll(
  journalFolder: string,
  consultations: readonly Consultation[],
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

/** The Recorded Consultation the run keeps from `typed` at the Clock's `read`. */
function recordedAt(
  read: number,
  typed: {
    readonly query: string
    readonly divinedAt: DivinedAt
    readonly transformation: Transformation
  },
): RecordedConsultation {
  const id = `${timeCharacters(clockRead(read))}${idRandomPart}`
  if (!isConsultationId(id)) throw new Error(`${id} is no ULID`)
  return {
    origin: 'recorded',
    id,
    query: queryOf(typed.query),
    divinedAt: typed.divinedAt,
    transformation: typed.transformation,
  }
}

const keptLine = (journalFolder: string, consultation: Consultation): string =>
  line(
    consultationKeptLine(
      path.resolve(journalFolder, consultationFileName(consultation)),
      paletteFor(true),
    ),
  )

interface Run {
  readonly terminal: Terminal
  readonly screen: RecordingMount
  readonly browser: MountedScreen & Keyed
  /** How the full-screen run ended. */
  readonly exitCode: () => Promise<FullScreenOutcome | ExitCode>
}

async function start(options: {
  readonly ports: CommandPorts
  readonly env?: CommandIo['env']
}): Promise<Run> {
  const log: string[] = []
  const screen = recordingMount({ columns: 220, rows: 50 }, log)
  recordingMounts.push(screen)
  const terminal = fullScreenTerminal(options.env ?? {}, screen, log)
  const running = Promise.allSettled([
    Promise.resolve().then(() =>
      historyFullScreenRun(
        terminal.io,
        options.ports,
        defaultReadingPreference,
        'full-screen',
      ),
    ),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  const browser = await Promise.race([
    screen.mounted(),
    running.then((outcome) => {
      throw new Error(
        `the run ended before its screens: ${JSON.stringify(outcome)}`,
      )
    }),
  ])
  await waitForReady(browser.onReady)
  return {
    terminal,
    screen,
    browser,
    exitCode: async () => {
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
      expect(screen.screens.every((each) => each.unmounted())).toBe(true)
      expectWrittenBelowTheScreen(terminal)
      if (outcome.status === 'rejected') throw outcome.reason
      return outcome.value
    },
  }
}

const weir = {
  query: weirQuery,
  divinedAt: momentOf(Date.UTC(2026, 10, 2, 13, 14), '+08:00'),
  transformation: [9, 7, 7, 7, 7, 7] as const,
}
const weirTyped: Typed = {
  query: weirQuery,
  date: '2026-11-02',
  time: '21:14',
  offset: '+08:00',
  lines: allSet,
}
const ford = {
  query: 'Will the invented ford at Ostmere stay open?',
  divinedAt: dayOf(2026, 10, 28),
  transformation: [8, 8, 8, 8, 8, 8] as const,
}
const fordTyped: Typed = {
  query: ford.query,
  date: '2026-10-28',
  lines: [8, 8, 8, 8, 8, 8],
}

/** `r`, the form filled, Enter. */
async function recordInRun(run: Run, typed: Typed): Promise<void> {
  await openForm(run.browser, run.browser.onScreenReady)
  await fill(run.browser, typed)
  run.browser.stdin.write(ENTER)
}

async function keptShown(
  run: Run,
  journalFolder: string,
  consultation: Consultation,
): Promise<void> {
  await waitFor(() =>
    expect(run.browser.plain()).toContain(
      path.resolve(journalFolder, consultationFileName(consultation)),
    ),
  )
  await yieldMacrotask()
}

/** Escape from a kept Readout, back on the list listed again. */
async function backToList(run: Run): Promise<void> {
  run.browser.stdin.write(ESCAPE)
  await waitFor(() =>
    expect(run.browser.plain()).toContain(journalKeyHints.list),
  )
  await yieldMacrotask()
}

const streamEndings = [
  {
    stream: 'stdin ends',
    act: (terminal: Terminal) => terminal.endStdin(),
    expected: stdinLine,
  },
  {
    stream: 'stdout cannot be written',
    act: (terminal: Terminal) => terminal.failStdout(brokenPipe()),
    expected: stdoutLine,
  },
] as const

describe('the run: recording', () => {
  it('records and keeps a Consultation, the Clock read for the offset and the Id; quitting names it once below the screen, exit 0', async () => {
    const journalFolder = await temporaryJournal()
    await keepAll(journalFolder, [granary])
    const touched: string[] = []
    const run = await start({ ports: portsOver(journalFolder, touched) })
    expect(touched).not.toContain('Clock')
    await openForm(run.browser, run.browser.onScreenReady)
    expect(touched.filter((port) => port === 'Clock')).toHaveLength(1)
    await fill(run.browser, weirTyped)
    run.browser.stdin.write(ENTER)
    const kept = recordedAt(1, weir)
    await keptShown(run, journalFolder, kept)
    expect(run.browser.plain()).toContain(recordedTitle)
    await backToList(run)
    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder, kept))
    const all = await keptConsultations(journalFolder)
    expect(all).toHaveLength(2)
    expect(all).toContainEqual(kept)
  })

  it('two recorded in one run: one kept line each, in the order they were kept', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({ ports: portsOver(journalFolder, []) })
    await recordInRun(run, weirTyped)
    const first = recordedAt(1, weir)
    await keptShown(run, journalFolder, first)
    await backToList(run)
    await recordInRun(run, fordTyped)
    const second = recordedAt(3, ford)
    await keptShown(run, journalFolder, second)
    run.browser.stdin.write(CTRL_C)
    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: true })
    expect(run.terminal.stderr()).toBe(
      keptLine(journalFolder, first) + keptLine(journalFolder, second),
    )
  })

  it('a failed keep, then r: kept with a new Consultation Id', async () => {
    const journalFolder = await temporaryJournal()
    const ports = portsOver(journalFolder, [])
    const attempted: ConsultationId[] = []
    const run = await start({
      ports: {
        ...ports,
        consultationStore: {
          ...ports.consultationStore,
          keep: (consultation) => {
            attempted.push(consultation.id)
            return attempted.length === 1
              ? Promise.reject(new Error('an invented write failure'))
              : ports.consultationStore.keep(consultation)
          },
        },
      },
    })
    await recordInRun(run, weirTyped)
    await waitFor(() => expect(run.browser.plain()).toContain(keepFailedLine))
    await yieldMacrotask()
    run.browser.stdin.write('r')
    const kept = recordedAt(2, weir)
    await keptShown(run, journalFolder, kept)
    expect(attempted).toEqual([recordedAt(1, weir).id, kept.id])
    run.browser.stdin.write(CTRL_C)
    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: true })
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder, kept))
    expect(await keptConsultations(journalFolder)).toStrictEqual([kept])
  })

  it('the Clock fails as the form opens: its one line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({
      ports: portsOver(journalFolder, [], {
        clock: {
          now: () => {
            throw new Error('an invented Clock failure')
          },
        },
      }),
    })
    run.browser.stdin.write('r')
    expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
    expect(run.terminal.stderr()).toBe(clockFailed)
    expect(await filesIn(journalFolder)).toEqual([])
  })
})

describe('the run: the Catalogue fails while a Recorded Consultation’s Readout is built', () => {
  /** The bundled Catalogue whose Passage texts fail once `failing()` is true. */
  function catalogueFailingWhen(failing: () => boolean) {
    return {
      ...bundledScriptureCatalogue,
      passageTexts: (
        ...args: Parameters<typeof bundledScriptureCatalogue.passageTexts>
      ) =>
        failing()
          ? Promise.reject(new Error('the Catalogue failed'))
          : bundledScriptureCatalogue.passageTexts(...args),
    }
  }

  it('kept all the same: the earlier kept line, the Catalogue line, then this one’s kept line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    let keeps = 0
    const base = portsOver(journalFolder, [])
    const run = await start({
      ports: {
        ...base,
        scriptureCatalogue: catalogueFailingWhen(() => keeps >= 1),
        consultationStore: {
          ...base.consultationStore,
          keep: async (consultation) => {
            await base.consultationStore.keep(consultation)
            keeps += 1
          },
        },
      },
    })
    await recordInRun(run, weirTyped)
    const first = recordedAt(1, weir)
    await keptShown(run, journalFolder, first)
    await backToList(run)
    await recordInRun(run, fordTyped)
    const second = recordedAt(3, ford)
    expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
    expect(run.terminal.stderr()).toBe(
      keptLine(journalFolder, first) +
        catalogueFailed +
        keptLine(journalFolder, second),
    )
    expect(await keptConsultations(journalFolder)).toHaveLength(2)
  })

  it('and its keep fails: the Catalogue line, then the Journal line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const base = portsOver(journalFolder, [])
    const run = await start({
      ports: {
        ...base,
        scriptureCatalogue: catalogueFailingWhen(() => true),
        consultationStore: {
          ...base.consultationStore,
          keep: () => Promise.reject(new Error('an invented write failure')),
        },
      },
    })
    await recordInRun(run, weirTyped)
    expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
    expect(run.terminal.stderr()).toBe(catalogueFailed + journalWriteFailed)
  })
})

describe('the run: a stream that ends or fails', () => {
  it.each(streamEndings)(
    '$stream on the form: its line, exit 1, nothing kept',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({ ports: portsOver(journalFolder, []) })
      await openForm(run.browser, run.browser.onScreenReady)
      await typeText(run.browser, 'Will')
      act(run.terminal)
      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it.each(streamEndings)(
    '$stream while the Readout is built: built and kept first; the kept line, then its line, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const started = deferred()
      const held = deferred()
      const run = await start({
        ports: portsOver(journalFolder, [], {
          scriptureCatalogue: {
            ...bundledScriptureCatalogue,
            passageTexts: async (
              ...args: Parameters<typeof bundledScriptureCatalogue.passageTexts>
            ) => {
              started.settle()
              await held.promise
              return bundledScriptureCatalogue.passageTexts(...args)
            },
          },
        }),
      })
      await recordInRun(run, weirTyped)
      await started.promise
      act(run.terminal)
      await yieldMacrotask()
      expect(run.terminal.stderr()).toBe('')
      held.settle()
      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      const kept = recordedAt(1, weir)
      expect(run.terminal.stderr()).toBe(
        keptLine(journalFolder, kept) + expected,
      )
      expect(await keptConsultations(journalFolder)).toStrictEqual([kept])
    },
  )

  it.each(streamEndings)(
    '$stream while the keep runs: kept first; the kept line, then its line, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const base = portsOver(journalFolder, [])
      const started = deferred()
      const held = deferred()
      const run = await start({
        ports: {
          ...base,
          consultationStore: {
            ...base.consultationStore,
            keep: async (consultation) => {
              started.settle()
              await held.promise
              return base.consultationStore.keep(consultation)
            },
          },
        },
      })
      await recordInRun(run, weirTyped)
      await started.promise
      act(run.terminal)
      await yieldMacrotask()
      held.settle()
      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      const kept = recordedAt(1, weir)
      expect(run.terminal.stderr()).toBe(
        keptLine(journalFolder, kept) + expected,
      )
    },
  )

  it.each(streamEndings)(
    '$stream on the kept Readout: the kept line, then its line, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({ ports: portsOver(journalFolder, []) })
      await recordInRun(run, weirTyped)
      const kept = recordedAt(1, weir)
      await keptShown(run, journalFolder, kept)
      act(run.terminal)
      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(
        keptLine(journalFolder, kept) + expected,
      )
    },
  )

  it.each(streamEndings)(
    '$stream on the list after recording: the kept line, then its line, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({ ports: portsOver(journalFolder, []) })
      await recordInRun(run, weirTyped)
      const kept = recordedAt(1, weir)
      await keptShown(run, journalFolder, kept)
      await backToList(run)
      act(run.terminal)
      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(
        keptLine(journalFolder, kept) + expected,
      )
    },
  )
})

// --- Rows added for the approval of the Record form's tests ---------------

describe('the date and time fields take only what fits them', () => {
  /** The form open, the date field focused. */
  async function onDate(): Promise<Browser> {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, TAB)
    return browser
  }

  it('Backspace in the date takes off its last character', async () => {
    const browser = await onDate()
    await typeText(browser, '2026-11-02')
    await waitFor(() => expect(browser.plain()).toContain('2026-11-02'))
    await press(browser, BACKSPACE)
    await waitFor(() => {
      expect(browser.plain()).toContain('2026-11-0')
      expect(browser.plain()).not.toContain('2026-11-02')
    })
  })

  it('Backspace on an empty date changes nothing', async () => {
    const browser = await onDate()
    const before = browser.lastFrame()
    await press(browser, BACKSPACE)
    expect(browser.lastFrame()).toBe(before)
    expect(browser.plain()).toContain(divinedAtPlaceholders.date)
  })

  it('a key past the date’s room types nothing', async () => {
    const browser = await onDate()
    await typeText(browser, '2026-11-023')
    await waitFor(() => expect(browser.plain()).toContain('2026-11-02'))
    expect(browser.plain()).not.toContain('2026-11-023')
  })

  it.each([
    { shown: 'a letter', key: 'a' },
    { shown: 'a colon', key: ':' },
    { shown: 'a space', key: ' ' },
  ])('$shown in the date types nothing', async ({ key }) => {
    const browser = await onDate()
    await typeText(browser, '2026')
    await waitFor(() => expect(browser.plain()).toContain('2026'))
    const before = browser.lastFrame()
    await press(browser, key)
    expect(browser.lastFrame()).toBe(before)
  })

  it('Backspace in the time takes off its last character, and on an empty time changes nothing', async () => {
    const browser = await onDate()
    await press(browser, TAB)
    const empty = browser.lastFrame()
    await press(browser, BACKSPACE)
    expect(browser.lastFrame()).toBe(empty)
    await typeText(browser, '21:14')
    await waitFor(() => expect(browser.plain()).toContain('21:14'))
    await press(browser, BACKSPACE)
    await waitFor(() => {
      expect(browser.plain()).toContain('21:1')
      expect(browser.plain()).not.toContain('21:14')
    })
  })

  it('a key past the time’s room types nothing', async () => {
    const browser = await onDate()
    await press(browser, TAB)
    await typeText(browser, '21:145')
    await waitFor(() => expect(browser.plain()).toContain('21:14'))
    expect(browser.plain()).not.toContain('21:145')
  })

  it.each([
    { shown: 'a letter', key: 'x' },
    { shown: 'a hyphen', key: '-' },
  ])('$shown in the time types nothing', async ({ key }) => {
    const browser = await onDate()
    await press(browser, TAB)
    await typeText(browser, '21')
    await waitFor(() => expect(browser.plain()).toContain('21'))
    const before = browser.lastFrame()
    await press(browser, key)
    expect(browser.lastFrame()).toBe(before)
  })
})

describe('the Lines at their ends', () => {
  async function onLines(): Promise<Browser> {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, SHIFT_TAB)
    return browser
  }

  it('↓ on Line 1 chooses Line 6', async () => {
    const browser = await onLines()
    await press(browser, ARROW_DOWN, '7')
    await waitFor(() => expect(browser.plain()).toContain(lineText(6, 7)))
    expect(browser.plain()).toContain(lineText(1))
  })

  it('↑ on Line 6 chooses Line 1', async () => {
    const browser = await onLines()
    await press(browser, ARROW_UP, ARROW_UP, ARROW_UP, ARROW_UP, ARROW_UP)
    await press(browser, ARROW_UP, '8')
    await waitFor(() => expect(browser.plain()).toContain(lineText(1, 8)))
    expect(browser.plain()).toContain(lineText(6))
  })

  it('→ on 8 steps to 6, and ← on 6 steps to 8', async () => {
    const browser = await onLines()
    // The digit sets Line 1 and chooses Line 2; ↓ comes back to Line 1.
    await press(browser, '8', ARROW_DOWN, ARROW_RIGHT)
    await waitFor(() => expect(browser.plain()).toContain(lineText(1, 6)))
    await press(browser, ARROW_LEFT)
    await waitFor(() => expect(browser.plain()).toContain(lineText(1, 8)))
  })
})

describe('leaving a Readout whose keep failed, and the Catalogue failure’s keep', () => {
  it('Escape, then Y on discardRecorded: back on the list as it was, not listed again', async () => {
    const list = vi.fn<JournalSteps['list']>(() =>
      Promise.resolve({ outcome: 'listed' as const, listing }),
    )
    const browser = await browse({
      list,
      record: vi.fn<JournalSteps['record']>(() =>
        Promise.resolve({ outcome: 'not kept' as const }),
      ),
    })
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await waitFor(() => expect(browser.plain()).toContain(keepFailedLine))
    await yieldMacrotask()
    browser.stdin.write(ESCAPE)
    await confirmationOn(browser, browser.onConfirmationReady, discardRecorded)
    browser.stdin.write('y')
    await waitFor(() => {
      expect(browser.plain()).toContain(
        'Journal · 1 consultation · 1 unreadable',
      )
      expect(browser.plain()).toContain(granaryQuery)
      expect(browser.plain()).toContain(journalKeyHints.list)
    })
    expect(list).not.toHaveBeenCalled()
  })

  it('while the keep runs after a Catalogue failure, no Readout tab is shown', async () => {
    const held = deferred()
    const started = deferred()
    const browser = await browse({
      recordReadout: vi.fn<JournalSteps['recordReadout']>(() =>
        Promise.resolve({
          outcome: 'failed' as const,
          failure: 'catalogue' as const,
        }),
      ),
      record: vi.fn<JournalSteps['record']>(async (entry) => {
        started.settle()
        await held.promise
        return {
          outcome: 'kept',
          consultation: keptFrom(entry),
          file: '/journal/kept.md',
        }
      }),
    })
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await started.promise
    await yieldMacrotask()
    for (const label of [
      tabLabels.casting,
      tabLabels.standing,
      tabLabels.emerging,
    ])
      expect(browser.plain()).not.toContain(label)
    held.settle()
    await waitFor(() =>
      expect(browser.onEnd).toHaveBeenCalledWith({
        ending: 'failed',
        failure: 'catalogue',
      }),
    )
  })

  it('on an empty Journal, r opens the form', async () => {
    const browser = await browse({}, { rows: [], unreadable: [] })
    await openForm(browser, browser.onScreenReady)
    expect(browser.steps.currentOffset).toHaveBeenCalledTimes(1)
  })
})

describe('the run: a failed keep, and a failed re-list', () => {
  it.each(streamEndings)(
    '$stream on a Readout whose keep failed: the Journal line, then its line, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const base = portsOver(journalFolder, [])
      const run = await start({
        ports: {
          ...base,
          consultationStore: {
            ...base.consultationStore,
            keep: () => Promise.reject(new Error('an invented write failure')),
          },
        },
      })
      await recordInRun(run, weirTyped)
      await waitFor(() => expect(run.browser.plain()).toContain(keepFailedLine))
      act(run.terminal)
      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(journalWriteFailed + expected)
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it('the Journal cannot be listed again after Escape from the kept Readout: the kept line, then the Journal-read line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const base = portsOver(journalFolder, [])
    let kept = false
    const run = await start({
      ports: {
        ...base,
        consultationStore: {
          ...base.consultationStore,
          keep: async (consultation) => {
            await base.consultationStore.keep(consultation)
            kept = true
          },
          list: () =>
            kept
              ? Promise.reject(new Error('an invented read failure'))
              : base.consultationStore.list(),
        },
      },
    })
    await recordInRun(run, weirTyped)
    const consultation = recordedAt(1, weir)
    await keptShown(run, journalFolder, consultation)
    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
    expect(run.terminal.stderr()).toBe(
      keptLine(journalFolder, consultation) + journalReadFailed,
    )
  })
})

// --- Rows for the review of the Record form ------------------------------------

describe('a key that types or sets nothing leaves the check shown', () => {
  it.each([
    {
      shown: 'a letter in the date',
      // From the Transformation, back to the date.
      toField: [SHIFT_TAB, SHIFT_TAB, SHIFT_TAB],
      key: 'a',
    },
    { shown: 'Space on an unset Line', toField: [], key: SPACE },
    { shown: '← in the Query', toField: [TAB], key: ARROW_LEFT },
  ])(
    '$shown: the refusal stays; a Tab then clears it',
    async ({ toField, key }) => {
      const browser = await browse()
      await openForm(browser, browser.onScreenReady)
      await fill(browser, { query: weirQuery, date: '2026-11-02' })
      await press(browser, ...toField)
      browser.stdin.write(ENTER)
      await waitFor(() => expect(browser.plain()).toContain(refused.lines))
      await yieldMacrotask()
      browser.stdin.write(key)
      await yieldMacrotask()
      expect(browser.plain()).toContain(refused.lines)
      browser.stdin.write(TAB)
      await waitFor(() => expect(browser.plain()).not.toContain(refused.lines))
    },
  )

  it('↑ on Line 6 chooses Line 1, and that clears the refusal', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await fill(browser, { query: weirQuery, date: '2026-11-02' })
    await press(browser, ARROW_UP, ARROW_UP, ARROW_UP, ARROW_UP, ARROW_UP)
    browser.stdin.write(ENTER)
    await waitFor(() => expect(browser.plain()).toContain(refused.lines))
    await yieldMacrotask()
    browser.stdin.write(ARROW_UP)
    await waitFor(() => expect(browser.plain()).not.toContain(refused.lines))
  })
})

describe('a pasted chunk in the date', () => {
  it.each([
    { shown: 'holding a letter', chunk: '2026-1x-02' },
    { shown: 'longer than the field’s room', chunk: '2026-11-023' },
  ])('$shown types nothing', async ({ chunk }) => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, TAB)
    const before = browser.lastFrame()
    browser.stdin.write(chunk)
    await yieldMacrotask()
    expect(browser.lastFrame()).toBe(before)
    expect(browser.plain()).toContain(divinedAtPlaceholders.date)
  })
})

describe('a pasted chunk in the Transformation field', () => {
  it('six digits in one chunk set nothing', async () => {
    const browser = await browse()
    await openForm(browser, browser.onScreenReady)
    await press(browser, SHIFT_TAB)
    const before = browser.lastFrame()
    browser.stdin.write('977777')
    await yieldMacrotask()
    expect(browser.lastFrame()).toBe(before)
    expect(browser.plain()).toContain(lineText(1))
  })
})

describe('the Record form’s confirmations at 60×8', () => {
  const short = { columns: 60, rows: 8 }

  /** `r`, then the form's keys bound: its title may not fit 8 rows. */
  async function openShortForm(browser: Browser): Promise<void> {
    browser.stdin.write('r')
    await waitFor(() =>
      expect(browser.steps.currentOffset).toHaveBeenCalledTimes(1),
    )
    await waitFor(() => expect(browser.onScreenReady).toHaveBeenCalled())
    await yieldMacrotask()
  }

  it('discardRecord from the form shows its prompt, and Y returns to the list', async () => {
    const browser = await browse({}, listing, short)
    await openShortForm(browser)
    await press(browser, 'W')
    browser.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(browser.plain()).toContain(discardRecord.prompt)
      expect(browser.onConfirmationReady).toHaveBeenCalled()
    })
    browser.stdin.write('y')
    await waitFor(() => {
      expect(browser.plain()).not.toContain(discardRecord.prompt)
      expect(browser.plain()).not.toContain(recordTitle)
    })
    expect(browser.onEnd).not.toHaveBeenCalled()
  })

  it('discardRecorded from a failed keep shows its prompt, and Y returns to the list', async () => {
    const browser = await browse(
      {
        record: vi.fn<JournalSteps['record']>(() =>
          Promise.resolve({ outcome: 'not kept' as const }),
        ),
      },
      listing,
      short,
    )
    await openShortForm(browser)
    await fill(browser, { query: weirQuery, date: '2026-11-02', lines: allSet })
    browser.stdin.write(ENTER)
    await waitFor(() => expect(browser.steps.record).toHaveBeenCalledTimes(1))
    await waitFor(() =>
      expect(browser.onScreenReady.mock.calls.length).toBeGreaterThan(1),
    )
    await yieldMacrotask()
    browser.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(browser.plain()).toContain(discardRecorded.prompt)
      expect(browser.onConfirmationReady).toHaveBeenCalled()
    })
    browser.stdin.write('y')
    await waitFor(() => {
      expect(browser.plain()).not.toContain(discardRecorded.prompt)
      expect(browser.plain()).not.toContain(recordedTitle)
    })
    expect(browser.steps.record).toHaveBeenCalledTimes(1)
    expect(browser.onEnd).not.toHaveBeenCalled()
  })
})

describe('the run: a Consultation whose keep failed, discarded', () => {
  /** A keep that always fails, recorded, Escape, then Y on discardRecorded. */
  async function discarded(): Promise<{ run: Run; journalFolder: string }> {
    const journalFolder = await temporaryJournal()
    const base = portsOver(journalFolder, [])
    const run = await start({
      ports: {
        ...base,
        consultationStore: {
          ...base.consultationStore,
          keep: () => Promise.reject(new Error('an invented write failure')),
        },
      },
    })
    await recordInRun(run, weirTyped)
    await waitFor(() => expect(run.browser.plain()).toContain(keepFailedLine))
    await yieldMacrotask()
    run.browser.stdin.write(ESCAPE)
    await confirmationOn(
      run.browser,
      run.browser.onConfirmationReady,
      discardRecorded,
    )
    run.browser.stdin.write('y')
    await waitFor(() =>
      expect(run.browser.plain()).toContain(journalKeyHints.empty),
    )
    await yieldMacrotask()
    return { run, journalFolder }
  }

  it.each(streamEndings)(
    '$stream later, on the list: only its line, exit 1, no Journal line for the discarded one',
    async ({ act, expected }) => {
      const { run, journalFolder } = await discarded()
      act(run.terminal)
      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it('Escape then quits the list: nothing written, exit 0', async () => {
    const { run, journalFolder } = await discarded()
    run.browser.stdin.write(ESCAPE)
    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    expect(run.terminal.stderr()).toBe('')
    expect(await filesIn(journalFolder)).toEqual([])
  })
})
