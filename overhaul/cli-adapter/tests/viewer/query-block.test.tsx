import type { Consultation } from '@hexagram/consultation-journal/consultation'
import { isConsultationId } from '@hexagram/consultation-journal/consultation-id'
import {
  isDay,
  isUtcOffset,
  type UtcOffset,
} from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import type {
  AutomaticDivisionSteps,
  AutomaticEnding,
} from '#src/viewer/automatic-flow.js'
import {
  AutomaticViewer,
  type AutomaticViewerProps,
} from '#src/viewer/automatic-viewer.js'
import {
  JournalBrowser,
  type JournalBrowserProps,
} from '#src/viewer/journal-browser.js'
import type {
  ConsultationRow,
  JournalListing,
  JournalSteps,
} from '#src/viewer/journal-flow.js'
import { journalKeyHints, recordTitle } from '#src/viewer/journal-wording.js'
import { defaultPace } from '#src/viewer/playback-pace.js'
import type { RecordEntry } from '#src/viewer/record-flow.js'
import {
  automaticViewerTitle,
  countPrompts,
  keepFailedLine,
  keepingLine,
  keyHints,
  physicalKeyHints,
  physicalViewerTitle,
  queryPlaceholder,
  stripText,
  tooShortNotice,
  transcriptionTitle,
  virtualViewerTitle,
} from '#src/viewer/viewer-wording.js'

