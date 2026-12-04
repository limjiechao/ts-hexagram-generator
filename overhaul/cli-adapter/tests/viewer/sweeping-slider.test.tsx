import { render } from 'ink-testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { textWidth } from '#src/readout/text-width.js'
import {
  SweepingSlider,
  sweepingSliderSize,
  type SweepingSliderProps,
} from '#src/viewer/playback-boxes.js'
import { sliderHeaps } from '#src/viewer/viewer-wording.js'
import type { RoundAwaited } from '#src/viewer/virtual-flow.js'

import { colourParameters, plainFrame } from '../support/ink-terminal.js'
import {
  pickFromFrame,
  waitFor,
  waitForReady,
  yieldMacrotask,
} from '../support/ink-waits.js'
import { CTRL_C, ENTER, ESCAPE, SPACE } from '../support/keystrokes.js'

// The sweeping slider (CLI manual, sections 6.4, 7 and 8): a bar of the
// Round's valid Picks whose cursor sweeps end to end, from the lowest, one
// step each `stepMs`, turning back at each end and showing no number while
// it moves. `Space` makes the Division where the cursor stands as drawn;
// the cursor then stays on the Pick, its heaps appear, a second `Space`
// does nothing, and after `pickShownMs` the Pick has been shown. Ported
// from today's `SliderInput` and interactive `CastingPromptBox` rows
// (`slider-prompt`). Each step is driven by fake timers, each key waits
// for `onReady` (ADR-0012).

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const stepMs = 30
const pickShownMs = 1000

/** The second Line's first Round: 49 stalks, Picks 1 to 47. */
const firstRound: RoundAwaited = {
  line: 2,
  round: 1,
  stalks: 49,
  validPicks: { min: 1, max: 47 },
}

/** A Line's third Round: 40 stalks, Picks 1 to 38. */
const thirdRound: RoundAwaited = {
  line: 5,
  round: 3,
  stalks: 40,
  validPicks: { min: 1, max: 38 },
}

/**
 * Where the cursor sits after `step` steps over `[min, max]`: at `min`
 * first, one cell a step towards `max`, back from each end, as today's
 * slider bounces.
 */
function sweptTo(step: number, min: number, max: number): number {
  const span = max - min
  if (span <= 0) return min
  const phase = step % (span * 2)
  return min + (phase <= span ? phase : span * 2 - phase)
}

beforeEach(() => {
  // Only the timers: `waitFor` reads the real clock for its deadline.
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
})

afterEach(() => {
  vi.useRealTimers()
})

async function slider(overrides: Partial<SweepingSliderProps> = {}) {
  const onPick = vi.fn<(pick: number) => void>()
  const onShown = vi.fn()
  const onReady = vi.fn()
  let props: SweepingSliderProps = {
    round: firstRound,
    stepMs,
    pick: undefined,
    pickShownMs,
    innerColumns: 76,
    pan: 0,
    colour: true,
    active: true,
    onPick,
    onShown,
    onReady,
    ...overrides,
  }
  const instance = render(<SweepingSlider {...props} />)
  await waitForReady(onReady)
  const plain = (): string => plainFrame(instance.lastFrame() ?? '')
  const cursor = (): number | null => pickFromFrame(plain())
  /** Lets one step pass and waits for the cursor it should reach. */
  const stepTo = async (expected: number): Promise<void> => {
    vi.advanceTimersByTime(props.stepMs)
    await waitFor(() => expect(cursor()).toBe(expected))
  }
  /** Rerenders with `changes`, kept for every later rerender. */
  const rerender = (changes: Partial<SweepingSliderProps>): void => {
    props = { ...props, ...changes }
    instance.rerender(<SweepingSlider {...props} />)
  }
  return {
    ...instance,
    onPick,
    onShown,
    onReady,
    plain,
    cursor,
    stepTo,
    rerender,
  }
}

