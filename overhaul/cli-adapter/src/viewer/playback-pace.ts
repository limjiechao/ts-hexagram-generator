/*
 * The pace Automatic Division plays back at (CLI manual, sections 7 and 8):
 * set on purpose, a ceremony, never a wait for work.
 */

/** The four times the playback keeps, each in milliseconds. */
export interface PlaybackPace {
  /** One end-to-end sweep of the slider (`--slider-sweep-ms`). */
  readonly sliderSweepMs: number
  /** How long the slider moves before it may settle (`--cast-bounce-ms`). */
  readonly castBounceMs: number
  /** With typed input, the pause before each Pick appears (`--cast-reveal-ms`). */
  readonly castRevealMs: number
  /**
   * How long a settled slider's heaps stay before the next Round, 500 as
   * today; no option sets it, and a test passes 0.
   */
  readonly settledHoldMs: number
}

/** The manual's defaults: about 2 s a Round with the slider, 0.7 s typed. */
export const defaultPace: PlaybackPace = {
  sliderSweepMs: 1800,
  castBounceMs: 1500,
  castRevealMs: 700,
  settledHoldMs: 500,
}

/**
 * The time of one step of the slider across a Round's valid Picks: the
 * sweep divided by the valid Picks less one, rounded, and held between 30
 * and 250 ms (CLI manual, section 7).
 */
export function sliderStepMs(sweepMs: number, validPicks: number): number {
  const steps = Math.max(1, validPicks - 1)
  return Math.min(250, Math.max(30, Math.round(sweepMs / steps)))
}

/** The longest delay Node's timers keep; a longer one fires at once. */
const longestTimerMs = 2_147_483_647

/**
 * The pace with every time held to the longest delay Node's timers keep,
 * so a pace option past it waits as long as a timer can rather than not
 * at all, and a bounce never counts more steps than a number can hold.
 * The options themselves have no upper bound (CLI manual, section 7).
 */
export function timerSafePace(pace: PlaybackPace): PlaybackPace {
  return {
    sliderSweepMs: Math.min(pace.sliderSweepMs, longestTimerMs),
    castBounceMs: Math.min(pace.castBounceMs, longestTimerMs),
    castRevealMs: Math.min(pace.castRevealMs, longestTimerMs),
    settledHoldMs: Math.min(pace.settledHoldMs, longestTimerMs),
  }
}
