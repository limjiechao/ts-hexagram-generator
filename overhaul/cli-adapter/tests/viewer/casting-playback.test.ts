import type { CompleteCasting } from '@hexagram/oracle/casting'
import { describe, expect, it } from 'vitest'

import {
  castingPlaybackSection,
  playbackFollowRow,
  virtualDividingSection,
} from '#src/readout/casting-playback.js'
import { paletteFor } from '#src/readout/palette.js'
import { textWidth } from '#src/readout/text-width.js'

import { plainFrame } from '../support/ink-terminal.js'
import { inkSectionsFixture, readoutCases } from '../support/readout-cases.js'
import { xZhiXAfter } from '../support/virtual-casting.js'

// The Casting tab while Automatic Division plays back (CLI manual, section
// 6.3): every ledger row from the start, a Round to come holding `·`,
// each Round filled as it is shown, Line 1's first Round first. Its title, headings and column widths are the finished Readout's,
// so nothing moves when the Readout replaces it: each row is checked
// against the approved Ink fixture's (ADR-0013). Ported from today's
// partial-casting ledger (`buildPartialCastingSections`).

const colour = paletteFor(true)
const noColour = paletteFor(false)

interface CastCase {
  readonly casting: CompleteCasting
  /** The finished Casting tab, from the approved fixture. */
  readonly finished: string
}

function castCase(name: string): CastCase {
  const found = readoutCases.find((each) => each.name === name)
  if (found?.consultation.origin !== 'cast')
    throw new Error(`${name} is no Cast Consultation`)
  return {
    casting: found.consultation.casting,
    finished: inkSectionsFixture(`ink-${name}.json`).casting,
  }
}

// X之X is cast with Automatic Division; the other two name another
// Division Method on their finished tab.
const automatic = castCase('cast-x-zhi-x')
const castCases: readonly (readonly [string, CastCase])[] = [
  ['X之X', automatic],
  ['乾 all moving', castCase('cast-all-moving')],
  ['井之既濟', castCase('cast-several-moving')],
]

/**
 * The rows above the first Round: the title, a blank row, the Division
 * Method line, a blank row, the banner, two heading rows and the rule.
 */
const headRows = 8
const divisionMethodRow = 2

const lines = (text: string): readonly string[] => text.split('\n')

const isRule = (row: string): boolean => plainFrame(row).includes('┼')

/**
 * The text row of a Round, 0 being Line 1's first: the ledger runs from
 * Line 6's third Round down to Line 1's first, a rule after each Line's
 * first Round but the last.
 */
function textRowOf(roundIndex: number): number {
  const line = Math.floor(roundIndex / 3) + 1
  const round = (roundIndex % 3) + 1
  const lineFromTop = 6 - line
  return headRows + lineFromTop * 4 + (3 - round)
}

/** A row's twelve cells, without their padding. */
const cellsOf = (row: string): readonly string[] =>
  plainFrame(row)
    .split('│')
    .map((cell) => cell.trim())

/** Every cell from Stalks to Tally: the ten a Round to come shows `·` in. */
const roundCells = (row: string): readonly string[] => cellsOf(row).slice(2)

describe('the Casting tab with every Round shown', () => {
  it('is the finished Readout’s Casting tab, byte for byte', () => {
    expect(castingPlaybackSection(automatic.casting, 18, colour)).toBe(
      automatic.finished,
    )
  })

  it('without colour is the finished tab with its escape codes removed', () => {
    expect(castingPlaybackSection(automatic.casting, 18, noColour)).toBe(
      plainFrame(automatic.finished),
    )
  })

  it.each(castCases)(
    '%s: every row but the Division Method line is the finished tab’s',
    (_name, { casting, finished }) => {
      const shown = lines(castingPlaybackSection(casting, 18, colour))
      const expected = lines(finished)
      expect(shown).toHaveLength(expected.length)
      for (const [index, row] of shown.entries())
        if (index !== divisionMethodRow) expect(row).toBe(expected[index])
    },
  )

  it.each(castCases)(
    '%s: names the Division Method Automatic, the only one it plays back',
    (_name, { casting }) => {
      const shown = lines(castingPlaybackSection(casting, 18, noColour))
      expect(shown[divisionMethodRow]).toBe('Division Method: Automatic')
    },
  )
})

