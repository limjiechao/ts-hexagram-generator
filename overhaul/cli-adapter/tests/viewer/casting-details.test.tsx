import { lineValueOf } from '@hexagram/oracle/line-value'
import { render } from 'ink-testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { invalidPickLine } from '#src/commands/plain-casting-wording.js'
import type {
  AutomaticDivisionSteps,
  AutomaticEnding,
} from '#src/viewer/automatic-flow.js'
import {
  AutomaticViewer,
  type AutomaticViewerProps,
} from '#src/viewer/automatic-viewer.js'
import { SettlingSlider, SweepingSlider } from '#src/viewer/playback-boxes.js'
import {
  defaultPace,
  type PhysicalPace,
  type PlaybackPace,
  type VirtualPace,
} from '#src/viewer/playback-pace.js'
import {
  progressLine,
  roundResolvedLines,
  transcriptionTitle,
  type EscapeTo,
} from '#src/viewer/viewer-wording.js'

import {
  colourParameters,
  plainFrame,
  renderAt,
  sgrParameters,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_C, ENTER, ESCAPE, SPACE } from '../support/keystrokes.js'
import { xZhiXCounts } from '../support/physical-casting.js'
import {
  beginTranscribing,
  commitRound,
  fakePhysicalSteps,
  mountPhysicalViewer,
  unmountAllPhysical,
  type MountedPhysicalViewer,
} from '../support/physical-viewer-mount.js'
import { inkSectionsFixture } from '../support/readout-cases.js'
import { xZhiXAfter } from '../support/virtual-casting.js'
import {
  beginCasting,
  enterPick,
  fakeSignals,
  fakeVirtualSteps,
  mountVirtualViewer,
  unmountAll,
  type MountedVirtualViewer,
} from '../support/virtual-viewer-mount.js'
import { xZhiX } from '../support/x-zhi-x-cast.js'

// The casting screens' details (CLI manual, sections 6.1, 6.3, 6.4 and
// 6.5), as the legacy app had them:
//
// - While the Query is typed, the Casting tab shows its top, its heading
//   first and Line 6 under it, on all three screens; from the Query's
//   Enter it follows the Line being cast, Line 1 first.
// - A Round counts once its Pick has been shown. With the sweeping slider
//   that is when the Pick's while ends; in Physical Division when the
//   resolved Round's wait ends, or at the second Enter. The progress line,
//   the Round's ledger cell and the Casting tab's follow move together,
//   so the count and the Casting tab always agree. Automatic Division and
//   typed Virtual input count as they do today. The Clock is still read
//   at the eighteenth Pick, before it is shown.
// - The two confirmations' words, the heaps row and its glyphs, turning
//   opposite ways, and the typed Pick box:
//   four rows, two blank rows above it, one of them taken by a refusal.
//   The line saying where `Y` goes is bold and red, the slider's title
//   dim, and the typed Pick box's border grey.
//
// Run over fake steps: no port, no Journal, no bin. A wait the row means
// to outlast is a minute long; one it means to see end is 50 ms, waited
// for with `waitFor` (ADR-0012).

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')

/** A wait no row outlasts. */
const longMs = 60_000
/** A wait a row sees end. */
const shortMs = 50

const mounts: { unmount: () => void }[] = []

afterEach(() => {
  for (const each of mounts.splice(0)) each.unmount()
  unmountAll()
  unmountAllPhysical()
})

