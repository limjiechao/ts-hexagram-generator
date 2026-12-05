import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { emptyCasting } from '@hexagram/oracle/division'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CommandSignals } from '#src/commands/entry-point.js'
import {
  consultationKeptLine,
  invalidPickLine,
} from '#src/commands/plain-casting-wording.js'
import { paletteFor } from '#src/readout/palette.js'
import { defaultVirtualPace } from '#src/viewer/playback-pace.js'
import {
  abandonCasting,
  blankQueryLine,
  discardConsultation,
  keepFailedLine,
  keepingLine,
  keyHints,
  progressLine,
  queryHint,
  queryPlaceholder,
  sliderHeaps,
} from '#src/viewer/viewer-wording.js'

import { pickFromFrame, waitFor, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_UP,
  CTRL_C,
  ENTER,
  ESCAPE,
  SPACE,
} from '../support/keystrokes.js'
import {
  awaitingAfter,
  completeOf,
  virtualConsultation,
  xZhiXAfter,
  xZhiXPicks,
} from '../support/virtual-casting.js'
import {
  beginCasting,
  confirmationShown,
  deferred,
  enterPick,
  fakeVirtualSteps,
  mountVirtualViewer,
  roundsReady,
  typeKeys,
  unmountAll,
  type MountedVirtualViewer,
} from '../support/virtual-viewer-mount.js'
import { xZhiX } from '../support/x-zhi-x-cast.js'

// `hexagram-interactive`'s Viewer (CLI manual, sections 6.1, 6.4 and 8):
// the Query box as `hexagram-random`'s, then the eighteen Divisions the
// user makes on the locked Casting tab, with the sweeping slider or typed
// input, each Pick filling its Round in the ledger and the progress line;
// one build of the Cast Consultation at the eighteenth Pick, the Clock read
// then; the Readout, the keep, the retry and the confirmations as
// `hexagram-random`'s. Run over fake steps: no port, no Journal, no bin.
// The slider's sweep and each Pick's while are driven by fake timers, but
// for one row that makes every Division with the slider in real time, its
// Picks shown for no time at all.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const asQuery = (text: string): Query => {
  if (!isQuery(text)) throw new Error('a blank Query')
  return text
}

const query = asQuery('Will the ford hold?')

afterEach(() => {
  vi.useRealTimers()
  unmountAll()
})

/** Only the timers: `waitFor` reads the real clock for its deadline. */
function fakeTimers(): void {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
}

/** A row's cells, without their padding. */
const cellsOf = (row: string): readonly string[] =>
  row.split('│').map((cell) => cell.trim())

/**
 * The 左 Heap cell, the Pick, of the lowest ledger row in view whose
 * Round cell is `round`: Line 1's while the tab follows Line 1.
 */
function lowestPick(plain: string, round = '1'): string | undefined {
  const rows = plain
    .split('\n')
    .map(cellsOf)
    .filter((cells) => cells.length >= 4 && cells[1] === round)
  return rows.at(-1)?.[3]
}

/** The topmost ledger row in view whose Round cell is 3: Line 6's at the end. */
function topThirdRoundPick(plain: string): string | undefined {
  return plain
    .split('\n')
    .map(cellsOf)
    .find((cells) => cells.length >= 4 && cells[1] === '3')?.[3]
}

const sweepingTitle = (line: number, round: number): string =>
  `Line ${String(line)}/6 · Round ${String(round)}/3 — press Space to divide the stalks`

const shownHeaps = (stalks: number, pick: number): string =>
  sliderHeaps(stalks, {
    settled: true,
    leftHeap: pick,
    rightHeap: stalks - 1 - pick,
  })

