import { describe, expect, it } from 'vitest'

import {
  defaultPace,
  defaultVirtualPace,
  sliderStepMs,
  timerSafeVirtualPace,
} from '#src/viewer/playback-pace.js'

// The pace Automatic Division plays back at (CLI manual, sections 7 and
// 8). Ported from today's `deriveTickMs` rows, whose `max` with a minimum
// of 1 is the count of valid Picks here.

describe('the default pace', () => {
  it('is the manual’s: a 1.8 s sweep, 1.5 s of bounce, 0.7 s typed, 0.5 s held', () => {
    expect(defaultPace).toEqual({
      sliderSweepMs: 1800,
      castBounceMs: 1500,
      castRevealMs: 700,
      settledHoldMs: 500,
    })
  })
})

describe('one step of the slider', () => {
  it('divides the sweep by the valid Picks less one, rounded', () => {
    // The first Round: 47 valid Picks, 46 steps; 3000 ÷ 46 ≈ 65.2.
    expect(sliderStepMs(3000, 47)).toBe(65)
    // Today's row: 48 cells, 47 steps; 3000 ÷ 47 ≈ 63.8.
    expect(sliderStepMs(3000, 48)).toBe(64)
    // 31 valid Picks, 30 steps; 3000 ÷ 30 = 100.
    expect(sliderStepMs(3000, 31)).toBe(100)
    expect(sliderStepMs(2000, 21)).toBe(100)
  })

  it('takes about 39 ms across the first Round at the default sweep', () => {
    expect(sliderStepMs(defaultPace.sliderSweepMs, 47)).toBe(39)
  })

  it('rounds a half step up', () => {
    // 101 ÷ 2 = 50.5.
    expect(sliderStepMs(101, 3)).toBe(51)
  })

  it('holds a step at 30 ms at the least', () => {
    expect(sliderStepMs(100, 47)).toBe(30)
    expect(sliderStepMs(1, 47)).toBe(30)
  })

  it('holds a step at 250 ms at the most', () => {
    expect(sliderStepMs(60_000, 47)).toBe(250)
    expect(sliderStepMs(1800, 2)).toBe(250)
  })

  it('holds a sweep past any double, which parses as Infinity, at 250 ms', () => {
    expect(sliderStepMs(Number('9'.repeat(309)), 47)).toBe(250)
    expect(sliderStepMs(Infinity, 2)).toBe(250)
  })

  it('keeps a step that is exactly at either bound', () => {
    expect(sliderStepMs(30 * 46, 47)).toBe(30)
    expect(sliderStepMs(250 * 46, 47)).toBe(250)
  })

  it('keeps every step within its bounds over every Round a Casting can hold', () => {
    // A Round holds 49, 44 or 40, or 40 down to 32, stalks; its valid Picks
    // are its stalks less two.
    for (let validPicks = 30; validPicks <= 47; validPicks += 1)
      for (const sweepMs of [1, 100, 1800, 5000, 60_000]) {
        const step = sliderStepMs(sweepMs, validPicks)
        expect(Number.isInteger(step)).toBe(true)
        expect(step).toBeGreaterThanOrEqual(30)
        expect(step).toBeLessThanOrEqual(250)
      }
  })
})

describe('the Virtual pace', () => {
  it('is the manual’s by default: a 1.8 s sweep, each Pick shown for 1 s', () => {
    expect(defaultVirtualPace).toEqual({
      sliderSweepMs: 1800,
      pickShownMs: 1000,
    })
  })

  it('keeps every time a timer can wait as it is', () => {
    expect(timerSafeVirtualPace({ sliderSweepMs: 1, pickShownMs: 0 })).toEqual({
      sliderSweepMs: 1,
      pickShownMs: 0,
    })
    expect(
      timerSafeVirtualPace({
        sliderSweepMs: 2_147_483_647,
        pickShownMs: 2_147_483_647,
      }),
    ).toEqual({ sliderSweepMs: 2_147_483_647, pickShownMs: 2_147_483_647 })
  })

  it('holds a time past the longest delay Node’s timers keep to that delay', () => {
    expect(
      timerSafeVirtualPace({
        sliderSweepMs: 2_147_483_648,
        pickShownMs: Number.MAX_VALUE,
      }),
    ).toEqual({ sliderSweepMs: 2_147_483_647, pickShownMs: 2_147_483_647 })
  })
})