describe('the Casting tab before any Round is shown', () => {
  const opening = (): readonly string[] =>
    lines(castingPlaybackSection(undefined, 0, colour))
  const finished = lines(automatic.finished)

  it('holds every row of the ledger from the start', () => {
    expect(opening()).toHaveLength(finished.length)
  })

  it('keeps the finished title, Division Method line, banner and headings', () => {
    expect(opening().slice(0, headRows)).toEqual(finished.slice(0, headRows))
  })

  it('reads Division Method Automatic before there is a Casting', () => {
    expect(
      lines(castingPlaybackSection(undefined, 0, noColour))[divisionMethodRow],
    ).toBe('Division Method: Automatic')
  })

  it('shows `·` in every Round’s cells, Stalks to Tally', () => {
    for (let index = 0; index < 18; index += 1)
      expect(roundCells(opening()[textRowOf(index)] ?? '')).toEqual(
        Array.from({ length: 10 }, () => '·'),
      )
  })

  it('keeps each Round’s Line and Round cells as the finished row has them', () => {
    for (let index = 0; index < 18; index += 1) {
      const row = textRowOf(index)
      expect(cellsOf(opening()[row] ?? '').slice(0, 2)).toEqual(
        cellsOf(finished[row] ?? '').slice(0, 2),
      )
    }
  })

  it('keeps every row as wide as the finished row, so nothing moves', () => {
    for (const [index, row] of opening().entries())
      expect(textWidth(plainFrame(row))).toBe(
        textWidth(plainFrame(finished[index] ?? '')),
      )
  })

  it('keeps the rule after each Line’s first Round but the last', () => {
    for (const [index, row] of finished.entries())
      if (index >= headRows && isRule(row)) expect(opening()[index]).toBe(row)
  })

  it('is the same with a Casting cast but none of its Rounds shown', () => {
    expect(castingPlaybackSection(automatic.casting, 0, colour)).toBe(
      castingPlaybackSection(undefined, 0, colour),
    )
  })

  it('without colour holds no escape code', () => {
    expect(castingPlaybackSection(undefined, 0, noColour)).toBe(
      plainFrame(castingPlaybackSection(undefined, 0, colour)),
    )
  })
})

describe('the Casting tab as the Rounds are shown', () => {
  const finished = lines(automatic.finished)

  it.each(Array.from({ length: 19 }, (_, roundsShown) => roundsShown))(
    'with %i Rounds shown, those Rounds are filled and the rest keep their Line and Round and hold `·`',
    (roundsShown) => {
      const shown = lines(
        castingPlaybackSection(automatic.casting, roundsShown, colour),
      )
      expect(shown).toHaveLength(finished.length)
      expect(shown.slice(0, headRows)).toEqual(finished.slice(0, headRows))
      for (let index = 0; index < 18; index += 1) {
        const row = textRowOf(index)
        if (index < roundsShown) expect(shown[row]).toBe(finished[row])
        else {
          expect(cellsOf(shown[row] ?? '').slice(0, 2)).toEqual(
            cellsOf(finished[row] ?? '').slice(0, 2),
          )
          expect(roundCells(shown[row] ?? '')).toEqual(
            Array.from({ length: 10 }, () => '·'),
          )
        }
      }
    },
  )

  it('fills Line 1 from the bottom of the ledger: its first Round first', () => {
    const one = lines(castingPlaybackSection(automatic.casting, 1, noColour))
    expect(cellsOf(one.at(-1) ?? '')).toEqual([
      '',
      '1',
      '49',
      '1',
      '0',
      '1',
      '48',
      '11',
      '1',
      '3',
      '5',
      '11',
    ])
  })

  it('shows a Line’s Line Value only once its third Round is shown', () => {
    const tallyOfLineOne = (roundsShown: number): string | undefined =>
      cellsOf(
        lines(castingPlaybackSection(automatic.casting, roundsShown, noColour))[
          textRowOf(2)
        ] ?? '',
      )[11]
    expect(tallyOfLineOne(2)).toBe('·')
    expect(tallyOfLineOne(3)).toBe('⇒ 7')
  })

  it('shows the Right Heap with the Hung Stalk in it, as the finished ledger does', () => {
    // Line 1’s first Round: 49 stalks, Pick 1, so the 右 Heap holds 48.
    const one = lines(castingPlaybackSection(automatic.casting, 1, noColour))
    expect(cellsOf(one[textRowOf(0)] ?? '')[6]).toBe('48')
  })
})