/** `hexagram-random`'s Viewer, mounted and drawn at its size. */
async function mountAutomaticViewer(
  options: {
    readonly typedInput: boolean
    readonly pace: PlaybackPace
    readonly escapeTo?: EscapeTo
  },
  columns: number,
  rows: number,
): Promise<{
  readonly stdin: { readonly write: (data: string) => void }
  readonly plain: () => string
  readonly frame: () => string
  readonly interrupt: () => void
  readonly onRoundReady: { readonly mock: { readonly calls: unknown[] } }
  readonly onConfirmationReady: {
    readonly mock: { readonly calls: unknown[] }
  }
}> {
  const steps = {
    cast: vi.fn<AutomaticDivisionSteps['cast']>((typed) => ({
      outcome: 'cast',
      consultation: { ...xZhiX, query: typed },
    })),
    readout: vi.fn<AutomaticDivisionSteps['readout']>(() =>
      Promise.resolve({ outcome: 'built', sections }),
    ),
    keep: vi.fn<AutomaticDivisionSteps['keep']>(() =>
      Promise.resolve({ outcome: 'kept', file: 'journal/a.md' }),
    ),
  } satisfies AutomaticDivisionSteps
  const onReady = vi.fn()
  const onRoundReady = vi.fn()
  const onConfirmationReady = vi.fn()
  const { signals, interrupt } = fakeSignals()
  const props: AutomaticViewerProps = {
    steps,
    typedInput: options.typedInput,
    colour: true,
    wrapWidth: 120,
    pace: options.pace,
    escapeTo: options.escapeTo,
    signals,
    onEnd: vi.fn<(ending: AutomaticEnding) => void>(),
    onReady,
    onRoundReady,
    onConfirmationReady,
  }
  const screen = await renderAt(<AutomaticViewer {...props} />, columns, rows)
  mounts.push(screen)
  await waitForReady(onReady)
  return {
    stdin: screen.stdin,
    plain: () => plainFrame(screen.lastFrame() ?? ''),
    frame: () => screen.lastFrame() ?? '',
    interrupt,
    onRoundReady,
    onConfirmationReady,
  }
}

/** A row's cells, without their padding. */
const cellsOf = (row: string): readonly string[] =>
  row.split('│').map((cell) => cell.trim())

/**
 * The ledger's rows in view, each a Round's: its Round cell a number.
 * Their 左 Heap cell, the fourth, is the Pick, `·` while to come.
 */
const ledgerRows = (plain: string): readonly (readonly string[])[] =>
  plain
    .split('\n')
    .map(cellsOf)
    .filter((cells) => cells.length >= 4 && /^[123]$/u.test(cells[1] ?? ''))

/** The Rounds the ledger in view shows filled. */
const filledRounds = (plain: string): number =>
  ledgerRows(plain).filter((cells) => /^\d+$/u.test(cells[3] ?? '')).length

/** The 左 Heap cell of Line 1's Round 1: the ledger's last Round 1 row. */
const lineOneFirstPick = (plain: string): string | undefined =>
  ledgerRows(plain).findLast((cells) => cells[1] === '1')?.[3]

/**
 * The 營 Tally cell, the last, of Line 2's Round 3 row: `⇒` and Line 2's
 * Line Value once that Round is in the ledger, `·` while it is to come.
 */
const lineTwoTally = (plain: string): string | undefined =>
  plain
    .split('\n')
    .map(cellsOf)
    .find((cells) => cells[0]?.endsWith('二2') === true && cells[1] === '3')
    ?.findLast((cell) => cell !== '')

/** Line 2's Tally cell once its third Round is in the ledger. */
const lineTwoValue = `⇒ ${String(lineValueOf(xZhiX.casting.rounds[1]))}`

/** The Casting tab's vertical scroll position, as the key line reads it. */
const scrollOf = (plain: string): string | undefined =>
  /▲ \d+–\d+ of \d+ ▼/u.exec(plain)?.[0]

/** The sweeping slider has stopped: its heaps show numbers, not glyphs. */
const pickShown = (plain: string): boolean => /Left Heap:\s*\d/u.test(plain)

const sliderPace = (pickShownMs: number): VirtualPace => ({
  sliderSweepMs: 1800,
  pickShownMs,
})

const revealPace = (revealMs: number): PhysicalPace => ({ revealMs })

/** Types a Query and waits for it in the box, entering nothing. */
async function typeQuery(screen: {
  readonly stdin: { readonly write: (data: string) => void }
  readonly plain: () => string
}): Promise<void> {
  screen.stdin.write('Will the ford hold?')
  await waitFor(() => expect(screen.plain()).toContain('Will the ford hold?'))
}

/** The Casting tab at its top: its heading first, Line 6 under it. */
function expectTop(plain: string): void {
  expect(scrollOf(plain)).toMatch(/^▲ 1–/u)
  expect(plain).toContain('CASTING')
  expect(plain).toContain('上6')
  expect(plain).not.toContain('初1')
}

/** The Casting tab following Line 1: Line 1 in view, the heading not. */
function expectFollowingLineOne(plain: string): void {
  expect(plain).toContain('初1')
  expect(plain).not.toContain('CASTING')
  expect(plain).not.toContain('上6')
}

