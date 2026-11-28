import { render } from 'ink-testing-library'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RoundShown } from '#src/viewer/automatic-flow.js'
import {
  TypedReveal,
  type TypedRevealProps,
} from '#src/viewer/playback-boxes.js'
import {
  typedRevealHeading,
  typedRevealPick,
  typedRevealRound,
  typedRevealSkip,
} from '#src/viewer/viewer-wording.js'

import { plainFrame } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_C, ESCAPE, SPACE } from '../support/keystrokes.js'

// The typed reveal, with typed input in place of the slider (CLI manual,
// sections 2 and 6.3): three rows, the heading, the Round and, after
// `--cast-reveal-ms`, its Pick, and how to skip. Nothing moves.
// Ported from today's `CastingStatus` rows; the pause is driven by fake
// timers, each key waits for `onReady` (ADR-0012).

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const revealMs = 700

/** Line 2's third Round, Pick 24. */
const round: RoundShown = {
  line: 2,
  round: 3,
  stalks: 40,
  validPicks: { min: 1, max: 38 },
  pick: 24,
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

async function typedReveal(overrides: Partial<TypedRevealProps> = {}) {
  const onShown = vi.fn()
  const onSkip = vi.fn()
  const onReady = vi.fn()
  const props: TypedRevealProps = {
    round,
    revealMs,
    innerColumns: 76,
    active: true,
    onShown,
    onSkip,
    onReady,
    ...overrides,
  }
  const instance = render(<TypedReveal {...props} />)
  await waitForReady(onReady)
  const plain = (): string => plainFrame(instance.lastFrame() ?? '')
  const rerender = (changes: Partial<TypedRevealProps>): void => {
    instance.rerender(<TypedReveal {...props} {...changes} />)
  }
  return { ...instance, onShown, onSkip, onReady, plain, rerender }
}

/** The frame's rows holding text, in order. */
const textRows = (plain: string): readonly string[] =>
  plain
    .split('\n')
    .map((row) => row.replaceAll(/[│╭╮╰╯─]/gu, '').trim())
    .filter((row) => row !== '')

describe('the typed reveal as it opens', () => {
  it('shows its three rows: the heading, the Round, how to skip', async () => {
    const box = await typedReveal()
    expect(textRows(box.plain())).toEqual([
      typedRevealHeading,
      typedRevealRound(2, 3),
      typedRevealSkip,
    ])
    box.unmount()
  })

  it('shows no Pick yet', async () => {
    const box = await typedReveal()
    expect(box.plain()).not.toContain('Pick')
    expect(box.plain()).not.toContain('24')
    box.unmount()
  })

  it('calls onReady once', async () => {
    const box = await typedReveal()
    await yieldMacrotask()
    expect(box.onReady).toHaveBeenCalledTimes(1)
    box.unmount()
  })
})

describe('the Pick', () => {
  it('appears after the pause, not before', async () => {
    const box = await typedReveal()
    vi.advanceTimersByTime(revealMs - 1)
    await yieldMacrotask()
    expect(box.plain()).toContain(typedRevealRound(2, 3))
    expect(box.onShown).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await waitFor(() =>
      expect(box.plain()).toContain('Line 2/6 · Round 3/3 — Pick 24'),
    )
    box.unmount()
  })

  it('takes the Round’s row: the three rows stay three', async () => {
    const box = await typedReveal()
    vi.advanceTimersByTime(revealMs)
    await waitFor(() =>
      expect(textRows(box.plain())).toEqual([
        typedRevealHeading,
        typedRevealPick(2, 3, 24),
        typedRevealSkip,
      ]),
    )
    box.unmount()
  })

  it('shows the Round once it appears, once only', async () => {
    const box = await typedReveal()
    vi.advanceTimersByTime(revealMs)
    await waitFor(() => expect(box.onShown).toHaveBeenCalledTimes(1))
    vi.advanceTimersByTime(10 * revealMs)
    await yieldMacrotask()
    expect(box.onShown).toHaveBeenCalledTimes(1)
    box.unmount()
  })

  it('keeps the pause it is given', async () => {
    const box = await typedReveal({ revealMs: 2000 })
    vi.advanceTimersByTime(1999)
    await yieldMacrotask()
    expect(box.onShown).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(box.onShown).toHaveBeenCalledTimes(1))
    box.unmount()
  })
})

describe('Space', () => {
  it('skips the rest before the Pick appears', async () => {
    const box = await typedReveal()
    box.stdin.write(SPACE)
    await waitFor(() => expect(box.onSkip).toHaveBeenCalledTimes(1))
    expect(box.onShown).not.toHaveBeenCalled()
    box.unmount()
  })

  it('is the only key it takes: Escape and Ctrl+C are the screen’s', async () => {
    const box = await typedReveal()
    box.stdin.write(CTRL_C)
    await yieldMacrotask()
    box.stdin.write(ESCAPE)
    await yieldMacrotask()
    box.stdin.write('q')
    await yieldMacrotask()
    expect(box.onSkip).not.toHaveBeenCalled()
    box.unmount()
  })
})

describe('while a confirmation is open', () => {
  it('stops the pause and hears nothing', async () => {
    const box = await typedReveal()
    box.rerender({ active: false })
    await yieldMacrotask()
    vi.advanceTimersByTime(10 * revealMs)
    box.stdin.write(SPACE)
    await yieldMacrotask()
    expect(box.onShown).not.toHaveBeenCalled()
    expect(box.onSkip).not.toHaveBeenCalled()
    expect(box.plain()).not.toContain('Pick')
    box.unmount()
  })

  it('starts the pause again in full once the confirmation closes', async () => {
    const box = await typedReveal()
    vi.advanceTimersByTime(300)
    await yieldMacrotask()
    box.rerender({ active: false })
    await yieldMacrotask()
    box.rerender({ active: true })
    await yieldMacrotask()
    vi.advanceTimersByTime(revealMs - 1)
    await yieldMacrotask()
    expect(box.onShown).not.toHaveBeenCalled()
    expect(box.plain()).not.toContain('Pick')
    vi.advanceTimersByTime(1)
    await waitFor(() => {
      expect(box.onShown).toHaveBeenCalledTimes(1)
      expect(box.plain()).toContain(typedRevealPick(2, 3, 24))
    })
    box.unmount()
  })
})
