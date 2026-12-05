import type { LineValue } from '@hexagram/oracle/line-value'
import { resolve } from '@hexagram/oracle/resolution'
import type { Transformation } from '@hexagram/oracle/transformation'
import { describe, expect, it } from 'vitest'

import { lineGlyph } from '#src/readout/figure-rows.js'
import {
  bannerOpening,
  drawnBanner,
  namedHexagram,
  nextBannerFrame,
} from '#src/viewer/home-banner.js'

// Home's banner as a pure core, with no screen and no timer (CLI manual,
// section 6.2): a random Hexagram on each opening, its Lines Young; each
// cycle a still half, then a pulsing half in which its Moving Lines show
// as 6 or 9 with their marks; the next cycle starts from the Emerging
// Hexagram. `random` is injected, so every frame here is fixed.

type Random = () => number

/** These numbers in order; a draw past the last fails the row. */
function drawing(...numbers: readonly number[]): Random {
  const left = [...numbers]
  return () => {
    const next = left.shift()
    if (next === undefined) throw new Error('random drawn once too often')
    return next
  }
}

/** Draws that give these Line Values, Line Position 1 first: 7 or 8. */
const young = (...values: readonly (7 | 8)[]): readonly number[] =>
  values.map((value) => (value === 7 ? 0.1 : 0.6))

/** Draws for a plan in which only these Line Positions move. */
const moving = (...positions: readonly number[]): readonly number[] =>
  [1, 2, 3, 4, 5, 6].map((position) =>
    positions.includes(position) ? 0.1 : 0.9,
  )

/** Three frames each half. */
const pace = { halfMs: 300, beatMs: 100 }

/** The frame `count` frames after the opening, drawing nothing more. */
function after(
  count: number,
  state: ReturnType<typeof bannerOpening>,
  random: Random = drawing(),
  given: typeof pace = pace,
): ReturnType<typeof bannerOpening> {
  let frame = state
  for (let step = 0; step < count; step += 1) {
    frame = nextBannerFrame(frame, random, given)
  }
  return frame
}

/** A drawn row: its Line Value, its glyph and how it is coloured. */
interface Row {
  readonly value: LineValue
  readonly glyph: string
  readonly role: string
}

/** The drawn rows, Line 6 first. */
const rowsOf = (
  state: ReturnType<typeof bannerOpening>,
  given: typeof pace = pace,
): readonly Row[] => drawnBanner(state, given)

const valuesOf = (
  state: ReturnType<typeof bannerOpening>,
  given: typeof pace = pace,
): readonly LineValue[] => rowsOf(state, given).map((row) => row.value)

const rolesOf = (
  state: ReturnType<typeof bannerOpening>,
  given: typeof pace = pace,
): readonly string[] => rowsOf(state, given).map((row) => row.role)

/** The drawn Line Values as a Transformation, Line Position 1 first. */
function transformationOf(
  state: ReturnType<typeof bannerOpening>,
): Transformation {
  const [sixth, fifth, fourth, third, second, first] = valuesOf(state)
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined ||
    fifth === undefined ||
    sixth === undefined
  ) {
    throw new Error('the banner draws six rows')
  }
  return [first, second, third, fourth, fifth, sixth]
}

describe('the opening', () => {
  it('draws six Young Lines from `random`, Line Position 1 first, and shows Line 6 at the top', () => {
    const opening = bannerOpening(
      drawing(...young(7, 7, 8, 7, 8, 8), ...moving(1)),
    )
    expect(valuesOf(opening)).toEqual([8, 8, 7, 8, 7, 7])
  })

  it('takes a draw under one half as 7 and one half itself as 8', () => {
    const opening = bannerOpening(
      drawing(0.499_999, 0.5, 0, 0.999_999, 0.25, 0.75, ...moving(1)),
    )
    expect(valuesOf(opening)).toEqual([8, 7, 8, 7, 8, 7])
  })

  it('reaches all 64 Hexagrams', () => {
    const seen = new Set<string>()
    for (let number = 0; number < 64; number += 1) {
      const values = [0, 1, 2, 3, 4, 5].map((bit): 7 | 8 =>
        (number >> bit) % 2 === 0 ? 7 : 8,
      )
      const opening = bannerOpening(drawing(...young(...values), ...moving(1)))
      expect(valuesOf(opening)).toEqual(values.toReversed())
      seen.add(valuesOf(opening).join(''))
    }
    expect(seen.size).toBe(64)
  })

  it('draws each row as its Line Value and the glyph the Readout draws, every Line static', () => {
    const opening = bannerOpening(
      drawing(...young(7, 8, 7, 8, 7, 8), ...moving(2, 5)),
    )
    expect(
      rowsOf(opening).map(({ value, glyph, role }) => ({
        value,
        glyph,
        role,
      })),
    ).toEqual(
      ([8, 7, 8, 7, 8, 7] as const).map((value) => ({
        value,
        glyph: lineGlyph(value),
        role: 'static',
      })),
    )
  })
})