describe('the Casting tab while the Query is typed (CLI manual, section 6.1)', () => {
  it('Automatic Division: shows its top as it opens and while a Query is typed', async () => {
    const screen = await mountAutomaticViewer(
      { typedInput: true, pace: defaultPace },
      120,
      24,
    )
    expectTop(screen.plain())
    await typeQuery(screen)
    expectTop(screen.plain())
  })

  it('Virtual Division: shows its top as it opens and while a Query is typed', async () => {
    const screen = await mountVirtualViewer({ typedInput: true }, 120, 24)
    expectTop(screen.plain())
    await typeQuery(screen)
    expectTop(screen.plain())
  })

  it('Physical Division: shows its top as it opens and while a Query is typed', async () => {
    const screen = await mountPhysicalViewer({}, 120, 30)
    expectTop(screen.plain())
    await typeQuery(screen)
    expectTop(screen.plain())
  })

  it('Automatic Division: follows Line 1 from the Query’s Enter', async () => {
    const screen = await mountAutomaticViewer(
      { typedInput: true, pace: { ...defaultPace, castRevealMs: longMs } },
      120,
      24,
    )
    await typeQuery(screen)
    screen.stdin.write(ENTER)
    await waitForReady(screen.onRoundReady)
    await waitFor(() => expectFollowingLineOne(screen.plain()))
  })

  it('Virtual Division: follows Line 1 from the Query’s Enter', async () => {
    const screen = await mountVirtualViewer({ typedInput: true }, 120, 24)
    await beginCasting(screen)
    await waitFor(() => expectFollowingLineOne(screen.plain()))
  })

  it('Physical Division: follows Line 1 from the Query’s Enter', async () => {
    const screen = await mountPhysicalViewer({}, 120, 40)
    await beginTranscribing(screen)
    await waitFor(() => expectFollowingLineOne(screen.plain()))
  })
})

/** The Pick the Viewer took last, as it divided. */
function lastPick(screen: MountedVirtualViewer): number {
  const pick = screen.steps.divide.mock.calls.at(-1)?.[1]
  if (pick === undefined) throw new Error('no Pick was taken')
  return pick
}

/** Stops the slider with Space and waits for its Pick to be shown. */
async function stopSlider(screen: MountedVirtualViewer): Promise<void> {
  screen.stdin.write(SPACE)
  await waitFor(() => {
    expect(screen.steps.divide).toHaveBeenCalled()
    expect(pickShown(screen.plain())).toBe(true)
  })
}