describe('the Viewer as it opens', () => {
  it('is titled for Virtual Division', async () => {
    const screen = await mountVirtualViewer()
    expect(screen.plain()).toContain('Consultation · Virtual Division')
  })

  it('shows the empty Query box, the Query hint and its key hints, as hexagram-random’s', async () => {
    const screen = await mountVirtualViewer()
    const plain = screen.plain()
    expect(plain).toContain('▌')
    expect(plain).toContain(queryPlaceholder)
    expect(plain).toContain(queryHint)
    expect(plain).toContain(keyHints.query)
  })

  it('shows no welcome text, which plain mode alone prints', async () => {
    const screen = await mountVirtualViewer({}, 100, 50)
    expect(screen.plain()).not.toContain('Welcome to')
    expect(screen.plain()).not.toContain('Let your instinct guide')
  })

  it('shows the Casting tab with every Round to come and the Division Method Virtual', async () => {
    const screen = await mountVirtualViewer({}, 100, 50)
    expect(screen.plain()).toContain('Division Method: Virtual')
    expect(screen.plain()).toMatch(/│\s*·\s*│/u)
  })

  it('begins nothing before Enter', async () => {
    const screen = await mountVirtualViewer()
    screen.stdin.write('Will')
    await waitFor(() => expect(screen.plain()).toContain('Will'))
    expect(screen.steps.begin).not.toHaveBeenCalled()
  })

  it('refuses a blank Query with plain casting’s line, beginning nothing', async () => {
    const screen = await mountVirtualViewer()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain(blankQueryLine))
    expect(screen.steps.begin).not.toHaveBeenCalled()
  })
})

describe('the Divisions with typed input', () => {
  it('begins once on Enter, the Casting tab locked with every Round to come and the progress at 0', async () => {
    const screen = await mountVirtualViewer({ typedInput: true }, 100, 50)
    await beginCasting(screen)
    expect(screen.steps.begin).toHaveBeenCalledTimes(1)
    const plain = screen.plain()
    expect(plain).toContain('Division Method: Virtual')
    expect(lowestPick(plain)).toBe('·')
    expect(plain).toContain(progressLine(0))
    expect(plain).toContain('Line 1/6 · Round 1/3')
  })

  it('shows its key hints while the user divides', async () => {
    const screen = await mountVirtualViewer({ typedInput: true })
    await beginCasting(screen)
    expect(screen.plain()).toContain('Enter: divide   Esc: quit   Ctrl+C: quit')
  })

  it('fills the Round’s row with the Pick taken and counts it in the progress line', async () => {
    const screen = await mountVirtualViewer({ typedInput: true })
    await beginCasting(screen)
    await enterPick(screen, '12')
    await waitFor(() => {
      expect(lowestPick(screen.plain())).toBe('12')
      expect(screen.plain()).toContain(progressLine(1))
    })
  })

  it('makes all eighteen Divisions, builds once after the last, keeps, and quits naming the file', async () => {
    const screen = await mountVirtualViewer({ typedInput: true })
    await beginCasting(screen)
    for (const [index, pick] of xZhiXPicks.entries()) {
      if (index > 0) await roundsReady(screen, index + 1)
      expect(screen.steps.build).not.toHaveBeenCalled()
      await enterPick(screen, String(pick))
    }
    await waitFor(() =>
      expect(screen.plain()).toContain(
        consultationKeptLine('journal/a.md', paletteFor(false)),
      ),
    )
    expect(screen.steps.divide).toHaveBeenCalledTimes(18)
    expect(screen.steps.build).toHaveBeenCalledExactlyOnceWith(
      query,
      xZhiX.casting,
    )
    expect(screen.steps.readout).toHaveBeenCalledTimes(1)
    expect(screen.steps.keep).toHaveBeenCalledExactlyOnceWith(
      virtualConsultation(query),
    )
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'quit once kept',
        file: 'journal/a.md',
        by: 'escape',
      }),
    )
  }, 20_000)
})