describe('the row the Casting tab follows', () => {
  const finished = lines(plainFrame(automatic.finished))

  /** The text row of Line `line`'s first Round, read from the fixture. */
  function firstRoundRow(line: number): number {
    const row = textRowOf((line - 1) * 3)
    expect(cellsOf(finished[row] ?? '')[1]).toBe('1')
    return row
  }

  it('follows Line 1’s first Round before any Line is complete', () => {
    for (const roundsShown of [0, 1, 2])
      expect(playbackFollowRow(roundsShown)).toBe(firstRoundRow(1))
  })

  it('follows the first Round of the last Line completed', () => {
    expect(playbackFollowRow(3)).toBe(firstRoundRow(1))
    expect(playbackFollowRow(5)).toBe(firstRoundRow(1))
    expect(playbackFollowRow(6)).toBe(firstRoundRow(2))
    expect(playbackFollowRow(9)).toBe(firstRoundRow(3))
    expect(playbackFollowRow(14)).toBe(firstRoundRow(4))
    expect(playbackFollowRow(15)).toBe(firstRoundRow(5))
    expect(playbackFollowRow(18)).toBe(firstRoundRow(6))
  })

  it('counts rows from the text’s first, 0 being the title', () => {
    // X之X's finished tab: Line 1's first Round is its last row.
    expect(playbackFollowRow(0)).toBe(finished.length - 1)
    expect(playbackFollowRow(18)).toBe(10)
  })

  it('never follows a row further down as more Rounds are shown', () => {
    for (let roundsShown = 1; roundsShown <= 18; roundsShown += 1)
      expect(playbackFollowRow(roundsShown)).toBeLessThanOrEqual(
        playbackFollowRow(roundsShown - 1),
      )
  })
})

/*
 * The Casting tab while the user makes Virtual Division's Divisions (CLI
 * manual, section 6.4): the same ledger as Automatic Division's playback,
 * Round by Round from Line 1's first, with its Division Method line
 * reading Virtual. Automatic Division's tab after the same Rounds is the
 * standard, since the two show the same knowledge.
 */

/** A Casting tab's text with its Division Method line reading Virtual. */
const readingVirtual = (text: string): string => {
  expect(text).toContain('Division Method: Automatic')
  return text.replace('Division Method: Automatic', 'Division Method: Virtual')
}

describe('the Casting tab while the user divides', () => {
  it('names the Division Method Virtual', () => {
    expect(
      lines(virtualDividingSection(xZhiXAfter(4).casting, noColour))[
        divisionMethodRow
      ],
    ).toBe('Division Method: Virtual')
  })

  it('at the Query box, holds every Round to come and reads Virtual', () => {
    expect(virtualDividingSection(undefined, colour)).toBe(
      readingVirtual(castingPlaybackSection(undefined, 0, colour)),
    )
  })

  it.each(Array.from({ length: 18 }, (_, taken) => taken))(
    'with %i Rounds taken, is Automatic Division’s tab with as many shown, reading Virtual',
    (taken) => {
      expect(virtualDividingSection(xZhiXAfter(taken).casting, colour)).toBe(
        readingVirtual(
          castingPlaybackSection(automatic.casting, taken, colour),
        ),
      )
    },
  )

  it('shows a Line’s Line Value once its third Round is taken, not before', () => {
    const tallyOfLineOne = (taken: number): string | undefined =>
      cellsOf(
        lines(virtualDividingSection(xZhiXAfter(taken).casting, noColour))[
          textRowOf(2)
        ] ?? '',
      )[11]
    expect(tallyOfLineOne(2)).toBe('·')
    expect(tallyOfLineOne(3)).toBe('⇒ 7')
  })

  it('once complete, is the finished tab reading Virtual, byte for byte', () => {
    expect(virtualDividingSection(automatic.casting, colour)).toBe(
      readingVirtual(automatic.finished),
    )
  })

  it('without colour is the coloured tab with its escape codes removed', () => {
    for (const taken of [0, 1, 9, 17])
      expect(virtualDividingSection(xZhiXAfter(taken).casting, noColour)).toBe(
        plainFrame(virtualDividingSection(xZhiXAfter(taken).casting, colour)),
      )
  })
})