describe('the Round count with the sweeping slider (CLI manual, section 6.4)', () => {
  it('while the Pick is shown: the progress line and the ledger as before the Pick', async () => {
    const screen = await mountVirtualViewer(
      { typedInput: false, pace: sliderPace(longMs) },
      120,
      60,
    )
    await beginCasting(screen)
    await stopSlider(screen)
    const plain = screen.plain()
    expect(plain).toContain(progressLine(0))
    expect(plain).not.toContain(progressLine(1))
    expect(filledRounds(plain)).toBe(0)
    expect(lineOneFirstPick(plain)).toBe('·')
  })

  it('once the Pick has been shown: the Round counted and its ledger cell filled, the next Round asked', async () => {
    const screen = await mountVirtualViewer(
      { typedInput: false, pace: sliderPace(shortMs) },
      120,
      60,
    )
    await beginCasting(screen)
    screen.stdin.write(SPACE)
    await waitFor(() => {
      const plain = screen.plain()
      expect(plain).toContain('Line 1/6 · Round 2/3')
      expect(plain).toContain(progressLine(1))
      expect(filledRounds(plain)).toBe(1)
      expect(lineOneFirstPick(plain)).toBe(String(lastPick(screen)))
    })
    expect(screen.steps.divide).toHaveBeenCalledTimes(1)
  })

  it('while the Pick that completes Line 2 is shown, the Casting tab stays where it was', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: false,
        pace: sliderPace(longMs),
        steps: fakeVirtualSteps(xZhiXAfter(5)),
      },
      120,
      20,
    )
    const following = await mountVirtualViewer(
      { typedInput: false, steps: fakeVirtualSteps(xZhiXAfter(6)) },
      120,
      20,
    )
    await beginCasting(following)
    const lineTwo = scrollOf(following.plain())
    await beginCasting(screen)
    const before = scrollOf(screen.plain())
    expect(before).toBeDefined()
    // The row tells the two apart only if Line 2's follow is another.
    expect(lineTwo).not.toBe(before)
    await stopSlider(screen)
    expect(scrollOf(screen.plain())).toBe(before)
    expect(screen.plain()).toContain(progressLine(5))
  })

  it('once that Pick has been shown, the Casting tab follows Line 2', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: false,
        pace: sliderPace(shortMs),
        steps: fakeVirtualSteps(xZhiXAfter(5)),
      },
      120,
      20,
    )
    const following = await mountVirtualViewer(
      { typedInput: false, steps: fakeVirtualSteps(xZhiXAfter(6)) },
      120,
      20,
    )
    await beginCasting(following)
    const lineTwo = scrollOf(following.plain())
    await beginCasting(screen)
    screen.stdin.write(SPACE)
    await waitFor(() => {
      expect(screen.plain()).toContain(progressLine(6))
      expect(scrollOf(screen.plain())).toBe(lineTwo)
    })
  })

  it('reads the Clock at the eighteenth Pick, before the Pick is shown', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: false,
        pace: sliderPace(longMs),
        steps: fakeVirtualSteps(xZhiXAfter(17)),
      },
      120,
      60,
    )
    await beginCasting(screen)
    await stopSlider(screen)
    expect(screen.steps.build).toHaveBeenCalledTimes(1)
    expect(screen.steps.readout).not.toHaveBeenCalled()
  })

  it('while the eighteenth Pick is shown, counts seventeen Rounds', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: false,
        pace: sliderPace(longMs),
        steps: fakeVirtualSteps(xZhiXAfter(17)),
      },
      120,
      60,
    )
    await beginCasting(screen)
    await stopSlider(screen)
    const plain = screen.plain()
    expect(plain).toContain(progressLine(17))
    expect(plain).not.toContain(progressLine(18))
    expect(filledRounds(plain)).toBe(17)
  })

  it('once the eighteenth Pick has been shown, counts eighteen, the Clock read only the once', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: false,
        pace: sliderPace(shortMs),
        steps: fakeVirtualSteps(xZhiXAfter(17)),
      },
      120,
      60,
    )
    await beginCasting(screen)
    screen.stdin.write(SPACE)
    await waitFor(() => expect(screen.steps.readout).toHaveBeenCalled())
    expect(screen.steps.build).toHaveBeenCalledTimes(1)
  })
})

describe('the Round count with typed Virtual input, as today (CLI manual, section 6.4)', () => {
  it('counts the Round and fills its cell at the Pick’s Enter, a Pick’s while notwithstanding', async () => {
    const screen = await mountVirtualViewer(
      { typedInput: true, pace: sliderPace(longMs) },
      120,
      60,
    )
    await beginCasting(screen)
    await enterPick(screen, '12')
    await waitFor(() => {
      const plain = screen.plain()
      expect(plain).toContain(progressLine(1))
      expect(filledRounds(plain)).toBe(1)
      expect(lineOneFirstPick(plain)).toBe('12')
      expect(plain).toContain('Line 1/6 · Round 2/3')
    })
  })

  it('reads the Clock at the eighteenth Pick’s Enter and counts eighteen', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: true,
        pace: sliderPace(longMs),
        steps: fakeVirtualSteps(xZhiXAfter(17)),
      },
      120,
      60,
    )
    await beginCasting(screen)
    await enterPick(screen, String(xZhiX.casting.rounds[5][2].pick))
    await waitFor(() => expect(screen.steps.readout).toHaveBeenCalled())
    expect(screen.steps.build).toHaveBeenCalledTimes(1)
  })
})

/** Commits Round `taken + 1` of X之X and waits for it shown resolved. */
async function resolve(
  screen: MountedPhysicalViewer,
  taken: number,
): Promise<void> {
  await commitRound(screen, xZhiXCounts(taken + 1))
  await waitFor(() => expect(screen.plain()).toContain(roundResolvedLines[0]))
}