describe('the Divisions with the slider', () => {
  it('shows its key hints and the Round’s sweeping slider', async () => {
    const screen = await mountVirtualViewer({ typedInput: false })
    await beginCasting(screen)
    expect(screen.plain()).toContain(
      'Space: divide   </>: pan   Esc: quit   Ctrl+C: quit',
    )
    expect(screen.plain()).toContain(sweepingTitle(1, 1))
  })

  it('steps by the sweep over the Round’s valid Picks less one', async () => {
    const screen = await mountVirtualViewer({
      typedInput: false,
      // 47 valid Picks, 46 steps: 4600 ÷ 46 = 100 ms a step.
      pace: { sliderSweepMs: 4600, pickShownMs: 1000 },
    })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await roundsReady(screen, 1)
    expect(pickFromFrame(screen.plain())).toBe(1)
    vi.advanceTimersByTime(99)
    await yieldMacrotask()
    expect(pickFromFrame(screen.plain())).toBe(1)
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(pickFromFrame(screen.plain())).toBe(2))
  })

  it('fills the Round in the ledger once its Pick has been shown, then asks for the next Round', async () => {
    const screen = await mountVirtualViewer({ typedInput: false })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await roundsReady(screen, 1)
    screen.stdin.write(SPACE)
    await waitFor(() => {
      expect(screen.plain()).toContain(shownHeaps(49, 1))
      expect(lowestPick(screen.plain())).toBe('·')
      expect(screen.plain()).toContain(progressLine(0))
    })
    expect(screen.steps.divide).toHaveBeenCalledExactlyOnceWith(emptyCasting, 1)
    vi.advanceTimersByTime(defaultVirtualPace.pickShownMs - 1)
    await yieldMacrotask()
    expect(screen.plain()).toContain(sweepingTitle(1, 1))
    vi.advanceTimersByTime(1)
    await waitFor(() => {
      expect(screen.plain()).toContain(sweepingTitle(1, 2))
      expect(lowestPick(screen.plain())).toBe('1')
      expect(screen.plain()).toContain(progressLine(1))
    })
    await roundsReady(screen, 2)
  })

  it('takes nothing more while a Pick is shown: a second Space is ignored', async () => {
    const screen = await mountVirtualViewer({ typedInput: false })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await roundsReady(screen, 1)
    screen.stdin.write(SPACE)
    await waitFor(() => expect(screen.plain()).toContain(shownHeaps(49, 1)))
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(SPACE)
    await yieldMacrotask()
    vi.advanceTimersByTime(defaultVirtualPace.pickShownMs - 1)
    screen.stdin.write(SPACE)
    await yieldMacrotask()
    expect(screen.steps.divide).toHaveBeenCalledTimes(1)
    expect(screen.plain()).toContain(progressLine(0))
  })
})

/** Begins with the slider under fake timers, then takes the first Pick. */
async function pickShownAtFirstRound(): Promise<MountedVirtualViewer> {
  const screen = await mountVirtualViewer({ typedInput: false })
  screen.stdin.write(query)
  await waitFor(() => expect(screen.plain()).toContain(query))
  fakeTimers()
  screen.stdin.write(ENTER)
  await roundsReady(screen, 1)
  screen.stdin.write(SPACE)
  await waitFor(() => expect(screen.plain()).toContain(shownHeaps(49, 1)))
  return screen
}

/**
 * Ink holds a lone Escape for its pending-input flush, a 20 ms timer, to
 * tell it from the start of an escape sequence; under fake timers that
 * timer fires only when advanced. 20 ms is far short of a Pick's while.
 */
const inkEscapeFlushMs = 20

async function escapeUnderFakeTimers(
  screen: MountedVirtualViewer,
): Promise<void> {
  screen.stdin.write(ESCAPE)
  await yieldMacrotask()
  vi.advanceTimersByTime(inkEscapeFlushMs)
}

describe('quitting while a Pick is shown (CLI manual, section 6.1)', () => {
  it('asks to abandon the Casting, the shown Pick not yet counted', async () => {
    const screen = await pickShownAtFirstRound()
    await escapeUnderFakeTimers(screen)
    await confirmationShown(screen, abandonCasting.title)
    expect(screen.plain()).toContain(progressLine(0))
    expect(lowestPick(screen.plain())).toBe('·')
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('abandons on Y, building and keeping nothing', async () => {
    const screen = await pickShownAtFirstRound()
    await escapeUnderFakeTimers(screen)
    await confirmationShown(screen, abandonCasting.title)
    screen.stdin.write('y')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'abandoned',
        by: 'escape',
      }),
    )
    expect(screen.steps.build).not.toHaveBeenCalled()
    expect(screen.steps.keep).not.toHaveBeenCalled()
  })

  it('on N shows the Pick again for its whole while before the next Round', async () => {
    const screen = await pickShownAtFirstRound()
    vi.advanceTimersByTime(600)
    await yieldMacrotask()
    await escapeUnderFakeTimers(screen)
    await confirmationShown(screen, abandonCasting.title)
    vi.advanceTimersByTime(5 * defaultVirtualPace.pickShownMs)
    await yieldMacrotask()
    screen.stdin.write('n')
    await waitFor(() => {
      expect(screen.plain()).not.toContain(abandonCasting.title)
      expect(screen.plain()).toContain(shownHeaps(49, 1))
    })
    await yieldMacrotask()
    vi.advanceTimersByTime(defaultVirtualPace.pickShownMs - 1)
    await yieldMacrotask()
    expect(screen.plain()).toContain(shownHeaps(49, 1))
    expect(screen.plain()).toContain(sweepingTitle(1, 1))
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(screen.plain()).toContain(sweepingTitle(1, 2)))
    expect(screen.steps.divide).toHaveBeenCalledTimes(1)
  })

  it('asks the same on a SIGINT from outside the terminal', async () => {
    const screen = await pickShownAtFirstRound()
    screen.interrupt()
    await confirmationShown(screen, abandonCasting.title)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })
})

