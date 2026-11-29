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

/**
 * The pace of Virtual Division (CLI manual, sections 7 and 8): the user
 * sets the pace of each Division, so only the slider's sweep and the
 * while a Pick is shown are kept, each in milliseconds.
 */
export interface VirtualPace {
  /**
   * One end-to-end sweep of the slider (`--slider-sweep-ms`); each step is
   * `sliderStepMs` of it, as in Automatic Division.
   */
  readonly sliderSweepMs: number
  /**
   * How long the slider shows the heaps of the Pick just made before the
   * next Round awaits; no option sets it, and a test passes 0.
   */
  readonly pickShownMs: number
}

/** The manual's defaults: a 1.8 s sweep, each Pick shown for about 1 s. */
export const defaultVirtualPace: VirtualPace = {
  sliderSweepMs: 1800,
  pickShownMs: 1000,
}

/**
 * The Virtual pace with every time held to the longest delay Node's timers
 * keep, as `timerSafePace` holds the Automatic one, by the same clamp.
 */
export function timerSafeVirtualPace(pace: VirtualPace): VirtualPace {
  return {
    sliderSweepMs: Math.min(pace.sliderSweepMs, longestTimerMs),
    pickShownMs: Math.min(pace.pickShownMs, longestTimerMs),
  }
}

/**
 * The pace of Physical Division (CLI manual, sections 6.5, 7 and 8): the
 * user sets the pace of each Transcription, so only how long a resolved
 * Round stays highlighted is kept, in milliseconds.
 */
export interface PhysicalPace {
  /** `--manual-reveal-ms`; a second `Enter` cuts it short, a test passes 0. */
  readonly revealMs: number
}

/** The manual's default: a resolved Round highlighted for 2.5 s. */
export const defaultPhysicalPace: PhysicalPace = { revealMs: 2500 }

/**
 * The Physical pace with its time held to the longest delay Node's timers
 * keep, by the same clamp as `timerSafePace`.
 */
export function timerSafePhysicalPace(pace: PhysicalPace): PhysicalPace {
  return { revealMs: Math.min(pace.revealMs, longestTimerMs) }
}