/** The heaps row while it moves: a turning glyph in each heap. */
const movingHeaps =
  /Stalks: 49 \| Left Heap: {2}\p{Script=Braille} \| Right Heap: {2}\p{Script=Braille} \+ 1 Hung Stalk/u

const pickHeaps = (round: RoundAwaited, pick: number): string =>
  sliderHeaps(round.stalks, {
    settled: true,
    leftHeap: pick,
    rightHeap: round.stalks - 1 - pick,
  })

describe('the sweeping slider as it opens', () => {
  it('titles the Round and says Space divides', async () => {
    const box = await slider()
    expect(box.plain()).toContain(
      'Line 2/6 · Round 1/3 — press Space to divide the stalks',
    )
    box.unmount()
  })

  it('draws one cell for each valid Pick, the cursor on the lowest', async () => {
    const box = await slider()
    const bar =
      box
        .plain()
        .split('\n')
        .find((row) => row.includes('▕')) ?? ''
    const cells = bar.slice(bar.indexOf('▕') + 1, bar.indexOf('▏'))
    expect([...cells]).toHaveLength(47)
    expect(box.cursor()).toBe(1)
    box.unmount()
  })

  it('shows a turning glyph in each heap, never a number', async () => {
    const box = await slider()
    expect(box.plain()).toMatch(movingHeaps)
    box.unmount()
  })

  it('calls onReady once', async () => {
    const box = await slider()
    await yieldMacrotask()
    expect(box.onReady).toHaveBeenCalledTimes(1)
    box.unmount()
  })

  it('carries no colour without it (ADR-0010)', async () => {
    const box = await slider({ colour: false })
    expect(colourParameters(box.lastFrame() ?? '')).toEqual([])
    box.unmount()
  })
})

describe('the sweep', () => {
  it('takes one step each stepMs, not before', async () => {
    const box = await slider({ stepMs: 100 })
    vi.advanceTimersByTime(99)
    await yieldMacrotask()
    expect(box.cursor()).toBe(1)
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(box.cursor()).toBe(2))
    box.unmount()
  })

  it('moves one cell each step, towards the highest valid Pick first', async () => {
    const box = await slider()
    for (const expected of [2, 3, 4, 5]) await box.stepTo(expected)
    box.unmount()
  })

  it('turns back at each end of the bar without passing it', async () => {
    const box = await slider({ round: thirdRound })
    // 38 valid Picks: the sweep turns at 38 after 37 steps and at 1 after 74.
    for (let step = 1; step <= 100; step += 1)
      await box.stepTo(sweptTo(step, 1, 38))
    box.unmount()
  })

  it('shows no number in the heaps while it moves', async () => {
    const box = await slider()
    for (let step = 1; step <= 12; step += 1) {
      await box.stepTo(sweptTo(step, 1, 47))
      expect(box.plain()).toMatch(movingHeaps)
    }
    box.unmount()
  })

  it('never stops by itself: it sweeps until Space', async () => {
    const box = await slider()
    vi.advanceTimersByTime(500 * stepMs)
    await yieldMacrotask()
    expect(box.plain()).toMatch(movingHeaps)
    expect(box.onPick).not.toHaveBeenCalled()
    expect(box.onShown).not.toHaveBeenCalled()
    box.unmount()
  })
})

