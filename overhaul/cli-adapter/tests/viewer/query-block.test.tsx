import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import type {
  AutomaticDivisionSteps,
  AutomaticEnding,
} from '#src/viewer/automatic-flow.js'
import {
  AutomaticViewer,
  type AutomaticViewerProps,
} from '#src/viewer/automatic-viewer.js'
import { defaultPace } from '#src/viewer/playback-pace.js'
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
import { ENTER, SPACE, TAB } from '../support/keystrokes.js'
import { xZhiXCounts } from '../support/physical-casting.js'
import {
  commitRound,
  fakePhysicalSteps,
  formsReady,
  mountPhysicalViewer,
  unmountAllPhysical,
} from '../support/physical-viewer-mount.js'
import { inkSectionsFixture } from '../support/readout-cases.js'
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

/** Where the Query block and the tab bar are in a frame. */
interface QueryBlock {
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
function queryBlockOf(plain: string): QueryBlock {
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
function titleRow(plain: string, title: string): string {
  const row = plain.split('\n').find((each) => each.includes(title))
  expect(row, `no title row in\n${plain}`).toBeDefined()
  return (row ?? '').trim()
}

/** How many times `text` is in `plain`. */
const occurrences = (plain: string, text: string): number =>
  plain.split(text).length - 1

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
    for (const prompt of Object.values(countPrompts))
      expect(plain).toContain(prompt)
    expect(plain).toContain(physicalKeyHints.transcribing)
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