describe('the Round count in Physical Division (CLI manual, section 6.5)', () => {
  it('while the resolved Round is shown: the progress line and the ledger as before it', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs) },
      120,
      80,
    )
    await beginTranscribing(screen)
    await resolve(screen, 0)
    const plain = screen.plain()
    expect(plain).toContain(progressLine(0))
    expect(plain).not.toContain(progressLine(1))
    expect(filledRounds(plain)).toBe(0)
    expect(lineOneFirstPick(plain)).toBe('·')
  })

  it('once the resolved Round’s wait ends: the Round counted and its cell filled, the next Round awaited', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(shortMs) },
      120,
      80,
    )
    await beginTranscribing(screen)
    await commitRound(screen, xZhiXCounts(1))
    await waitFor(() => {
      const plain = screen.plain()
      expect(plain).toContain(transcriptionTitle(1, 2))
      expect(plain).toContain(progressLine(1))
      expect(filledRounds(plain)).toBe(1)
      expect(lineOneFirstPick(plain)).toBe(
        String(xZhiX.casting.rounds[0][0].pick),
      )
    })
  })

  it('at the second Enter: the Round counted and its cell filled, the next Round awaited', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs) },
      120,
      80,
    )
    await beginTranscribing(screen)
    await resolve(screen, 0)
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => {
      const plain = screen.plain()
      expect(plain).toContain(transcriptionTitle(1, 2))
      expect(plain).toContain(progressLine(1))
      expect(filledRounds(plain)).toBe(1)
      expect(lineOneFirstPick(plain)).toBe(
        String(xZhiX.casting.rounds[0][0].pick),
      )
    })
  })

  it('while the Round that completes Line 2 is shown resolved, the Casting tab stays where it was', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs), steps: fakePhysicalSteps(xZhiXAfter(5)) },
      140,
      40,
    )
    const following = await mountPhysicalViewer(
      { steps: fakePhysicalSteps(xZhiXAfter(6)) },
      140,
      40,
    )
    await beginTranscribing(following)
    const lineTwo = scrollOf(following.plain())
    await beginTranscribing(screen)
    const before = scrollOf(screen.plain())
    expect(before).toBeDefined()
    // The row tells the two apart only if Line 2's follow is another.
    expect(lineTwo).not.toBe(before)
    await resolve(screen, 5)
    expect(scrollOf(screen.plain())).toBe(before)
    expect(screen.plain()).toContain(progressLine(5))
  })

  it('at the second Enter on that Round, the Casting tab follows Line 2', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs), steps: fakePhysicalSteps(xZhiXAfter(5)) },
      140,
      40,
    )
    const following = await mountPhysicalViewer(
      { steps: fakePhysicalSteps(xZhiXAfter(6)) },
      140,
      40,
    )
    await beginTranscribing(following)
    const lineTwo = scrollOf(following.plain())
    await beginTranscribing(screen)
    await resolve(screen, 5)
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => {
      expect(screen.plain()).toContain(progressLine(6))
      expect(scrollOf(screen.plain())).toBe(lineTwo)
    })
  })

  it('reads the Clock at the eighteenth Round’s Enter, before it is shown resolved', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs), steps: fakePhysicalSteps(xZhiXAfter(17)) },
      120,
      80,
    )
    await beginTranscribing(screen)
    await resolve(screen, 17)
    expect(screen.steps.build).toHaveBeenCalledTimes(1)
    expect(screen.steps.readout).not.toHaveBeenCalled()
  })

  it('while the eighteenth Round is shown resolved, counts seventeen Rounds', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs), steps: fakePhysicalSteps(xZhiXAfter(17)) },
      120,
      80,
    )
    await beginTranscribing(screen)
    await resolve(screen, 17)
    const plain = screen.plain()
    expect(plain).toContain(progressLine(17))
    expect(plain).not.toContain(progressLine(18))
    expect(filledRounds(plain)).toBe(17)
  })

  it('once the eighteenth Round’s wait ends, goes on to the Readout, the Clock read only the once', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(shortMs), steps: fakePhysicalSteps(xZhiXAfter(17)) },
      120,
      80,
    )
    await beginTranscribing(screen)
    await commitRound(screen, xZhiXCounts(18))
    await waitFor(() => expect(screen.steps.readout).toHaveBeenCalled())
    expect(screen.steps.build).toHaveBeenCalledTimes(1)
  })
})