import {
  fitsTerminal,
  plainFrame,
  renderAt,
  sgrParameters,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { ARROW_UP, ENTER, SPACE, TAB } from '../support/keystrokes.js'
import { xZhiXCounts } from '../support/physical-casting.js'
import {
  commitRound,
  fakePhysicalSteps,
  formsReady,
  mountPhysicalViewer,
  unmountAllPhysical,
} from '../support/physical-viewer-mount.js'
import { occurrences, queryBlockOf, titleRow } from '../support/query-block.js'
import { inkSectionsFixture, readoutCases } from '../support/readout-cases.js'
import { xZhiXAfter, xZhiXPicks } from '../support/virtual-casting.js'
import {
  deferred,
  enterPick,
  fakeSignals,
  fakeVirtualSteps,
  mountVirtualViewer,
  roundsReady,
  unmountAll,
} from '../support/virtual-viewer-mount.js'
import { xZhiX } from '../support/x-zhi-x-cast.js'

// The casting screens' Query block and the title's Divined At (CLI
// manual, sections 5 and 6.3 to 6.5): from the first frame until the
// screen closes, `QUERY:`, a blank, the Query box, then the blank above
// the tab bar, so nothing below it moves when the last Line completes;
// once the Consultation is kept, its Divined At joins the title line, and
// nowhere else. Physical Division needs 34 rows for the block and the
// Transcription form. Each Viewer runs over fake steps that cast X之X,
// whose Divined At is 2026-11-02 21:14 (+08:00): no port, no Journal, no
// bin. Each Viewer is mounted at a size and its `onReady` awaited, and
// each stage's keys are written only once its witness has fired
// (ADR-0012).
//
// The opened and Recorded Readouts draw the same block from their first
// frame and put their Divined At in the title, a Query of several
// lines in full, each row with its own `▌` (sections 3, 5, 6.7 and 6.8).
// They are drawn by the Journal browser over steps each row scripts; the
// Readout from Home is `record-run.test.tsx`'s.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

/** X之X's Divined At as `divinedAtText` writes it. */
const divinedAt = '2026-11-02 21:14'

const PAGE_DOWN = '\u001B[6~'

const query = 'Will the ford hold?'

/** Invented, and long enough to wrap in the box at 80 and 100 columns. */
const longQuery =
  'Should the ferry at Westmill keep running through the winter floods, ' +
  'or should the villages on both banks wait for the stone bridge that ' +
  'the Steward promised them before the spring fair, and if they wait, ' +
  'who carries the grain across in the meantime?'

const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')

/** The words the Query section of the Readout fixture holds, never drawn. */
const sectionQuery = xZhiX.query

type KeepOutcome = Awaited<ReturnType<AutomaticDivisionSteps['keep']>>

const kept: KeepOutcome = { outcome: 'kept', file: 'journal/a.md' }

/** A casting screen as a row drives it. */
interface Screen {
  readonly stdin: { readonly write: (data: string) => void }
  /** The last frame, without its escape codes. */
  readonly plain: () => string
  /** The last frame as drawn, escape codes and all. */
  readonly frame: () => string
  readonly keep: Mock<(...args: never[]) => Promise<KeepOutcome>>
  /** Types `text`, waits for it in the box, presses Enter, waits for the first Round. */
  readonly enter: (text: string) => Promise<void>
  /** Completes the last Line, so the Consultation is built and kept. */
  readonly finish: () => Promise<void>
}

/** A Division Method's casting screen, its title, and how it is mounted. */
interface Method {
  readonly name: string
  readonly title: string
  readonly columns: number
  readonly rows: number
  readonly mount: (columns: number, rows: number) => Promise<Screen>
}

/** The Query box's rows: those that start with its bar, trimmed. */
function boxRows(plain: string): readonly string[] {
  return plain
    .split('\n')
    .filter((row) => row.trimStart().startsWith('▌'))
    .map((row) => row.trim())
}

/** The box's text without its bars or any spacing, to compare a wrapped Query. */
const boxText = (plain: string): string =>
  boxRows(plain)
    .map((row) => row.replace('▌', ''))
    .join('')
    .replaceAll(/\s+/gu, '')

const unspaced = (text: string): string => text.replaceAll(/\s+/gu, '')

/** Waits for `text` to be in the box, wrapped or not. */
async function typedInBox(screen: Screen, text: string): Promise<void> {
  await waitFor(() => expect(boxText(screen.plain())).toBe(unspaced(text)))
}

// --- the three casting screens ------------------------------------------

const automaticMounts: { unmount: () => void }[] = []

afterEach(() => {
  for (const each of automaticMounts.splice(0)) each.unmount()
  unmountAll()
  unmountAllPhysical()
})

async function mountAutomatic(columns: number, rows: number): Promise<Screen> {
  const steps = {
    cast: vi.fn<AutomaticDivisionSteps['cast']>((typed) => ({
      outcome: 'cast',
      consultation: { ...xZhiX, query: typed },
    })),
    readout: vi.fn<AutomaticDivisionSteps['readout']>(() =>
      Promise.resolve({ outcome: 'built', sections }),
    ),
    keep: vi.fn<AutomaticDivisionSteps['keep']>(() => Promise.resolve(kept)),
  } satisfies AutomaticDivisionSteps
  const onReady = vi.fn()
  const onRoundReady = vi.fn()
  const props: AutomaticViewerProps = {
    steps,
    typedInput: true,
    colour: true,
    wrapWidth: 120,
    pace: defaultPace,
    signals: fakeSignals().signals,
    onEnd: vi.fn<(ending: AutomaticEnding) => void>(),
    onReady,
    onRoundReady,
  }
  const screen = await renderAt(<AutomaticViewer {...props} />, columns, rows)
  automaticMounts.push(screen)
  await waitForReady(onReady)
  const mounted: Screen = {
    stdin: screen.stdin,
    plain: () => plainFrame(screen.lastFrame() ?? ''),
    frame: () => screen.lastFrame() ?? '',
    keep: steps.keep,
    enter: async (text) => {
      screen.stdin.write(text)
      await typedInBox(mounted, text)
      screen.stdin.write(ENTER)
      await waitForReady(onRoundReady)
    },
    finish: async () => {
      // Space skips the rest of the playback (section 6.3).
      screen.stdin.write(SPACE)
      await Promise.resolve()
    },
  }
  return mounted
}

async function mountVirtual(columns: number, rows: number): Promise<Screen> {
  const steps = fakeVirtualSteps(xZhiXAfter(17))
  const screen = await mountVirtualViewer(
    { typedInput: true, steps },
    columns,
    rows,
  )
  const mounted: Screen = {
    stdin: screen.stdin,
    plain: screen.plain,
    frame: screen.frame,
    keep: steps.keep,
    enter: async (text) => {
      screen.stdin.write(text)
      await typedInBox(mounted, text)
      screen.stdin.write(ENTER)
      await roundsReady(screen, 1)
    },
    finish: async () => {
      await enterPick(screen, String(xZhiXPicks[17]))
    },
  }
  return mounted
}

async function mountPhysical(columns: number, rows: number): Promise<Screen> {
  const steps = fakePhysicalSteps(xZhiXAfter(17))
  const screen = await mountPhysicalViewer(
    { steps, pace: { revealMs: 0 } },
    columns,
    rows,
  )
  const mounted: Screen = {
    stdin: screen.stdin,
    plain: screen.plain,
    frame: screen.frame,
    keep: steps.keep,
    enter: async (text) => {
      screen.stdin.write(text)
      await typedInBox(mounted, text)
      screen.stdin.write(ENTER)
      await formsReady(screen, 1)
    },
    finish: async () => {
      await commitRound(screen, xZhiXCounts(18))
    },
  }
  return mounted
}

const methods: readonly Method[] = [
  {
    name: 'Automatic Division',
    title: automaticViewerTitle,
    columns: 80,
    rows: 24,
    mount: mountAutomatic,
  },
  {
    name: 'Virtual Division',
    title: virtualViewerTitle,
    columns: 80,
    rows: 24,
    mount: mountVirtual,
  },
  {
    name: 'Physical Division',
    title: physicalViewerTitle,
    columns: 100,
    rows: 40,
    mount: mountPhysical,
  },
]

const mount = (method: Method): Promise<Screen> =>
  method.mount(method.columns, method.rows)

/** Waits for the kept Readout: its tabs unlocked, its key hints shown. */
async function keptShown(screen: Screen): Promise<void> {
  await waitFor(() => expect(screen.plain()).toContain(keyHints.readout))
}

describe.each(methods)('$name: the Query block', (method) => {
  it('opens with QUERY:, a blank, the empty box with its placeholder, then a blank above the tab bar', async () => {
    const screen = await mount(method)
    const plain = screen.plain()
    const block = queryBlockOf(plain)
    expect(block.heading).toBe(
      plain.split('\n').findIndex((row) => row.includes(method.title)) + 1,
    )
    expect(block.box).toHaveLength(1)
    expect(block.box[0]).toContain(queryPlaceholder)
  })

  it('keeps the block and the tab bar on their rows from the first frame through the Casting to the kept Readout', async () => {
    const screen = await mount(method)
    const first = queryBlockOf(screen.plain())
    await screen.enter(query)
    const entered = queryBlockOf(screen.plain())
    expect(entered).toEqual({ ...first, box: [`▌ ${query}`] })
    await screen.finish()
    await keptShown(screen)
    expect(queryBlockOf(screen.plain())).toEqual(entered)
  })

  it('shows the Query entered in its box once kept, never the Readout’s Query section', async () => {
    const screen = await mount(method)
    await screen.enter(query)
    await screen.finish()
    await keptShown(screen)
    expect(queryBlockOf(screen.plain()).box).toEqual([`▌ ${query}`])
    expect(screen.plain()).not.toContain(sectionQuery)
  })

  it('titles the screen as today until kept, then adds · and the Divined At, which shows nowhere else', async () => {
    const screen = await mount(method)
    expect(titleRow(screen.plain(), method.title)).toBe(method.title)
    await screen.enter(query)
    expect(titleRow(screen.plain(), method.title)).toBe(method.title)
    expect(screen.plain()).not.toContain(divinedAt)
    await screen.finish()
    await keptShown(screen)
    expect(titleRow(screen.plain(), method.title)).toBe(
      `${method.title} · ${divinedAt}`,
    )
    expect(occurrences(screen.plain(), divinedAt)).toBe(1)
  })

  it('while the keep runs: today’s title, no Divined At, the block and the tab bar unmoved', async () => {
    const screen = await mount(method)
    const first = queryBlockOf(screen.plain())
    const keep = deferred<KeepOutcome>()
    screen.keep.mockImplementation(() => keep.promise)
    await screen.enter(query)
    await screen.finish()
    await waitFor(() => expect(screen.plain()).toContain(keepingLine))
    expect(titleRow(screen.plain(), method.title)).toBe(method.title)
    expect(screen.plain()).not.toContain(divinedAt)
    expect(queryBlockOf(screen.plain())).toEqual({
      ...first,
      box: [`▌ ${query}`],
    })
    keep.settle(kept)
    await keptShown(screen)
  })

  it('when the keep fails: today’s title, no Divined At, the block and the tab bar unmoved; kept on r, the title gains it', async () => {
    const screen = await mount(method)
    const first = queryBlockOf(screen.plain())
    screen.keep.mockResolvedValueOnce({ outcome: 'failed' })
    await screen.enter(query)
    await screen.finish()
    await waitFor(() => expect(screen.plain()).toContain(keepFailedLine))
    expect(titleRow(screen.plain(), method.title)).toBe(method.title)
    expect(screen.plain()).not.toContain(divinedAt)
    expect(queryBlockOf(screen.plain())).toEqual({
      ...first,
      box: [`▌ ${query}`],
    })
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write('r')
    await keptShown(screen)
    expect(titleRow(screen.plain(), method.title)).toBe(
      `${method.title} · ${divinedAt}`,
    )
    expect(queryBlockOf(screen.plain())).toEqual({
      ...first,
      box: [`▌ ${query}`],
    })
  })

  it('once kept, another tab and a scroll leave the block and the tab bar in place', async () => {
    const screen = await mount(method)
    await screen.enter(query)
    await screen.finish()
    await keptShown(screen)
    const keptFrame = screen.plain()
    const before = queryBlockOf(keptFrame)
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(TAB)
    await waitFor(() => expect(screen.plain()).not.toBe(keptFrame))
    screen.stdin.write(PAGE_DOWN)
    await yieldMacrotask()
    expect(queryBlockOf(screen.plain())).toEqual(before)
  })

  it('draws QUERY: bold grey, and once entered ▌ dim and the Query bold white, with no cursor', async () => {
    const screen = await mount(method)
    await screen.enter(query)
    const styled = (frame: string): void => {
      const rows = frame.split('\n')
      const heading = rows.find((row) => plainFrame(row).trim() === 'QUERY:')
      expect(heading).toBeDefined()
      const headingStyle = sgrParameters(
        (heading ?? '').slice(0, (heading ?? '').indexOf('QUERY:')),
      )
      expect(headingStyle.has(1)).toBe(true)
      expect(headingStyle.has(90)).toBe(true)

      const box = rows.find((row) => plainFrame(row).includes('▌'))
      expect(box).toBeDefined()
      const row = box ?? ''
      expect(plainFrame(row).trim()).toBe(`▌ ${query}`)
      const bar = row.indexOf('▌')
      expect(sgrParameters(row.slice(0, bar)).has(2)).toBe(true)
      const queryStyle = sgrParameters(row.slice(bar + 1, row.indexOf(query)))
      expect(queryStyle.has(1)).toBe(true)
      expect(queryStyle.has(97)).toBe(true)
      // A cursor drawn as an attribute: underline, blink or inverse.
      for (const cursor of [4, 5, 7])
        expect(sgrParameters(row).has(cursor)).toBe(false)
    }
    styled(screen.frame())
    await screen.finish()
    await keptShown(screen)
    styled(screen.frame())
  })

  it('wraps a long Query, each row with its own ▌, and the block does not move from Enter to the kept Readout', async () => {
    const screen = await mount(method)
    await screen.enter(longQuery)
    const entered = queryBlockOf(screen.plain())
    expect(entered.box.length).toBeGreaterThan(1)
    for (const row of entered.box) expect(row.startsWith('▌')).toBe(true)
    expect(boxText(screen.plain())).toBe(unspaced(longQuery))
    await screen.finish()
    await keptShown(screen)
    expect(queryBlockOf(screen.plain())).toEqual(entered)
  })
})

// --- Physical Division's height ----------------------------------------

describe('Physical Division at its minimum height', () => {
  /** The Physical Viewer at `rows`, its Query entered and the form shown. */
  async function transcribingAt(rows: number) {
    const screen = await mountPhysicalViewer(
      { steps: fakePhysicalSteps(xZhiXAfter(17)), pace: { revealMs: 0 } },
      100,
      rows,
    )
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    screen.stdin.write(ENTER)
    await formsReady(screen, 1)
    return screen
  }

  /** Waits for the form of the last Round, awaiting its counts. */
  async function formShown(screen: { readonly plain: () => string }) {
    await waitFor(() => {
      expect(screen.plain()).toContain(transcriptionTitle(6, 3))
      expect(screen.plain()).toContain(stripText({ strip: 'complete' }))
    })
  }

  it('at exactly 34 rows, fits the title, the Query block, the Transcription form and its key hints', async () => {
    const screen = await transcribingAt(34)
    await formShown(screen)
    const plain = screen.plain()
    expect(fitsTerminal(screen.frame(), 100, 34)).toBe(true)
    expect(titleRow(plain, physicalViewerTitle)).toBe(physicalViewerTitle)
    expect(queryBlockOf(plain).box).toEqual([`▌ ${query}`])
    expect(plain).toContain(countPrompts.pilesLeft)
    expect(plain).toContain(physicalKeyHints.retractable.slice(0, 59))
    expect(plain).not.toContain(tooShortNotice(34)[1])
  })

  it('at 33 rows, the notice naming 34 replaces the form and the Query block stays; at 34 the form is back', async () => {
    const screen = await transcribingAt(40)
    await formShown(screen)
    screen.resizeTo(100, 33)
    await waitFor(() => {
      for (const row of tooShortNotice(33))
        expect(screen.plain()).toContain(row)
    })
    expect(tooShortNotice(33)[0]).toBe(
      'This terminal is 33 rows tall; Physical Division needs at least 34.',
    )
    expect(screen.plain()).not.toContain(transcriptionTitle(6, 3))
    expect(queryBlockOf(screen.plain()).box).toEqual([`▌ ${query}`])
    screen.resizeTo(100, 34)
    await formShown(screen)
    expect(screen.plain()).not.toContain(tooShortNotice(34)[1])
  })
})

// --- the opened and Recorded Readouts ------------------------------------

/** Steps that fail the row if run, as the Journal browser's own tests do. */
const unrun = (step: string) => (): never => {
  throw new Error(`the browser ran the ${step} step`)
}

function journalSteps(overrides: Partial<JournalSteps> = {}) {
  return {
    list: vi.fn<JournalSteps['list']>(() =>
      Promise.resolve({ outcome: 'listed' as const, listing: emptyListing }),
    ),
    open: vi.fn<JournalSteps['open']>(unrun('open')),
    remove: vi.fn<JournalSteps['remove']>(unrun('remove')),
    currentOffset: vi.fn<JournalSteps['currentOffset']>(() => ({
      outcome: 'read' as const,
      offset: offsetOf('+08:00'),
    })),
    recordReadout: vi.fn<JournalSteps['recordReadout']>(() =>
      Promise.resolve({ outcome: 'built' as const, sections }),
    ),
    record: vi.fn<JournalSteps['record']>((entry) =>
      Promise.resolve({
        outcome: 'kept' as const,
        consultation: recordedFrom(entry),
        file: recordedFile,
      }),
    ),
    ...overrides,
  }
}

const emptyListing: JournalListing = { rows: [], unreadable: [] }

function offsetOf(text: string): UtcOffset {
  if (!isUtcOffset(text)) throw new Error(`${text} is no offset`)
  return text
}

/** A file name holding no date, so a Divined At on screen is the title's. */
const openedFile = '/journal/opened.md'
const recordedFile = '/journal/recorded.md'

function recordedFrom(entry: RecordEntry): RecordedConsultation {
  const id = '01M6E6AHA84T7V2M5N6P0R0009'
  if (!isConsultationId(id)) throw new Error(`${id} is no ULID`)
  return {
    origin: 'recorded',
    id,
    query: entry.query,
    divinedAt: entry.divinedAt,
    transformation: entry.transformation,
  }
}

/** The Journal browser as a row drives it. */
interface Journal {
  readonly stdin: { readonly write: (data: string) => void }
  readonly plain: () => string
  readonly frame: () => string
  readonly onScreenReady: Mock<() => void>
}

const journals: { unmount: () => void }[] = []

afterEach(() => {
  for (const each of journals.splice(0)) each.unmount()
})

async function mountJournal(
  listing: JournalListing,
  steps: ReturnType<typeof journalSteps>,
  colour = true,
): Promise<Journal> {
  const onReady = vi.fn()
  const onScreenReady = vi.fn()
  const props: JournalBrowserProps = {
    listing,
    steps,
    colour,
    wrapWidth: 120,
    signals: fakeSignals().signals,
    onEnd: vi.fn(),
    onRecordDiscarded: vi.fn(),
    onReady,
    onScreenReady,
    onConfirmationReady: vi.fn(),
  }
  const screen = await renderAt(<JournalBrowser {...props} />, 120, 40)
  journals.push(screen)
  await waitForReady(onReady)
  return {
    stdin: screen.stdin,
    plain: () => plainFrame(screen.lastFrame() ?? ''),
    frame: () => screen.lastFrame() ?? '',
    onScreenReady,
  }
}

/** The Readout opened from a list of `consultation` alone. */
async function opened(
  consultation: Consultation,
  colour = true,
): Promise<Journal> {
  const row: ConsultationRow = {
    consultation,
    standing: { receivedSequenceNumber: 1, name: '乾' },
    emerging: undefined,
    file: openedFile,
  }
  const open = vi.fn<JournalSteps['open']>(() =>
    Promise.resolve({
      outcome: 'opened' as const,
      consultation,
      sections,
      file: openedFile,
    }),
  )
  const journal = await mountJournal(
    { rows: [row], unreadable: [] },
    journalSteps({ open }),
    colour,
  )
  journal.stdin.write(ENTER)
  await waitFor(() => {
    expect(journal.plain()).toContain(journalKeyHints.readout)
    expect(journal.onScreenReady).toHaveBeenCalled()
  })
  return journal
}

/** The Readout fixtures' Consultations by name. */
function caseNamed(name: string): Consultation {
  const found = readoutCases.find((each) => each.name === name)
  if (found === undefined) throw new Error(`no Readout case ${name}`)
  return found.consultation
}

/** Each opened Consultation, its title, and its Divined At as `divinedAtText` writes it. */
const openedCases = [
  {
    shown: 'Automatic Division',
    consultation: caseNamed('cast-x-zhi-x'),
    title: 'Consultation · Automatic Division',
    divinedAt: '2026-11-02 21:14',
  },
  {
    shown: 'Virtual Division',
    consultation: caseNamed('cast-all-moving'),
    title: 'Consultation · Virtual Division',
    divinedAt: '2026-11-05 07:45',
  },
  {
    shown: 'Physical Division',
    consultation: caseNamed('cast-several-moving'),
    title: 'Consultation · Physical Division',
    divinedAt: '2026-11-12 23:59',
  },
  {
    shown: 'Recorded with a date and time, its Query on two lines',
    consultation: caseNamed('recorded-moment'),
    title: 'Consultation · Recorded',
    divinedAt: '2026-10-30 08:05',
  },
  {
    shown: 'Recorded with a date only',
    consultation: caseNamed('recorded-day'),
    title: 'Consultation · Recorded',
    divinedAt: '2026-10-28',
  },
] as const

/** The index of the row holding `text`. */
const rowOf = (plain: string, text: string): number =>
  plain.split('\n').findIndex((row) => row.includes(text))

describe.each(openedCases)('the opened Readout, $shown', (each) => {
  const lines = each.consultation.query.split('\n')

  it('titles it with · and its Divined At from the first frame, which shows nowhere else', async () => {
    const journal = await opened(each.consultation)
    expect(titleRow(journal.plain(), each.title)).toBe(
      `${each.title} · ${each.divinedAt}`,
    )
    expect(occurrences(journal.plain(), each.divinedAt)).toBe(1)
  })

  it('draws QUERY: on the row after the title, a blank, the box with each line of the Query, then a blank above the tab bar', async () => {
    const journal = await opened(each.consultation)
    const plain = journal.plain()
    const block = queryBlockOf(plain)
    expect(block.heading).toBe(rowOf(plain, each.title) + 1)
    expect(block.box).toHaveLength(lines.length)
    for (const row of block.box) expect(row.startsWith('▌')).toBe(true)
    expect(boxText(plain)).toBe(unspaced(each.consultation.query))
  })

  it('shows the Query in its box only, never the Readout’s Query section', async () => {
    const journal = await opened(each.consultation)
    const plain = journal.plain()
    expect(occurrences(plain, 'QUERY:')).toBe(1)
    for (const text of lines) expect(occurrences(plain, text)).toBe(1)
  })

  it('another tab and a scroll leave the block and the tab bar in place', async () => {
    const journal = await opened(each.consultation)
    const openedFrame = journal.plain()
    const before = queryBlockOf(openedFrame)
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    journal.stdin.write(TAB)
    await waitFor(() => expect(journal.plain()).not.toBe(openedFrame))
    journal.stdin.write(PAGE_DOWN)
    await yieldMacrotask()
    expect(queryBlockOf(journal.plain())).toEqual(before)
  })
})

describe('the opened Readout: the Query block’s style', () => {
  it('draws QUERY: bold grey, ▌ dim and the Query bold white, with no cursor', async () => {
    const consultation = caseNamed('cast-x-zhi-x')
    const journal = await opened(consultation)
    const rows = journal.frame().split('\n')
    const heading = rows.find((row) => plainFrame(row).trim() === 'QUERY:')
    expect(heading).toBeDefined()
    const headingStyle = sgrParameters(
      (heading ?? '').slice(0, (heading ?? '').indexOf('QUERY:')),
    )
    expect(headingStyle.has(1)).toBe(true)
    expect(headingStyle.has(90)).toBe(true)

    const row = rows.find((each) => plainFrame(each).includes('▌')) ?? ''
    expect(plainFrame(row).trim()).toBe(`▌ ${consultation.query}`)
    const bar = row.indexOf('▌')
    expect(sgrParameters(row.slice(0, bar)).has(2)).toBe(true)
    const queryStyle = sgrParameters(
      row.slice(bar + 1, row.indexOf(consultation.query)),
    )
    expect(queryStyle.has(1)).toBe(true)
    expect(queryStyle.has(97)).toBe(true)
    // A cursor drawn as an attribute: underline, blink or inverse.
    for (const cursor of [4, 5, 7])
      expect(sgrParameters(row).has(cursor)).toBe(false)
  })
})

// A Query from the Journal, shown in the box as a terminal may be given
// it (CLI manual, section 3): each control character as U+FFFD, one for
// one, and each line break, LF, CR LF or a lone CR, as one LF.

const replacement = '�'

/** A Recorded Consultation of 乾之乾, dated to the day, asking `text`. */
function recordedAsking(text: string): RecordedConsultation {
  const id = '01M6E6AHA84T7V2M5N6P0R1S2Q'
  const day = { precision: 'day', year: 2026, month: 11, day: 3 } as const
  if (!isConsultationId(id) || !isQuery(text) || !isDay(day))
    throw new Error('invalid invented Consultation')
  return {
    origin: 'recorded',
    id,
    query: text,
    divinedAt: day,
    transformation: [7, 7, 7, 7, 7, 7],
  }
}

/** Each pair: the Query as kept, and the Query as the terminal is given it. */
const shownQueries = [
  {
    shown: 'an escape sequence that would rename the window',
    kept: 'Will the granary\u001B]0;owned\u0007 hold?',
    expected: `Will the granary${replacement}]0;owned${replacement} hold?`,
  },
  {
    shown: 'a CSI sequence that would clear the screen',
    kept: 'Will the mill\u001B[2J at Brackenford turn?',
    expected: `Will the mill${replacement}[2J at Brackenford turn?`,
  },
  {
    shown: 'a tab',
    kept: 'Will the weir\thold?',
    expected: `Will the weir${replacement}hold?`,
  },
  {
    shown: 'a C1 control character',
    kept: 'Will the ferry\u009B run?',
    expected: `Will the ferry${replacement} run?`,
  },
  {
    shown: 'a CR LF',
    kept: 'Should the guild keep its old ledger?\r\nOr start a new one?',
    expected: 'Should the guild keep its old ledger?\nOr start a new one?',
  },
  {
    shown: 'a lone CR',
    kept: 'Should the guild keep its old ledger?\rOr start a new one?',
    expected: 'Should the guild keep its old ledger?\nOr start a new one?',
  },
  {
    shown: 'a blank line of CR LFs, and a control character on the second line',
    kept: 'First line\r\n\r\nSecond\u0007 line',
    expected: `First line\n\nSecond${replacement} line`,
    // The blank line keeps its row, its ▌ alone.
    box: ['▌ First line', '▌', `▌ Second${replacement} line`],
  },
] as const

/** The frame's rows from `QUERY:` to the tab bar, escape codes and all. */
async function queryBlockDrawn(text: string, colour: boolean) {
  const journal = await opened(recordedAsking(text), colour)
  const block = queryBlockOf(journal.plain())
  return journal.frame().split('\n').slice(block.heading, block.tabBar)
}

describe('the opened Readout shows the Query in its box as a terminal may be given it', () => {
  it.each(shownQueries)(
    '$shown: the same block as the Query shown, with colour and without',
    async (each) => {
      for (const colour of [true, false]) {
        expect(await queryBlockDrawn(each.kept, colour)).toEqual(
          await queryBlockDrawn(each.expected, colour),
        )
      }
      if ('box' in each) {
        const journal = await opened(recordedAsking(each.kept))
        expect(queryBlockOf(journal.plain()).box).toEqual(each.box)
      }
    },
  )

  it('holds no escape character from the Query', async () => {
    const journal = await opened(
      recordedAsking('Will the granary\u001B]0;owned\u0007 hold?'),
    )
    expect(journal.frame()).not.toContain('\u0007')
    expect(journal.frame()).not.toContain('\u001B]')
    expect(queryBlockOf(journal.plain()).box).toEqual([
      `▌ Will the granary${replacement}]0;owned${replacement} hold?`,
    ])
  })
})

/** Writes each key on its own, a macrotask after each. */
async function press(
  journal: Journal,
  ...keys: readonly string[]
): Promise<void> {
  for (const key of keys) {
    journal.stdin.write(key)
    await yieldMacrotask()
  }
}

const recordQuery = 'Will the invented weir at Fallowmere hold?'

/**
 * `r` on the list, then the Record form filled field by field in Tab
 * order (the offset left as the Clock gave it, +08:00), Line 1 at 9 and
 * the rest at 7, then Enter.
 */
async function recordFrom(
  journal: Journal,
  typed: { readonly date: string; readonly time: string },
): Promise<void> {
  const before = journal.onScreenReady.mock.calls.length
  journal.stdin.write('r')
  await waitFor(() => {
    expect(journal.plain()).toContain(recordTitle)
    expect(journal.onScreenReady.mock.calls.length).toBeGreaterThan(before)
  })
  await yieldMacrotask()
  await press(journal, ...recordQuery, TAB, ...typed.date, TAB, ...typed.time)
  await press(journal, TAB, TAB, '9')
  for (let position = 2; position <= 6; position += 1)
    await press(journal, ARROW_UP, '7')
  journal.stdin.write(ENTER)
}

const recordedKeptLine = `Consultation kept in ${recordedFile}.`

/** Waits for the Recorded Readout, kept, its keys bound. */
async function recordedKept(journal: Journal): Promise<void> {
  await waitFor(() => {
    expect(journal.plain()).toContain(recordedKeptLine)
    expect(journal.plain()).toContain(journalKeyHints.readout)
  })
  await yieldMacrotask()
}

const recordedCases = [
  {
    shown: 'a date and time',
    typed: { date: '2026-11-02', time: '21:14' },
    divinedAt: '2026-11-02 21:14',
  },
  {
    shown: 'a date only',
    typed: { date: '2026-10-28', time: '' },
    divinedAt: '2026-10-28',
  },
] as const

const recordedTitle = 'Consultation · Recorded'

describe.each(recordedCases)(
  'the Recorded Readout from the Journal browser, $shown',
  ({ typed, divinedAt: shownAt }) => {
    it('once kept: the title with · and its Divined At, shown nowhere else; QUERY: on the row after it, then the box with the Query', async () => {
      const journal = await mountJournal(emptyListing, journalSteps())
      await recordFrom(journal, typed)
      await recordedKept(journal)
      const plain = journal.plain()
      expect(titleRow(plain, recordedTitle)).toBe(
        `${recordedTitle} · ${shownAt}`,
      )
      expect(occurrences(plain, shownAt)).toBe(1)
      const block = queryBlockOf(plain)
      expect(block.heading).toBe(rowOf(plain, recordedTitle) + 1)
      expect(block.box).toEqual([`▌ ${recordQuery}`])
      expect(occurrences(plain, recordQuery)).toBe(1)
    })

    it('the block and the tab bar stay on their rows from the keep running to the kept Readout, and on another tab', async () => {
      const held = deferred<Awaited<ReturnType<JournalSteps['record']>>>()
      const record = vi.fn<JournalSteps['record']>(() => held.promise)
      const journal = await mountJournal(emptyListing, journalSteps({ record }))
      await recordFrom(journal, typed)
      // The keeping line shows while the Readout is built too, before the
      // keep starts; the keep's frame is the one after `record` is called.
      await waitFor(() => {
        expect(record).toHaveBeenCalledTimes(1)
        expect(journal.plain()).toContain(keepingLine)
      })
      expect(titleRow(journal.plain(), recordedTitle)).toBe(recordedTitle)
      const keeping = queryBlockOf(journal.plain())
      expect(keeping.box).toEqual([`▌ ${recordQuery}`])
      const [entry] = record.mock.calls[0] ?? []
      if (entry === undefined) throw new Error('nothing was recorded')
      held.settle({
        outcome: 'kept',
        consultation: recordedFrom(entry),
        file: recordedFile,
      })
      await recordedKept(journal)
      const keptFrame = journal.plain()
      expect(queryBlockOf(keptFrame)).toEqual(keeping)
      journal.stdin.write(TAB)
      await waitFor(() => expect(journal.plain()).not.toBe(keptFrame))
      expect(queryBlockOf(journal.plain())).toEqual(keeping)
    })

    it('when the keep fails: the block and the tab bar unmoved; kept on r, the title gains its Divined At', async () => {
      let attempts = 0
      const record = vi.fn<JournalSteps['record']>((entry) => {
        attempts += 1
        return Promise.resolve(
          attempts === 1
            ? { outcome: 'not kept' as const }
            : {
                outcome: 'kept' as const,
                consultation: recordedFrom(entry),
                file: recordedFile,
              },
        )
      })
      const journal = await mountJournal(emptyListing, journalSteps({ record }))
      await recordFrom(journal, typed)
      await waitFor(() => expect(journal.plain()).toContain(keepFailedLine))
      expect(titleRow(journal.plain(), recordedTitle)).toBe(recordedTitle)
      const failed = queryBlockOf(journal.plain())
      expect(failed.box).toEqual([`▌ ${recordQuery}`])
      // Ink binds the newly drawn stage's keys in a passive effect.
      await yieldMacrotask()
      journal.stdin.write('r')
      await recordedKept(journal)
      expect(queryBlockOf(journal.plain())).toEqual(failed)
      expect(titleRow(journal.plain(), recordedTitle)).toBe(
        `${recordedTitle} · ${shownAt}`,
      )
    })
  },
)