describe('quitting while the slider sweeps', () => {
  it('asks to abandon the Casting; N goes on sweeping from where it stood', async () => {
    const screen = await mountVirtualViewer({
      typedInput: false,
      pace: { sliderSweepMs: 4600, pickShownMs: 1000 },
    })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await roundsReady(screen, 1)
    vi.advanceTimersByTime(300)
    await waitFor(() => expect(pickFromFrame(screen.plain())).toBe(4))
    screen.stdin.write(CTRL_C)
    await confirmationShown(screen, abandonCasting.title)
    vi.advanceTimersByTime(2000)
    await yieldMacrotask()
    screen.stdin.write('n')
    await waitFor(() => expect(pickFromFrame(screen.plain())).toBe(4))
    await yieldMacrotask()
    vi.advanceTimersByTime(100)
    await waitFor(() => expect(pickFromFrame(screen.plain())).toBe(5))
    expect(screen.steps.divide).not.toHaveBeenCalled()
  })
})

describe('a Pick that arrives as a confirmation opens', () => {
  it('with the slider: Space just after a SIGINT takes nothing; after N, Space divides once', async () => {
    const screen = await mountVirtualViewer({ typedInput: false })
    await beginCasting(screen)
    // No re-render between the two: the Space meets a confirmation opening.
    screen.interrupt()
    screen.stdin.write(SPACE)
    await confirmationShown(screen, abandonCasting.title)
    await yieldMacrotask()
    expect(screen.steps.divide).not.toHaveBeenCalled()
    screen.stdin.write('n')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(abandonCasting.title),
    )
    expect(screen.plain()).not.toMatch(/Left Heap: +\d/u)
    expect(screen.plain()).toContain(progressLine(0))
    await yieldMacrotask()
    screen.stdin.write(SPACE)
    await waitFor(() => expect(screen.steps.divide).toHaveBeenCalledTimes(1))
  })

  it('with typed input: Enter just after a SIGINT takes nothing; after N, Enter divides', async () => {
    const screen = await mountVirtualViewer({ typedInput: true })
    await beginCasting(screen)
    await typeKeys(screen.stdin, ['5'])
    screen.interrupt()
    screen.stdin.write(ENTER)
    await confirmationShown(screen, abandonCasting.title)
    await yieldMacrotask()
    expect(screen.steps.divide).not.toHaveBeenCalled()
    screen.stdin.write('n')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(abandonCasting.title),
    )
    expect(screen.plain()).toContain(progressLine(0))
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.steps.divide).toHaveBeenCalledExactlyOnceWith(
        emptyCasting,
        5,
      ),
    )
  })

  it('at the eighteenth Pick: Enter just after a SIGINT builds nothing; after N, Enter builds once, then the Readout', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    const screen = await mountVirtualViewer({ typedInput: true, steps })
    await beginCasting(screen)
    await typeKeys(screen.stdin, [...String(xZhiXPicks[17])])
    screen.interrupt()
    screen.stdin.write(ENTER)
    await confirmationShown(screen, abandonCasting.title)
    await yieldMacrotask(200)
    expect(steps.build).toHaveBeenCalledTimes(0)
    expect(steps.readout).not.toHaveBeenCalled()
    screen.stdin.write('n')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(abandonCasting.title),
    )
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(steps.readout).toHaveBeenCalledTimes(1))
    expect(steps.build).toHaveBeenCalledExactlyOnceWith(query, xZhiX.casting)
  })
})