describe('the plan of Moving Lines', () => {
  it('is drawn after the six Lines, Line Position 1 first: a Line moves when its draw is under 0.4', () => {
    // Line 1 at 0.39 moves, Line 2 at 0.4 does not; Lines 3 and 6 move.
    const opening = bannerOpening(
      drawing(...young(7, 7, 7, 8, 8, 8), 0.39, 0.4, 0, 0.5, 0.99, 0.2),
    )
    expect(valuesOf(after(3, opening))).toEqual([6, 8, 8, 9, 7, 9])
  })

  it('forces one Line when none moves, at floor(draw × 6) from Line Position 1', () => {
    const forced = (draw: number): readonly LineValue[] =>
      valuesOf(
        after(
          3,
          bannerOpening(drawing(...young(7, 7, 7, 8, 8, 8), ...moving(), draw)),
        ),
      )
    expect(forced(0)).toEqual([8, 8, 8, 7, 7, 9])
    expect(forced(0.5)).toEqual([8, 8, 6, 7, 7, 7])
    expect(forced(0.99)).toEqual([6, 8, 8, 7, 7, 7])
  })

  it('draws no forced Line when one moves', () => {
    // The drawing has no seventh number; a seventh draw would fail.
    const opening = bannerOpening(
      drawing(...young(7, 7, 7, 7, 7, 7), ...moving(6)),
    )
    expect(valuesOf(after(3, opening))).toEqual([9, 7, 7, 7, 7, 7])
  })
})

describe('the still half', () => {
  it('lasts the half over the beat, every frame static and Young', () => {
    const opening = bannerOpening(
      drawing(...young(7, 8, 7, 8, 7, 8), ...moving(1, 4)),
    )
    for (const count of [0, 1, 2]) {
      expect(valuesOf(after(count, opening))).toEqual([8, 7, 8, 7, 8, 7])
      expect(rolesOf(after(count, opening))).toEqual(
        Array.from({ length: 6 }, () => 'static'),
      )
    }
    expect(valuesOf(after(3, opening))).toEqual([8, 7, 6, 7, 8, 9])
  })

  it('rounds the half over the beat: 2160 ms at 108 ms is 20 frames', () => {
    const given = { halfMs: 2160, beatMs: 108 }
    const opening = bannerOpening(
      drawing(...young(7, 7, 7, 7, 7, 7), ...moving(1)),
    )
    expect(valuesOf(after(19, opening, drawing(), given), given)).toEqual([
      7, 7, 7, 7, 7, 7,
    ])
    expect(valuesOf(after(20, opening, drawing(), given), given)).toEqual([
      7, 7, 7, 7, 7, 9,
    ])
  })

  it('rounds a half frame up and down as the nearest whole frame', () => {
    const opening = bannerOpening(
      drawing(...young(7, 7, 7, 7, 7, 7), ...moving(1)),
    )
    const up = { halfMs: 250, beatMs: 100 }
    expect(valuesOf(after(2, opening, drawing(), up), up)[5]).toBe(7)
    expect(valuesOf(after(3, opening, drawing(), up), up)[5]).toBe(9)
    const down = { halfMs: 240, beatMs: 100 }
    expect(valuesOf(after(1, opening, drawing(), down), down)[5]).toBe(7)
    expect(valuesOf(after(2, opening, drawing(), down), down)[5]).toBe(9)
  })

  it('lasts one frame at the least', () => {
    const given = { halfMs: 1, beatMs: 108 }
    const opening = bannerOpening(
      drawing(...young(7, 7, 7, 7, 7, 7), ...moving(1)),
    )
    expect(valuesOf(opening, given)).toEqual([7, 7, 7, 7, 7, 7])
    expect(valuesOf(after(1, opening, drawing(), given), given)).toEqual([
      7, 7, 7, 7, 7, 9,
    ])
    // The cycle ends after two frames: Line 1 has become 8.
    const next = after(2, opening, drawing(...moving(2)), given)
    expect(valuesOf(next, given)).toEqual([7, 7, 7, 7, 7, 8])
  })
})