describe('Space', () => {
  it('makes the Division where the cursor stands as drawn', async () => {
    const box = await slider()
    for (const expected of [2, 3, 4, 5]) await box.stepTo(expected)
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onPick).toHaveBeenCalledExactlyOnceWith(5))
    box.unmount()
  })

  it('makes the Division at the lowest valid Pick before the first step', async () => {
    const box = await slider()
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onPick).toHaveBeenCalledExactlyOnceWith(1))
    box.unmount()
  })

  it('makes the Division where the cursor stands on its way back', async () => {
    const box = await slider({ round: thirdRound })
    for (let step = 1; step <= 50; step += 1)
      await box.stepTo(sweptTo(step, 1, 38))
    // 50 steps over 1 to 38: up to 38 in 37, then 13 back, at 25.
    expect(box.cursor()).toBe(25)
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onPick).toHaveBeenCalledExactlyOnceWith(25))
    box.unmount()
  })

  it('is the only key it takes: Escape and Ctrl+C are the screen’s', async () => {
    const box = await slider()
    box.stdin.write(CTRL_C)
    await yieldMacrotask()
    box.stdin.write(ESCAPE)
    await yieldMacrotask()
    box.stdin.write('d')
    await yieldMacrotask()
    box.stdin.write(ENTER)
    await yieldMacrotask()
    expect(box.onPick).not.toHaveBeenCalled()
    box.unmount()
  })
})

describe('the Pick shown', () => {
  it('keeps the cursor on the Pick and shows its heaps, the Right Heap without the Hung Stalk', async () => {
    const box = await slider()
    for (const expected of [2, 3, 4, 5]) await box.stepTo(expected)
    box.rerender({ pick: 5 })
    await waitFor(() => {
      expect(box.cursor()).toBe(5)
      expect(box.plain()).toContain(
        'Stalks: 49 | Left Heap:  5 | Right Heap: 43 + 1 Hung Stalk',
      )
    })
    box.unmount()
  })

  it('keeps the title while the Pick is shown', async () => {
    const box = await slider({ pick: 5 })
    expect(box.plain()).toContain(
      'Line 2/6 · Round 1/3 — press Space to divide the stalks',
    )
    box.unmount()
  })

  it('moves no more while the Pick is shown', async () => {
    const box = await slider({ pickShownMs: 1000 * stepMs })
    await box.stepTo(2)
    box.rerender({ pick: 2 })
    await waitFor(() => expect(box.plain()).toContain(pickHeaps(firstRound, 2)))
    vi.advanceTimersByTime(40 * stepMs)
    await yieldMacrotask()
    expect(box.cursor()).toBe(2)
    expect(box.plain()).toContain(pickHeaps(firstRound, 2))
    box.unmount()
  })

  it('has been shown once pickShownMs has passed, not before', async () => {
    const box = await slider()
    box.rerender({ pick: 1 })
    await waitFor(() => expect(box.plain()).toContain(pickHeaps(firstRound, 1)))
    vi.advanceTimersByTime(pickShownMs - 1)
    await yieldMacrotask()
    expect(box.onShown).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(box.onShown).toHaveBeenCalledTimes(1))
    box.unmount()
  })

  it('has been shown once only, however long it waits after', async () => {
    const box = await slider()
    box.rerender({ pick: 1 })
    vi.advanceTimersByTime(pickShownMs)
    await waitFor(() => expect(box.onShown).toHaveBeenCalled())
    vi.advanceTimersByTime(10 * pickShownMs)
    await yieldMacrotask()
    expect(box.onShown).toHaveBeenCalledTimes(1)
    box.unmount()
  })

  it('has been shown at once when no while is kept', async () => {
    const box = await slider({ pickShownMs: 0 })
    box.rerender({ pick: 1 })
    vi.advanceTimersByTime(0)
    await waitFor(() => expect(box.onShown).toHaveBeenCalledTimes(1))
    box.unmount()
  })

  it('takes one Pick for two Spaces before the Pick comes back to it', async () => {
    const box = await slider()
    await box.stepTo(2)
    box.stdin.write(SPACE)
    await yieldMacrotask()
    box.stdin.write(SPACE)
    await yieldMacrotask()
    expect(box.onPick).toHaveBeenCalledExactlyOnceWith(2)
    box.unmount()
  })

  it('ignores a second Space', async () => {
    const box = await slider()
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onPick).toHaveBeenCalledTimes(1))
    box.rerender({ pick: 1 })
    await waitFor(() => expect(box.plain()).toContain(pickHeaps(firstRound, 1)))
    box.stdin.write(SPACE)
    await yieldMacrotask()
    expect(box.onPick).toHaveBeenCalledTimes(1)
    expect(box.cursor()).toBe(1)
    box.unmount()
  })
})