describe('the eighteenth Pick', () => {
  const seventeen = xZhiXPicks.slice(0, 17)

  it('with the slider, builds once at the Pick, before it is shown, then the Readout once it has been', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    // Tall enough for the whole ledger, Line 6's third Round at its top.
    const screen = await mountVirtualViewer(
      { typedInput: false, steps },
      100,
      60,
    )
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await roundsReady(screen, 1)
    expect(screen.plain()).toContain(sweepingTitle(6, 3))
    expect(screen.plain()).toContain(progressLine(17))
    screen.stdin.write(SPACE)
    await waitFor(() => expect(steps.build).toHaveBeenCalledTimes(1))
    expect(steps.build).toHaveBeenCalledWith(
      query,
      completeOf([...seventeen, 1]),
    )
    await waitFor(() => {
      expect(screen.plain()).toContain(shownHeaps(40, 1))
      expect(screen.plain()).toContain(progressLine(17))
      expect(topThirdRoundPick(screen.plain())).toBe('·')
    })
    expect(steps.readout).not.toHaveBeenCalled()
    vi.advanceTimersByTime(defaultVirtualPace.pickShownMs)
    await waitFor(() => expect(steps.keep).toHaveBeenCalledTimes(1))
    expect(steps.readout).toHaveBeenCalledTimes(1)
    expect(steps.build).toHaveBeenCalledTimes(1)
  })

  it('with typed input, builds once and goes on to the Readout at once', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    const screen = await mountVirtualViewer({ typedInput: true, steps })
    await beginCasting(screen)
    await enterPick(screen, String(xZhiXPicks[17]))
    await waitFor(() => expect(steps.keep).toHaveBeenCalledTimes(1))
    expect(steps.build).toHaveBeenCalledExactlyOnceWith(query, xZhiX.casting)
    expect(steps.readout).toHaveBeenCalledTimes(1)
  })
})

describe('every Division with the slider, each Pick shown for no time', () => {
  it('divides eighteen times at the cells Space stops on, builds once, and keeps', async () => {
    const screen = await mountVirtualViewer({
      typedInput: false,
      pace: { ...defaultVirtualPace, pickShownMs: 0 },
    })
    await beginCasting(screen)
    for (let round = 1; round <= 18; round += 1) {
      await roundsReady(screen, round)
      screen.stdin.write(SPACE)
      await waitFor(() =>
        expect(screen.steps.divide).toHaveBeenCalledTimes(round),
      )
    }
    await waitFor(() =>
      expect(screen.plain()).toContain(
        consultationKeptLine('journal/a.md', paletteFor(false)),
      ),
    )
    const picks = screen.steps.divide.mock.calls.map(([, pick]) => pick)
    expect(screen.steps.build).toHaveBeenCalledExactlyOnceWith(
      query,
      completeOf(picks),
    )
    expect(screen.steps.keep).toHaveBeenCalledTimes(1)
  }, 20_000)
})

describe('a build that fails', () => {
  it.each(['the Clock cannot be read', 'the Random Source failed'] as const)(
    'ends with its failure (%s), nothing read out or kept, no Pick asked for again',
    async (failure) => {
      const steps = fakeVirtualSteps(xZhiXAfter(17))
      steps.build.mockImplementation(() => ({ outcome: 'failed', failure }))
      const screen = await mountVirtualViewer({ typedInput: true, steps })
      await beginCasting(screen)
      await enterPick(screen, String(xZhiXPicks[17]))
      await waitFor(() =>
        expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
          ending: 'cast failed',
          failure,
        }),
      )
      await yieldMacrotask()
      expect(steps.build).toHaveBeenCalledTimes(1)
      expect(steps.readout).not.toHaveBeenCalled()
      expect(steps.keep).not.toHaveBeenCalled()
    },
  )

  it('with the slider at its default while, ends at the eighteenth Space before any timer advances', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    steps.build.mockImplementation(() => ({
      outcome: 'failed',
      failure: 'the Clock cannot be read',
    }))
    const screen = await mountVirtualViewer({
      typedInput: false,
      pace: defaultVirtualPace,
      steps,
    })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await roundsReady(screen, 1)
    // No timer is advanced: the Pick's whole while is still to come.
    screen.stdin.write(SPACE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'cast failed',
        failure: 'the Clock cannot be read',
      }),
    )
    expect(steps.readout).not.toHaveBeenCalled()
    expect(steps.keep).not.toHaveBeenCalled()
  })

  it('with the slider, ends with its failure too, keeping nothing', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    steps.build.mockImplementation(() => ({
      outcome: 'failed',
      failure: 'the Clock cannot be read',
    }))
    const screen = await mountVirtualViewer({
      typedInput: false,
      pace: { ...defaultVirtualPace, pickShownMs: 0 },
      steps,
    })
    await beginCasting(screen)
    screen.stdin.write(SPACE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'cast failed',
        failure: 'the Clock cannot be read',
      }),
    )
    expect(steps.keep).not.toHaveBeenCalled()
  })
})

