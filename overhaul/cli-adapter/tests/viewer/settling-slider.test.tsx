import { render } from 'ink-testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RoundShown } from '#src/viewer/automatic-flow.js'
import {
  SettlingSlider,
  type SettlingSliderProps,
} from '#src/viewer/playback-boxes.js'
import { sliderHeaps, sliderTitle } from '#src/viewer/viewer-wording.js'

import { colourParameters, plainFrame } from '../support/ink-terminal.js'
import {
  pickFromFrame,
  pumpSliderTick,
  waitFor,
  waitForReady,
  yieldMacrotask,
} from '../support/ink-waits.js'
import { CTRL_C, ESCAPE, SPACE } from '../support/keystrokes.js'

// The settling slider (CLI manual, sections 6.3 and 7): a bar of the
// Round's valid Picks whose cursor sweeps end to end, one step each
// `stepMs`, showing no number while it moves; once `bounceMs` has passed it
// settles where its sweep next passes the machine's Pick, never jumping
// there, the heaps appear, and after `settledHoldMs` the Round is shown.
// `Space` skips the rest. Ported from today's auto-landing slider rows
// (`slider-prompt`, `bounce-trajectory`, `bouncing-slider-store`). Each
// step is driven by fake timers, each key waits for `onReady` (ADR-0012).

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const stepMs = 30

/** The second Line's first Round: 49 stalks, Pick 24, a two-digit heap each side. */
const firstRound: RoundShown = {
  line: 2,
  round: 1,
  stalks: 49,
  validPicks: { min: 1, max: 47 },
  pick: 24,
}

/** The same Round with a Pick its sweep passes before the bounce is over. */
const earlyPick: RoundShown = { ...firstRound, pick: 3 }

/**
 * Where today's cursor sits after `step` steps over `[min, max]`: at `min`
 * first, one cell a step towards `max`, back from each end. The wave the
 * slider sweeps by, as `bounce-trajectory` encoded it.
 */
function sweptTo(step: number, min: number, max: number): number {
  const span = max - min
  if (span <= 0) return min
  const phase = step % (span * 2)
  return min + (phase <= span ? phase : span * 2 - phase)
}