describe('while a confirmation is open', () => {
  it('stops and hears nothing', async () => {
    const box = await slider()
    await box.stepTo(2)
    box.rerender({ active: false })
    await yieldMacrotask()
    vi.advanceTimersByTime(60 * stepMs)
    box.stdin.write(SPACE)
    await yieldMacrotask()
    expect(box.cursor()).toBe(2)
    expect(box.onPick).not.toHaveBeenCalled()
    box.unmount()
  })

  it('goes on from where it stopped once the confirmation closes', async () => {
    const box = await slider()
    await box.stepTo(2)
    box.rerender({ active: false })
    await yieldMacrotask()
    vi.advanceTimersByTime(10 * stepMs)
    await yieldMacrotask()
    box.rerender({ active: true })
    await yieldMacrotask()
    vi.advanceTimersByTime(stepMs)
    await waitFor(() => expect(box.cursor()).toBe(3))
    box.unmount()
  })

  it('takes Space again once the confirmation closes', async () => {
    const box = await slider()
    await box.stepTo(2)
    box.rerender({ active: false })
    await yieldMacrotask()
    box.rerender({ active: true })
    await yieldMacrotask()
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onPick).toHaveBeenCalledExactlyOnceWith(2))
    box.unmount()
  })

  it('keeps a Pick shown waiting, its while starting again in full once the confirmation closes', async () => {
    const box = await slider()
    box.rerender({ pick: 1 })
    await waitFor(() => expect(box.plain()).toContain(pickHeaps(firstRound, 1)))
    vi.advanceTimersByTime(pickShownMs - 100)
    await yieldMacrotask()
    box.rerender({ active: false })
    await yieldMacrotask()
    vi.advanceTimersByTime(5 * pickShownMs)
    await yieldMacrotask()
    expect(box.onShown).not.toHaveBeenCalled()
    box.rerender({ active: true })
    await yieldMacrotask()
    vi.advanceTimersByTime(pickShownMs - 1)
    await yieldMacrotask()
    expect(box.onShown).not.toHaveBeenCalled()
    expect(box.plain()).toContain(pickHeaps(firstRound, 1))
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(box.onShown).toHaveBeenCalledTimes(1))
    box.unmount()
  })
})

describe('the box on a narrow terminal', () => {
  it('pans: the title’s start leaves the view as the pan moves right', async () => {
    const box = await slider({ innerColumns: 40 })
    expect(box.plain()).toContain('Line 2/6')
    box.rerender({ pan: 15 })
    await waitFor(() => expect(box.plain()).not.toContain('Line 2/6'))
    box.unmount()
  })

  it('goes on sweeping when the terminal is resized', async () => {
    const box = await slider()
    await box.stepTo(2)
    await box.stepTo(3)
    box.rerender({ innerColumns: 60 })
    await yieldMacrotask()
    expect(box.cursor()).toBe(3)
    await box.stepTo(4)
    box.unmount()
  })
})

describe('sweepingSliderSize', () => {
  it('takes five rows and its border’s two', () => {
    expect(sweepingSliderSize(firstRound).rows).toBe(7)
    expect(sweepingSliderSize(thirdRound).rows).toBe(7)
  })

  it('is as wide as its widest row and its border', () => {
    const title = 'Line 2/6 · Round 1/3 — press Space to divide the stalks'
    const bar = `▕${'░'.repeat(47)}▏`
    const heaps = sliderHeaps(49, {
      settled: false,
      leftGlyph: '⠋',
      rightGlyph: '⠋',
    })
    expect(sweepingSliderSize(firstRound).columns).toBe(
      Math.max(textWidth(title), textWidth(bar), textWidth(heaps)) + 2,
    )
  })
})
