import type { Polarity } from '@hexagram/oracle/figure'
import type { Hexagram } from '@hexagram/oracle/hexagram'
import type { LineValue } from '@hexagram/oracle/line-value'
import { resolve } from '@hexagram/oracle/resolution'
import type { Transformation } from '@hexagram/oracle/transformation'

import { lineGlyph } from '#src/readout/figure-rows.js'

/*
 * Home's banner (CLI manual, section 6.2): a random Hexagram on each
 * opening, its Lines Young. Each cycle is a still half, then a pulsing half
 * in which its Moving Lines show as 6 or 9; the next cycle starts from the
 * Emerging Hexagram. Pure, so `random` and the pace are passed in.
 */

/** A number in `[0, 1)`, as `Math.random` gives. */
export type BannerRandom = () => number

/** How long each half of a cycle lasts, and one beat of the pulse, in milliseconds. */
export interface BannerPace {
  readonly halfMs: number
  readonly beatMs: number
}

/** A cycle's Transformation, its Moving Lines already Old, and the frame within it. */
export interface BannerState {
  readonly cycle: Transformation
  readonly frame: number
}

/** How a drawn row is coloured. */
export type BannerRole = 'static' | 'moving-bright' | 'moving-dim'

/** One drawn row: its Line Value, its glyph and its colour. */
export interface BannerRow {
  readonly value: LineValue
  readonly glyph: string
  readonly role: BannerRole
}

const moveChance = 0.4

/** Frames in each half; at least one, so a tiny pace still cycles. */
const framesPerHalf = ({ halfMs, beatMs }: BannerPace): number =>
  Math.max(1, Math.round(halfMs / beatMs))

const youngOf = (polarity: Polarity): LineValue => (polarity === 'yang' ? 7 : 8)

const youngLines = (hexagram: Hexagram): Transformation => [
  youngOf(hexagram[0]),
  youngOf(hexagram[1]),
  youngOf(hexagram[2]),
  youngOf(hexagram[3]),
  youngOf(hexagram[4]),
  youngOf(hexagram[5]),
]

/**
 * The Young Lines with a fresh plan of Moving Lines made Old: each Line
 * moves at the chance above, and one is forced when none does, so every
 * cycle changes the Hexagram.
 */
function planned(young: Transformation, random: BannerRandom): Transformation {
  const moves = young.map(() => random() < moveChance)
  if (!moves.includes(true)) {
    // Clamped so a draw of exactly 1 still forces Line 6, not no Line.
    moves[Math.min(5, Math.floor(random() * 6))] = true
  }
  const old = (index: 0 | 1 | 2 | 3 | 4 | 5): LineValue => {
    const value = young[index]
    if (moves[index] !== true) return value
    return value === 7 ? 9 : 6
  }
  return [old(0), old(1), old(2), old(3), old(4), old(5)]
}

/** A random Hexagram, its Lines Young, and its first cycle's plan. */
export function bannerOpening(random: BannerRandom): BannerState {
  const draw = (): LineValue => (random() < 0.5 ? 7 : 8)
  const young: Transformation = [draw(), draw(), draw(), draw(), draw(), draw()]
  return { cycle: planned(young, random), frame: 0 }
}

/** One beat on; a cycle's end moves to its Emerging Hexagram with a fresh plan. */
export function nextBannerFrame(
  state: BannerState,
  random: BannerRandom,
  pace: BannerPace,
): BannerState {
  const frame = state.frame + 1
  if (frame < 2 * framesPerHalf(pace)) return { ...state, frame }
  const emerging = youngLines(resolve(state.cycle).emerging.hexagram)
  return { cycle: planned(emerging, random), frame: 0 }
}

/**
 * The cycle's pulsing half, at its first frame: the one frame a banner
 * that does not move shows, so its Moving Lines still read as 6 or 9
 * with their marks (CLI manual, section 6.2).
 */
export const stillBannerFrame = (
  state: BannerState,
  pace: BannerPace,
): BannerState => ({ ...state, frame: framesPerHalf(pace) })

/** The Standing Hexagram, whose name the banner shows through the cycle. */
export const namedHexagram = (state: BannerState): Hexagram =>
  resolve(state.cycle).standing.hexagram

/** The rows to draw, Line 6 at the top. */
export function drawnBanner(
  state: BannerState,
  pace: BannerPace,
): readonly BannerRow[] {
  const half = framesPerHalf(pace)
  const pulsing = state.frame >= half
  const still = youngLines(namedHexagram(state))
  const movingRole: BannerRole =
    (state.frame - half) % 2 === 0 ? 'moving-bright' : 'moving-dim'
  return state.cycle
    .map((old, index): BannerRow => {
      const value = pulsing ? old : (still[index] ?? old)
      const role = value === 6 || value === 9 ? movingRole : 'static'
      return { value, glyph: lineGlyph(value), role }
    })
    .toReversed()
}