describe('the pulsing half', () => {
  const opening = (): ReturnType<typeof bannerOpening> =>
    bannerOpening(drawing(...young(7, 8, 8, 7, 7, 8), ...moving(1, 2, 5)))

  it('shows each Moving Line as 9 or 6 with its mark, the Static Lines as they stood', () => {
    expect(
      rowsOf(after(3, opening())).map(({ value, glyph }) => ({
        value,
        glyph,
      })),
    ).toEqual(
      ([8, 9, 7, 8, 6, 9] as const).map((value) => ({
        value,
        glyph: lineGlyph(value),
      })),
    )
  })

  it('lasts as long as the still half, the Line Values unchanged throughout', () => {
    for (const count of [3, 4, 5]) {
      expect(valuesOf(after(count, opening()))).toEqual([8, 9, 7, 8, 6, 9])
    }
  })

  it('beats the Moving Lines bright, dim, bright, starting bright, the Static Lines static', () => {
    const roles = (bright: string): readonly string[] => [
      'static',
      bright,
      'static',
      'static',
      bright,
      bright,
    ]
    expect(rolesOf(after(3, opening()))).toEqual(roles('moving-bright'))
    expect(rolesOf(after(4, opening()))).toEqual(roles('moving-dim'))
    expect(rolesOf(after(5, opening()))).toEqual(roles('moving-bright'))
  })

  it('starts bright again in the next cycle', () => {
    const state = after(
      9,
      bannerOpening(drawing(...young(7, 7, 7, 7, 7, 7), ...moving(1))),
      drawing(...moving(1)),
    )
    expect(rolesOf(state)[5]).toBe('moving-bright')
  })
})

describe('the end of a cycle', () => {
  it('turns each Moving Line into its Changed Line, Young and static, and draws a fresh plan', () => {
    const opening = bannerOpening(
      drawing(...young(7, 8, 8, 7, 7, 8), ...moving(1, 2, 5)),
    )
    // The fresh plan is drawn as the cycle ends, and moves Line 4.
    const random = drawing(...moving(4))
    const next = after(6, opening, random)
    expect(valuesOf(next)).toEqual([8, 8, 7, 8, 7, 8])
    expect(rolesOf(next)).toEqual(Array.from({ length: 6 }, () => 'static'))
    expect(valuesOf(after(3, next))).toEqual([8, 8, 9, 8, 7, 8])
  })

  it('names the Standing Hexagram through both halves, then the Emerging Hexagram', () => {
    const opening = bannerOpening(
      drawing(...young(7, 8, 8, 7, 7, 8), ...moving(1, 2, 5)),
    )
    const cycle = resolve(transformationOf(after(3, opening)))
    for (const count of [0, 3, 5]) {
      expect(namedHexagram(after(count, opening))).toEqual(
        cycle.standing.hexagram,
      )
    }
    const next = after(6, opening, drawing(...moving(4)))
    expect(namedHexagram(next)).toEqual(cycle.emerging.hexagram)
  })

  it('draws nothing from `random` within a cycle', () => {
    const opening = bannerOpening(
      drawing(...young(7, 7, 7, 7, 7, 7), ...moving(3)),
    )
    expect(() => after(5, opening)).not.toThrow()
  })

  it('starts the next cycle from the Emerging Hexagram, cycle after cycle', () => {
    // A fixed run of numbers in [0, 1), the same on every run.
    let seed = 20_261_203
    const random: Random = () => {
      seed = (seed * 48_271) % 2_147_483_647
      return seed / 2_147_483_647
    }
    let state = bannerOpening(random)
    for (let cycle = 0; cycle < 12; cycle += 1) {
      const pulsing = after(3, state, random)
      const emerging = resolve(transformationOf(pulsing)).emerging.hexagram
      expect(
        resolve(transformationOf(pulsing)).movingLines.length,
      ).toBeGreaterThan(0)
      state = after(3, pulsing, random)
      expect(resolve(transformationOf(state)).standing.hexagram).toEqual(
        emerging,
      )
      expect(resolve(transformationOf(state)).movingLines).toEqual([])
    }
  })
})

describe('the frame shown without colour', () => {
  it('is the pulsing half’s first, here with a forced Line: the Moving Line as 9 with its mark', () => {
    const opening = bannerOpening(
      drawing(...young(8, 7, 8, 8, 7, 7), ...moving(), 0.2),
    )
    expect(
      rowsOf(after(3, opening)).map(({ value, glyph }) => ({
        value,
        glyph,
      })),
    ).toEqual(
      ([7, 7, 8, 8, 9, 8] as const).map((value) => ({
        value,
        glyph: lineGlyph(value),
      })),
    )
    expect(rolesOf(after(3, opening))).toEqual([
      'static',
      'static',
      'static',
      'static',
      'moving-bright',
      'static',
    ])
  })
})