// While a Pick or a Round is shown, the whole ledger shows the Casting as
// of the Rounds counted: a Line's Line Value appears with its third
// Round's cell, once that Round counts. Wide and tall enough for the whole
// ledger, its Tally column included.

describe('the ledger’s Line Value with the sweeping slider (CLI manual, section 6.4)', () => {
  it('while the Pick that completes Line 2 is shown, Line 2’s Line Value is not yet in the ledger', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: false,
        pace: sliderPace(longMs),
        steps: fakeVirtualSteps(xZhiXAfter(5)),
      },
      160,
      60,
    )
    await beginCasting(screen)
    expect(lineTwoTally(screen.plain())).toBe('·')
    await stopSlider(screen)
    expect(lineTwoTally(screen.plain())).toBe('·')
  })

  it('once that Pick has been shown, Line 2’s Line Value is in the ledger', async () => {
    const screen = await mountVirtualViewer(
      {
        typedInput: false,
        pace: sliderPace(shortMs),
        steps: fakeVirtualSteps(xZhiXAfter(5)),
      },
      160,
      60,
    )
    await beginCasting(screen)
    screen.stdin.write(SPACE)
    await waitFor(() => {
      expect(screen.plain()).toContain('Line 3/6 · Round 1/3')
      // The slider's Pick, not X之X's, makes Line 2's Line Value.
      // Only a result that returned carries a typed value.
      const result = screen.steps.divide.mock.results.at(-1)
      if (result?.type !== 'return' || result.value.outcome !== 'next')
        throw new Error('no Round was taken')
      const lineTwo = result.value.casting.rounds[1]
      if (lineTwo?.length !== 3) throw new Error('Line 2 is not complete')
      expect(lineTwoTally(screen.plain())).toBe(
        `⇒ ${String(lineValueOf(lineTwo))}`,
      )
    })
  })
})

describe('the ledger’s Line Value in Physical Division (CLI manual, section 6.5)', () => {
  it('while the Round that completes Line 2 is shown resolved, Line 2’s Line Value is not yet in the ledger', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs), steps: fakePhysicalSteps(xZhiXAfter(5)) },
      160,
      80,
    )
    await beginTranscribing(screen)
    expect(lineTwoTally(screen.plain())).toBe('·')
    await resolve(screen, 5)
    expect(lineTwoTally(screen.plain())).toBe('·')
  })

  it('once that Round’s wait ends, Line 2’s Line Value is in the ledger', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(shortMs), steps: fakePhysicalSteps(xZhiXAfter(5)) },
      160,
      80,
    )
    await beginTranscribing(screen)
    await commitRound(screen, xZhiXCounts(6))
    await waitFor(() => {
      expect(screen.plain()).toContain(transcriptionTitle(3, 1))
      expect(lineTwoTally(screen.plain())).toBe(lineTwoValue)
    })
  })

  it('at the second Enter on that Round, Line 2’s Line Value is in the ledger', async () => {
    const screen = await mountPhysicalViewer(
      { pace: revealPace(longMs), steps: fakePhysicalSteps(xZhiXAfter(5)) },
      160,
      80,
    )
    await beginTranscribing(screen)
    await resolve(screen, 5)
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => {
      expect(screen.plain()).toContain(transcriptionTitle(3, 1))
      expect(lineTwoTally(screen.plain())).toBe(lineTwoValue)
    })
  })
})

describe('the Round count in Automatic Division, as today (CLI manual, section 6.3)', () => {
  it('with typed input: no Round counted while the first Round’s reveal runs', async () => {
    const screen = await mountAutomaticViewer(
      { typedInput: true, pace: { ...defaultPace, castRevealMs: longMs } },
      120,
      60,
    )
    await typeQuery(screen)
    screen.stdin.write(ENTER)
    await waitForReady(screen.onRoundReady)
    const plain = screen.plain()
    expect(plain).toContain(progressLine(0))
    expect(filledRounds(plain)).toBe(0)
  })

  it('with typed input: the Round counted and its cell filled once its reveal ends', async () => {
    const screen = await mountAutomaticViewer(
      { typedInput: true, pace: { ...defaultPace, castRevealMs: 500 } },
      120,
      60,
    )
    await typeQuery(screen)
    screen.stdin.write(ENTER)
    await waitFor(() => {
      const plain = screen.plain()
      expect(plain).toContain(progressLine(1))
      expect(filledRounds(plain)).toBe(1)
      expect(lineOneFirstPick(plain)).toBe(
        String(xZhiX.casting.rounds[0][0].pick),
      )
    })
  })

  it('with the slider: no Round counted while it holds on its settled Pick', async () => {
    const screen = await mountAutomaticViewer(
      {
        typedInput: false,
        pace: { ...defaultPace, castBounceMs: 0, settledHoldMs: longMs },
      },
      120,
      60,
    )
    await typeQuery(screen)
    screen.stdin.write(ENTER)
    await waitFor(() => expect(pickShown(screen.plain())).toBe(true))
    const plain = screen.plain()
    expect(plain).toContain(progressLine(0))
    expect(filledRounds(plain)).toBe(0)
  })
})