describe('an error that is no port’s failure, while the user divides', () => {
  const thrown = new Error('bug')

  it('ends with it when the Casting is begun', async () => {
    const steps = fakeVirtualSteps()
    steps.begin.mockImplementation(() => {
      throw thrown
    })
    const screen = await mountVirtualViewer({ typedInput: true, steps })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'threw',
        error: thrown,
      }),
    )
  })

  it('ends with it when a Pick is divided, keeping nothing', async () => {
    const steps = fakeVirtualSteps()
    steps.divide.mockImplementation(() => {
      throw thrown
    })
    const screen = await mountVirtualViewer({ typedInput: true, steps })
    await beginCasting(screen)
    await enterPick(screen, '5')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'threw',
        error: thrown,
      }),
    )
    expect(steps.keep).not.toHaveBeenCalled()
  })

  it('ends with it when the Cast Consultation is built, keeping nothing', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    steps.build.mockImplementation(() => {
      throw thrown
    })
    const screen = await mountVirtualViewer({ typedInput: true, steps })
    await beginCasting(screen)
    await enterPick(screen, String(xZhiXPicks[17]))
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'threw',
        error: thrown,
      }),
    )
    expect(steps.keep).not.toHaveBeenCalled()
  })
})

/** Begins one Pick from the end, with typed input, and makes it. */
async function lastPickEntered(
  steps: ReturnType<typeof fakeVirtualSteps>,
): Promise<MountedVirtualViewer> {
  const screen = await mountVirtualViewer({ typedInput: true, steps })
  await beginCasting(screen)
  await enterPick(screen, String(xZhiXPicks[17]))
  return screen
}

describe('the Readout and the keep, as hexagram-random’s', () => {
  it('shows only the keeping line while the keep runs', async () => {
    const keep = deferred<{ readonly outcome: 'kept'; readonly file: string }>()
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    steps.keep.mockImplementation(() => keep.promise)
    const screen = await lastPickEntered(steps)
    await waitFor(() => expect(screen.plain()).toContain(keepingLine))
    expect(screen.plain()).not.toContain('Enter: divide')
    expect(screen.plain()).not.toContain('quit')
    keep.settle({ outcome: 'kept', file: 'journal/a.md' })
  })

  it('shows a failed keep with the Readout; r retries, then kept', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    steps.keep.mockResolvedValueOnce({ outcome: 'failed' })
    const screen = await lastPickEntered(steps)
    await waitFor(() => expect(screen.plain()).toContain(keepFailedLine))
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write('r')
    await waitFor(() =>
      expect(screen.plain()).toContain(
        consultationKeptLine('journal/a.md', paletteFor(false)),
      ),
    )
    expect(steps.keep).toHaveBeenCalledTimes(2)
    expect(steps.build).toHaveBeenCalledTimes(1)
  })

  it('asks to discard a Consultation whose keep failed; Y quits keeping nothing', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    steps.keep.mockResolvedValue({ outcome: 'failed' })
    const screen = await lastPickEntered(steps)
    await waitFor(() => expect(screen.plain()).toContain(keepFailedLine))
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen, discardConsultation.title)
    screen.stdin.write('y')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'discarded',
        by: 'escape',
      }),
    )
  })

  it('still keeps when the Catalogue fails, ending with the keep’s outcome', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    steps.readout.mockResolvedValue({ outcome: 'failed' })
    await lastPickEntered(steps)
    await waitFor(() => expect(steps.keep).toHaveBeenCalledTimes(1))
    expect(steps.keep).toHaveBeenCalledWith(virtualConsultation(query))
  })

  it('unlocks the tabs on the Readout once kept', async () => {
    const steps = fakeVirtualSteps(xZhiXAfter(17))
    const screen = await lastPickEntered(steps)
    await waitFor(() => expect(screen.plain()).toContain(keyHints.readout))
    expect(screen.plain()).not.toContain('Division Method: Virtual')
    expect(steps.readout).toHaveBeenCalledWith(virtualConsultation(query))
  })
})