/** The first step at or after the bounce at which the sweep is on the Pick. */
function settlingStep(round: RoundShown, bounceSteps: number): number {
  const { min, max } = round.validPicks
  for (let step = bounceSteps; ; step += 1)
    if (sweptTo(step, min, max) === round.pick) return step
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

async function slider(overrides: Partial<SettlingSliderProps> = {}) {
  const onShown = vi.fn()
  const onSkip = vi.fn()
  const onReady = vi.fn()
  const props: SettlingSliderProps = {
    round: firstRound,
    stepMs,
    bounceMs: 10 * stepMs,
    settledHoldMs: 10 * stepMs,
    innerColumns: 76,
    pan: 0,
    colour: true,
    active: true,
    onShown,
    onSkip,
    onReady,
    ...overrides,
  }
  const instance = render(<SettlingSlider {...props} />)
  await waitForReady(onReady)
  const plain = (): string => plainFrame(instance.lastFrame() ?? '')
  const cursor = (): number | null => pickFromFrame(plain())
  /** Lets one step pass and waits for the cursor it should reach. */
  const stepTo = async (expected: number): Promise<void> => {
    vi.advanceTimersByTime(props.stepMs)
    await waitFor(() => expect(cursor()).toBe(expected))
  }
  const rerender = (changes: Partial<SettlingSliderProps>): void => {
    instance.rerender(<SettlingSlider {...props} {...changes} />)
  }
  return {
    ...instance,
    props,
    onShown,
    onSkip,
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

const settledHeaps = (round: RoundShown): string =>
  sliderHeaps(round.stalks, {
    settled: true,
    leftHeap: round.pick,
    rightHeap: round.stalks - 1 - round.pick,
  })

describe('the settling slider as it opens', () => {
  it('titles the Round', async () => {
    const box = await slider()
    expect(box.plain()).toContain(sliderTitle(2, 1))
    box.unmount()
  })

  it('draws one cell for each valid Pick, the cursor on the first', async () => {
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
    expect(box.plain()).toContain(
      sliderHeaps(49, { settled: false, leftGlyph: '⠋', rightGlyph: '⠋' }),
    )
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
  it('moves one cell each step, towards the last valid Pick first', async () => {
    const box = await slider({ bounceMs: 1000 * stepMs })
    for (const expected of [2, 3, 4, 5]) await box.stepTo(expected)
    box.unmount()
  })

  it('turns back at each end of the bar without passing it', async () => {
    const box = await slider({ bounceMs: 1000 * stepMs })
    for (let step = 1; step <= 100; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    box.unmount()
  })

  it('shows no number in the heaps while it moves', async () => {
    const box = await slider({ bounceMs: 1000 * stepMs })
    for (let step = 1; step <= 12; step += 1) {
      await box.stepTo(sweptTo(step, 1, 47))
      expect(box.plain()).toMatch(movingHeaps)
    }
    box.unmount()
  })

  it('moves at the pace it is given, in real time too', async () => {
    vi.useRealTimers()
    const box = await slider({ bounceMs: 100_000 })
    await pumpSliderTick(3, stepMs)
    await waitFor(() => expect(box.cursor()).toBeGreaterThan(1))
    box.unmount()
  })
})

describe('settling on the Pick', () => {
  it('does not settle before the bounce is over, even passing the Pick', async () => {
    // The sweep is on Pick 3 at step 2, ten steps before the bounce ends.
    const box = await slider({ round: earlyPick })
    for (let step = 1; step <= 10; step += 1) {
      await box.stepTo(sweptTo(step, 1, 47))
      expect(box.plain()).toMatch(movingHeaps)
    }
    expect(box.onShown).not.toHaveBeenCalled()
    box.unmount()
  })

  it('settles where its sweep next passes the Pick once the bounce is over, never jumping there', async () => {
    const box = await slider()
    const settling = settlingStep(firstRound, 10)
    expect(settling).toBe(23)
    for (let step = 1; step < settling; step += 1) {
      await box.stepTo(sweptTo(step, 1, 47))
      expect(box.plain()).toMatch(movingHeaps)
    }
    await box.stepTo(24)
    await waitFor(() => expect(box.plain()).toContain(settledHeaps(firstRound)))
    box.unmount()
  })

  it('settles on the step at which the bounce ends when the sweep is on the Pick then', async () => {
    const onTheEdge: RoundShown = { ...firstRound, pick: 11 }
    const box = await slider({ round: onTheEdge })
    expect(settlingStep(onTheEdge, 10)).toBe(10)
    for (let step = 1; step < 10; step += 1) {
      await box.stepTo(sweptTo(step, 1, 47))
      expect(box.plain()).toMatch(movingHeaps)
    }
    await box.stepTo(11)
    await waitFor(() => expect(box.plain()).toContain(settledHeaps(onTheEdge)))
    vi.advanceTimersByTime(5 * stepMs)
    await yieldMacrotask()
    expect(box.cursor()).toBe(11)
    box.unmount()
  })

  it('settles on a Pick passed during the bounce on the sweep back', async () => {
    const box = await slider({ round: earlyPick })
    const settling = settlingStep(earlyPick, 10)
    expect(settling).toBe(90)
    for (let step = 1; step <= settling; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    await waitFor(() => expect(box.plain()).toContain(settledHeaps(earlyPick)))
    expect(box.cursor()).toBe(3)
    box.unmount()
  })

  it('stays on the Pick once settled', async () => {
    const box = await slider({ settledHoldMs: 1000 * stepMs })
    for (let step = 1; step <= 23; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    vi.advanceTimersByTime(20 * stepMs)
    await yieldMacrotask()
    expect(box.cursor()).toBe(24)
    expect(box.plain()).toContain(settledHeaps(firstRound))
    box.unmount()
  })

  it('shows the Right Heap without the Hung Stalk', async () => {
    const box = await slider()
    for (let step = 1; step <= 23; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    await waitFor(() =>
      expect(box.plain()).toContain(
        'Stalks: 49 | Left Heap: 24 | Right Heap: 24 + 1 Hung Stalk',
      ),
    )
    box.unmount()
  })
})

describe('the Round shown', () => {
  it('is shown once the settled heaps have been held, not before', async () => {
    const box = await slider()
    for (let step = 1; step <= 23; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    await waitFor(() => expect(box.plain()).toContain(settledHeaps(firstRound)))
    vi.advanceTimersByTime(10 * stepMs - 1)
    await yieldMacrotask()
    expect(box.onShown).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(box.onShown).toHaveBeenCalledTimes(1))
    box.unmount()
  })

  it('is shown once only, however long it waits after', async () => {
    const box = await slider()
    for (let step = 1; step <= 23; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    vi.advanceTimersByTime(10 * stepMs)
    await waitFor(() => expect(box.onShown).toHaveBeenCalled())
    vi.advanceTimersByTime(100 * stepMs)
    await yieldMacrotask()
    expect(box.onShown).toHaveBeenCalledTimes(1)
    box.unmount()
  })

  it('is shown at once after settling when nothing is held', async () => {
    const box = await slider({ settledHoldMs: 0 })
    for (let step = 1; step <= 23; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    vi.advanceTimersByTime(stepMs)
    await waitFor(() => expect(box.onShown).toHaveBeenCalledTimes(1))
    box.unmount()
  })
})

describe('Space', () => {
  it('skips the rest while the slider moves', async () => {
    const box = await slider()
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onSkip).toHaveBeenCalledTimes(1))
    expect(box.onShown).not.toHaveBeenCalled()
    box.unmount()
  })

  it('skips the rest while the settled heaps are held', async () => {
    const box = await slider({ settledHoldMs: 1000 * stepMs })
    for (let step = 1; step <= 23; step += 1)
      await box.stepTo(sweptTo(step, 1, 47))
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onSkip).toHaveBeenCalledTimes(1))
    box.unmount()
  })

  it('is the only key it takes: Escape and Ctrl+C are the screen’s', async () => {
    const box = await slider()
    box.stdin.write(CTRL_C)
    await yieldMacrotask()
    box.stdin.write(ESCAPE)
    await yieldMacrotask()
    expect(box.onSkip).not.toHaveBeenCalled()
    expect(box.onShown).not.toHaveBeenCalled()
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
    expect(box.onSkip).not.toHaveBeenCalled()
    expect(box.onShown).not.toHaveBeenCalled()
    box.unmount()
  })

  it('goes on from where it stopped once the confirmation closes', async () => {
    const box = await slider({ bounceMs: 1000 * stepMs })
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
})

describe('the box on a narrow terminal', () => {
  it('pans: the title’s start leaves the view as the pan moves right', async () => {
    const box = await slider({ innerColumns: 40 })
    expect(box.plain()).toContain('Line 2/6')
    box.rerender({ innerColumns: 40, pan: 15 })
    await waitFor(() => expect(box.plain()).not.toContain('Line 2/6'))
    box.unmount()
  })

  it('goes on sweeping when the terminal is resized', async () => {
    const box = await slider({ bounceMs: 1000 * stepMs })
    await box.stepTo(2)
    await box.stepTo(3)
    box.rerender({ innerColumns: 60 })
    await yieldMacrotask()
    expect(box.cursor()).toBe(3)
    await box.stepTo(4)
    box.unmount()
  })
})