// Each confirmation's line saying where `Y` goes ends by where confirming
// goes; with colour it is bold and red, as the legacy box's was.
const boxes = [
  {
    box: 'the Query typed',
    title: 'Discard this Query?',
    first: 'The Query typed has not been cast.',
    prompt: 'Press Y to discard · N to keep typing',
  },
  {
    box: 'the Casting in progress',
    title: 'Discard this Consultation?',
    first: 'The Casting in progress has not been kept.',
    prompt: 'Press Y to discard · N to keep casting',
  },
] as const

const openings = [
  { escapeTo: 'quit', key: 'Escape', where: 'quit' },
  { escapeTo: 'Home', key: 'Escape', where: 'return to Home' },
  { escapeTo: 'Home', key: 'Ctrl+C', where: 'quit' },
  { escapeTo: 'Home', key: 'a SIGINT', where: 'quit' },
] as const

describe('the confirmations before leaving (CLI manual, section 6.1)', () => {
  it.each(
    boxes.flatMap((box) => openings.map((each) => ({ ...box, ...each }))),
  )(
    '$box, Escape going to $escapeTo, opened by $key: six rows saying it will $where',
    async ({ box, title, first, prompt, escapeTo, key, where }) => {
      const screen = await mountAutomaticViewer(
        {
          typedInput: true,
          pace: { ...defaultPace, castRevealMs: longMs },
          escapeTo,
        },
        120,
        30,
      )
      await typeQuery(screen)
      if (box === 'the Casting in progress') {
        screen.stdin.write(ENTER)
        await waitForReady(screen.onRoundReady)
      }
      if (key === 'a SIGINT') screen.interrupt()
      else screen.stdin.write(key === 'Escape' ? ESCAPE : CTRL_C)
      await waitForReady(screen.onConfirmationReady)
      const whereY = `Confirming will discard it and ${where}.`
      const lines = [title, first, whereY, prompt]
      const rows = screen.plain().split('\n')
      const top = rows.findIndex((row) => row.includes(title)) - 1
      for (const [index, line] of lines.entries())
        expect(rows[top + 1 + index]).toContain(line)
      expect(rows[top]).toContain('╭')
      expect(rows[top + 5]).toContain('╰')
      // The line's own text: the row's border is red in every box.
      const row = screen.frame().split('\n')[top + 3] ?? ''
      const red = row.slice(
        row.indexOf('│') + 1,
        row.indexOf(whereY) + whereY.length,
      )
      expect(sgrParameters(red).has(1)).toBe(true)
      expect(
        colourParameters(red).some((code) => [31, 91].includes(code)),
      ).toBe(true)
    },
  )
})

/** A Line's first Round: 49 stalks; the settling slider reaches 24 at step 23. */
const firstRound = {
  line: 1,
  round: 1,
  stalks: 49,
  validPicks: { min: 1, max: 47 },
} as const