describe('quitting while the user divides with typed input', () => {
  it('asks to abandon; Y abandons, keeping nothing', async () => {
    const screen = await mountVirtualViewer({ typedInput: true })
    await beginCasting(screen)
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen, abandonCasting.title)
    screen.stdin.write('y')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'abandoned',
        by: 'escape',
      }),
    )
    expect(screen.steps.keep).not.toHaveBeenCalled()
  })

  it('checks a Pick read in the same chunk as the Enter before it against the Round that Enter opened', async () => {
    // Ink reads the chunk's keys one by one before the Viewer draws again,
    // so the second Enter meets Round 2 while the box drawn is Round 1's;
    // 46 is valid at Round 1 and past Round 2's largest valid Pick.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const roundTwo = awaitingAfter([12]).round.validPicks
      expect(roundTwo.max).toBeLessThan(46)
      const screen = await mountVirtualViewer({ typedInput: true }, 100, 50)
      await beginCasting(screen)
      await typeKeys(screen.stdin, ['1', '2'])
      screen.stdin.write(`${ENTER}${ARROW_UP}46${ARROW_UP}${ENTER}`)
      await waitFor(() => {
        expect(screen.plain()).toContain(invalidPickLine(roundTwo))
        expect(screen.plain()).toContain('Line 1/6 · Round 2/3')
      })
      expect(screen.steps.divide).toHaveBeenCalledOnce()
      expect(screen.onEnd).not.toHaveBeenCalled()

      await yieldMacrotask()
      screen.stdin.write(ESCAPE)
      await confirmationShown(screen, abandonCasting.title)
      screen.stdin.write('y')
      await waitFor(() =>
        expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
          ending: 'abandoned',
          by: 'escape',
        }),
      )
    } finally {
      quiet.mockRestore()
    }
  })

  it('stops listening for a SIGINT once it has ended and closed', async () => {
    const screen = await mountVirtualViewer({ typedInput: true })
    await beginCasting(screen)
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen, abandonCasting.title)
    screen.stdin.write('y')
    await waitFor(() => expect(screen.onEnd).toHaveBeenCalled())
    screen.unmount()
    await waitFor(() => expect(screen.listeners.size).toBe(0))
  })
})

describe('once the Viewer has failed as it was drawn', () => {
  // An effect that throws, which the Viewer's boundary catches.
  const failing: CommandSignals = {
    on: () => {
      throw new Error('render boom')
    },
    off: () => {},
  }

  it('while the user divides: ends once with screen failed, carrying no error, and nothing is built or kept', async () => {
    // React reports the error the boundary catches on the console.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const screen = await mountVirtualViewer({ typedInput: true })
      await beginCasting(screen)
      screen.rerenderWith({ signals: failing })
      await waitFor(() => expect(screen.onEnd).toHaveBeenCalledTimes(1))
      expect(screen.onEnd.mock.calls[0]?.[0]).toEqual({
        ending: 'screen failed',
      })
      await yieldMacrotask(200)
      expect(screen.steps.build).not.toHaveBeenCalled()
      expect(screen.steps.keep).not.toHaveBeenCalled()
      expect(screen.onEnd).toHaveBeenCalledTimes(1)
    } finally {
      quiet.mockRestore()
    }
  })

  it('while the keep runs: the keep completes first, and the screen failed ending carries it, with no error', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const keep = deferred<{
        readonly outcome: 'kept'
        readonly file: string
      }>()
      const steps = fakeVirtualSteps(xZhiXAfter(17))
      steps.keep.mockImplementation(() => keep.promise)
      const screen = await lastPickEntered(steps)
      await waitFor(() => expect(steps.keep).toHaveBeenCalledTimes(1))
      screen.rerenderWith({ signals: failing })
      await yieldMacrotask()
      expect(screen.onEnd).not.toHaveBeenCalled()
      keep.settle({ outcome: 'kept', file: 'journal/a.md' })
      await waitFor(() => expect(screen.onEnd).toHaveBeenCalledTimes(1))
      expect(screen.onEnd.mock.calls[0]?.[0]).toEqual({
        ending: 'screen failed',
        keep: { outcome: 'kept', file: 'journal/a.md' },
      })
    } finally {
      quiet.mockRestore()
    }
  })
})