describe('the sliders’ heaps row and title (CLI manual, sections 6.3 and 6.4)', () => {
  beforeEach(() => {
    // Only the timers: `waitFor` reads the real clock for its deadline.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const stepMs = 30

  /** A slider moving, or with the Pick of 24 settled or made. */
  async function slider(
    kind: 'settling' | 'sweeping',
    settled: boolean,
  ): Promise<{ readonly frame: () => string; readonly plain: () => string }> {
    const onReady = vi.fn()
    const common = {
      stepMs,
      innerColumns: 76,
      pan: 0,
      colour: true,
      active: true,
      onShown: vi.fn(),
      onReady,
    }
    const box = render(
      kind === 'settling' ? (
        <SettlingSlider
          {...common}
          round={{ ...firstRound, pick: 24 }}
          bounceMs={settled ? 0 : longMs}
          settledHoldMs={longMs}
          onSkip={vi.fn()}
        />
      ) : (
        <SweepingSlider
          {...common}
          round={firstRound}
          pick={settled ? 24 : undefined}
          pickShownMs={longMs}
          onPick={vi.fn()}
        />
      ),
    )
    mounts.push(box)
    await waitForReady(onReady)
    if (settled) vi.advanceTimersByTime(23 * stepMs)
    const frame = (): string => box.lastFrame() ?? ''
    return { frame, plain: () => plainFrame(frame()) }
  }

  const kinds = ['settling', 'sweeping'] as const
  const forward = ['⠋', '⠙', '⠹', '⠸']
  const backward = ['⠋', '⠏', '⠇', '⠧']

  it.each(kinds)(
    '%s: while it moves, steps 0 to 3, the left glyph turning forward, the right backward',
    async (kind) => {
      const box = await slider(kind, false)
      for (const [step, left] of forward.entries()) {
        if (step > 0) vi.advanceTimersByTime(stepMs)
        await waitFor(() =>
          expect(box.plain()).toContain(
            `Stalks: 49 | Left Heap:  ${left} | Right Heap:  ${backward[step] ?? ''} + 1 Hung Stalk`,
          ),
        )
      }
    },
  )

  it.each(kinds)(
    '%s: once the Pick is shown, the right heap without the Hung Stalk',
    async (kind) => {
      const box = await slider(kind, true)
      await waitFor(() =>
        expect(box.plain()).toContain(
          'Stalks: 49 | Left Heap: 24 | Right Heap: 24 + 1 Hung Stalk',
        ),
      )
    },
  )

  it.each(kinds)('%s: draws its title dim, not bold', async (kind) => {
    const box = await slider(kind, false)
    const title =
      box
        .frame()
        .split('\n')
        .find((row) => plainFrame(row).includes('Line 1/6 · Round 1/3')) ?? ''
    expect(sgrParameters(title).has(2)).toBe(true)
    expect(sgrParameters(title).has(1)).toBe(false)
  })
})

describe('the typed Pick box (CLI manual, section 6.4)', () => {
  const heading = 'Line 1/6 · Round 1/3'

  it('draws its heading dim, not bold, inside a grey border', async () => {
    const screen = await mountVirtualViewer({ typedInput: true }, 120, 40)
    await beginCasting(screen)
    const rows = screen.frame().split('\n')
    const at = rows.findIndex((row) => plainFrame(row).includes(heading))
    expect(sgrParameters(rows[at] ?? '').has(2)).toBe(true)
    expect(sgrParameters(rows[at] ?? '').has(1)).toBe(false)
    expect(colourParameters(rows[at - 1] ?? '')).toContain(90)
  })

  it('is four rows with two blank rows above; a refusal takes one of them, the tabs unmoved', async () => {
    const screen = await mountVirtualViewer({ typedInput: true }, 120, 40)
    await beginCasting(screen)
    /** The frame's rows, with the box's top and bottom border rows. */
    const boxIn = (plain: string) => {
      const rows = plain.split('\n')
      const top = rows.findIndex((row) => row.includes(heading)) - 1
      const bottom = rows.findIndex(
        (row, index) => index > top && row.includes('╰'),
      )
      return { rows, top, bottom }
    }
    const before = boxIn(screen.plain())
    expect(before.bottom - before.top + 1).toBe(4)
    expect(
      before.rows.slice(before.top - 2, before.top).map((row) => row.trim()),
    ).toEqual(['', ''])
    await enterPick(screen, '99')
    await waitFor(() =>
      expect(screen.plain()).toContain(invalidPickLine(firstRound.validPicks)),
    )
    const after = boxIn(screen.plain())
    expect(after.bottom - after.top + 1).toBe(5)
    expect(after.bottom).toBe(before.bottom)
    expect(after.rows.slice(0, after.top)).toEqual(
      before.rows.slice(0, after.top),
    )
    expect(before.rows[after.top]?.trim()).toBe('')
  })
})
