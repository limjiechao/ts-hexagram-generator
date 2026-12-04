import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { lineValueOf } from '@hexagram/oracle/line-value'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { consultationKeptLine } from '#src/commands/plain-casting-wording.js'
import { paletteFor } from '#src/readout/palette.js'
import { defaultPhysicalPace } from '#src/viewer/playback-pace.js'
import {
  abandonCasting,
  countPrompts,
  countRange,
  missingStalksValue,
  physicalKeyHints,
  progressLine,
  roundResolvedLines,
  stripText,
  transcriptionTitle,
  type StripState,
} from '#src/viewer/viewer-wording.js'

import { colourParameters, plainFrame } from '../support/ink-terminal.js'
import { waitFor, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  ARROW_UP,
  BACKSPACE,
  CTRL_C,
  ENTER,
  ESCAPE,
  TAB,
} from '../support/keystrokes.js'
import {
  physicalConsultation,
  xZhiXCounts,
  type TypedCounts,
} from '../support/physical-casting.js'
import {
  beginTranscribing,
  fakePhysicalSteps,
  formsReady,
  mountPhysicalViewer,
  physicalConfirmationShown,
  typeCounts,
  unmountAllPhysical,
  type MountedPhysicalViewer,
} from '../support/physical-viewer-mount.js'
import {
  awaitingAfter,
  xZhiXAfter,
  xZhiXPicks,
} from '../support/virtual-casting.js'
import { xZhiX } from '../support/x-zhi-x-cast.js'

// `hexagram-manual`'s Viewer (CLI manual, sections 6.1, 6.5, 7 and 8): the
// Query box as `hexagram-random`'s, then the eighteen Transcriptions the
// user types on the locked Casting tab, the strip naming the first failing
// check in ADR-0011's order (`complete`, `remainders`, `set-aside`,
// `conservation`) and the `MISSING STALKS` gauge, each marked in both
// colour modes; each Round committed on Enter fills its Round in the
// ledger and the progress line, and is shown resolved for
// `--manual-reveal-ms` or until a second Enter; one build of the Cast
// Consultation at the eighteenth Enter, the Clock read then, before the
// reveal; the Readout, the keep and the confirmations as
// `hexagram-random`'s. Run over fake steps: no port, no Journal, no bin.
// Line Retraction, the help overlay and the short-terminal notice are
// another slice's.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const asQuery = (text: string): Query => {
  if (!isQuery(text)) throw new Error('a blank Query')
  return text
}

const query = asQuery('Will the ford hold?')

/** What a terminal sends for Shift+Tab. */
const SHIFT_TAB = '\u001B[Z'
/** What a terminal sends for Forward-Delete. */
const FORWARD_DELETE = '\u001B[3~'

afterEach(() => {
  vi.useRealTimers()
  unmountAllPhysical()
})

/** Only the timers: `waitFor` reads the real clock for its deadline. */
function fakeTimers(): void {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
}

/**
 * Ink holds a lone Escape for its pending-input flush, a 20 ms timer, to
 * tell it from the start of an escape sequence; under fake timers that
 * timer fires only when advanced. 20 ms is far short of a reveal.
 */
const inkEscapeFlushMs = 20

async function escapeUnderFakeTimers(
  screen: MountedPhysicalViewer,
): Promise<void> {
  screen.stdin.write(ESCAPE)
  await yieldMacrotask()
  vi.advanceTimersByTime(inkEscapeFlushMs)
}

/** A row's cells, without their padding. */
const cellsOf = (row: string): readonly string[] =>
  row.split('│').map((cell) => cell.trim())

/**
 * The 左 Heap cell, the Pick, of the lowest ledger row in view whose
 * Round cell is `round`: Line 1's while the tab follows Line 1.
 */
function lowestPick(plain: string, round = '1'): string | undefined {
  const rows = plain
    .split('\n')
    .map(cellsOf)
    .filter((cells) => cells.length >= 4 && cells[1] === round)
  return rows.at(-1)?.[3]
}

const isRed = (code: number | undefined): boolean => code === 31 || code === 91
const isGreen = (code: number | undefined): boolean =>
  code === 32 || code === 92

/**
 * The foreground colour SGR code in force where `text` starts in a drawn
 * frame, or undefined for none: only the sixteen-colour codes are set, as
 * under `FORCE_COLOR=1`.
 */
function foregroundAt(frame: string, text: string): number | undefined {
  const line = frame.split('\n').find((each) => plainFrame(each).includes(text))
  if (line === undefined) throw new Error(`no row holds ${text}`)
  const start = plainFrame(line).indexOf(text)
  let foreground: number | undefined
  let seen = 0
  // oxlint-disable-next-line no-control-regex
  for (const match of line.matchAll(/\u001B\[([\d;]*)m|[\s\S]/gu)) {
    const parameters = match[1]
    if (parameters !== undefined) {
      for (const part of parameters.split(';')) {
        const code = Number(part)
        if (code === 0 || code === 39) foreground = undefined
        else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97))
          foreground = code
      }
      continue
    }
    if (seen >= start) return foreground
    seen += match[0].length
  }
  return foreground
}

/** How many times `marker` appears in a frame. */
const countOf = (plain: string, marker: string): number =>
  [...plain].filter((character) => character === marker).length

/** The counts of Round 1 at 49 stalks that pass every check: Pick 22. */
const passingFirstRound: TypedCounts = {
  pilesLeft: '5',
  remainderLeft: '2',
  pilesRight: '6',
  remainderRight: '2',
}

/** Waits for a Round's form to be drawn awaiting its counts, nothing typed. */
async function awaitingRound(
  screen: MountedPhysicalViewer,
  line: 1 | 2 | 3 | 4 | 5 | 6,
  round: 1 | 2 | 3,
): Promise<void> {
  await waitFor(() => {
    expect(screen.plain()).toContain(transcriptionTitle(line, round))
    expect(screen.plain()).toContain(stripText({ strip: 'complete' }))
  })
  // Ink binds the newly drawn form's keys in a passive effect.
  await yieldMacrotask()
}

describe('the Viewer as it opens', () => {
  it('is titled for Physical Division', async () => {
    const screen = await mountPhysicalViewer()
    expect(screen.plain()).toContain('Consultation · Physical Division')
  })

  it('shows the Casting tab with every Round to come and the Division Method Physical', async () => {
    const screen = await mountPhysicalViewer()
    expect(screen.plain()).toContain('Division Method: Physical')
    expect(screen.plain()).toMatch(/│\s*·\s*│/u)
  })

  it('begins nothing before Enter', async () => {
    const screen = await mountPhysicalViewer()
    screen.stdin.write('Will')
    await waitFor(() => expect(screen.plain()).toContain('Will'))
    expect(screen.steps.begin).not.toHaveBeenCalled()
  })
})

describe('the Transcription form', () => {
  it('begins once on Enter: Line 1’s first Round awaited, the first count asked, the progress at 0', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    expect(screen.steps.begin).toHaveBeenCalledTimes(1)
    const plain = screen.plain()
    expect(plain).toContain(transcriptionTitle(1, 1))
    expect(plain).toContain(countPrompts.pilesLeft)
    expect(plain).toContain(countRange('pilesLeft', 49))
    expect(plain).toContain(progressLine(0))
    expect(lowestPick(plain)).toBe('·')
  })

  it('shows the Division Method Physical above the followed ledger on ↑', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    // The ledger's head is above Line 6, some thirty rows over Line 1.
    await typeKeys(
      screen,
      Array.from({ length: 40 }, () => ARROW_UP),
    )
    await waitFor(() =>
      expect(screen.plain()).toContain('Division Method: Physical'),
    )
  })

  it('shows its key hints while the user transcribes Line 1’s first Round', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    expect(screen.plain()).toContain(physicalKeyHints.transcribing)
  })
})

/** Begins at `start`, then types `counts`, waiting for `strip` to be named. */
async function typedAt(
  counts: TypedCounts,
  strip: StripState,
  options: { readonly colour?: boolean; readonly start?: number[] } = {},
): Promise<MountedPhysicalViewer> {
  const steps = fakePhysicalSteps(awaitingAfter(options.start ?? []))
  const screen = await mountPhysicalViewer({
    steps,
    colour: options.colour ?? true,
  })
  await beginTranscribing(screen)
  await typeCounts(screen, counts)
  await waitFor(() => {
    stripShown(screen.plain(), stripRowsOf(strip))
  })
  return screen
}

/**
 * The strip's rows as the form wraps them within its last three rows, 95
 * columns inside its border, at a space: a `remainders` strip runs past
 * them, every other strip these rows show fits one.
 */
function stripRowsOf(strip: StripState): readonly string[] {
  const rows = wrappedStripRows(strip)
  // The rows are the ratified wording broken at a space, so a change to the
  // wording fails here rather than at the wrap.
  expect(rows.join(' ')).toBe(stripText(strip))
  return rows
}

function wrappedStripRows(strip: StripState): readonly string[] {
  if (strip.strip !== 'remainders') return [stripText(strip)]
  const { left, right } = strip
  if (left !== undefined && right !== undefined)
    return [
      `✗ The left and right Remainders are ${String(left)} and ${String(right)}, not 1 to 4: a heap that counts off evenly leaves a`,
      'Remainder of 4, never 0.',
    ]
  const [side, remainder] =
    left === undefined ? ['right', right] : ['left', left]
  return [
    `✗ The ${side} Remainder is ${String(remainder)}, not 1 to 4: a heap that counts off evenly leaves a Remainder of 4,`,
    'never 0.',
  ]
}

/**
 * Each of the strip's rows whole on its own row of the frame, in order,
 * with nothing but the border and padding beside it, so none is cut off.
 */
function stripShown(plain: string, rows: readonly string[]): void {
  const lines = plain.split('\n')
  const first = lines.findIndex((line) => line.includes(rows[0] ?? ''))
  expect(first, `no row holds ${rows[0] ?? ''}`).toBeGreaterThanOrEqual(0)
  for (const [index, row] of rows.entries()) {
    const line = lines[first + index] ?? ''
    const at = line.indexOf(row)
    expect(at, `row ${String(index + 1)} of the strip`).toBeGreaterThanOrEqual(
      0,
    )
    expect(line.slice(0, at)).toMatch(/^[^\p{L}\p{N}]*$/u)
    expect(line.slice(at + row.length)).toMatch(/^[^\p{L}\p{N}]*$/u)
  }
}

describe('the strip: the first failing check in ADR-0011’s order', () => {
  const failing: readonly (readonly [
    string,
    TypedCounts,
    StripState,
    number[],
  ])[] = [
    [
      'the left Remainder 0, before the Set-aside and conservation',
      {
        pilesLeft: '5',
        remainderLeft: '0',
        pilesRight: '6',
        remainderRight: '2',
      },
      { strip: 'remainders', left: 0, right: undefined },
      [],
    ],
    [
      'the right Remainder 7',
      {
        pilesLeft: '5',
        remainderLeft: '2',
        pilesRight: '6',
        remainderRight: '7',
      },
      { strip: 'remainders', left: undefined, right: 7 },
      [],
    ],
    [
      'both Remainders, 0 and 5',
      {
        pilesLeft: '5',
        remainderLeft: '0',
        pilesRight: '6',
        remainderRight: '5',
      },
      { strip: 'remainders', left: 0, right: 5 },
      [],
    ],
    [
      'a Set-aside of 7 in Line 1’s first Round, before conservation',
      {
        pilesLeft: '5',
        remainderLeft: '3',
        pilesRight: '5',
        remainderRight: '3',
      },
      {
        strip: 'set-aside',
        remainderLeft: 3,
        remainderRight: 3,
        firstRound: true,
      },
      [],
    ],
    [
      'a Set-aside of 5 in Line 1’s second Round',
      {
        pilesLeft: '5',
        remainderLeft: '2',
        pilesRight: '5',
        remainderRight: '2',
      },
      {
        strip: 'set-aside',
        remainderLeft: 2,
        remainderRight: 2,
        firstRound: false,
      },
      [22],
    ],
    [
      'a Set-aside of 5 in Line 1’s third Round',
      {
        pilesLeft: '4',
        remainderLeft: '2',
        pilesRight: '3',
        remainderRight: '2',
      },
      {
        strip: 'set-aside',
        remainderLeft: 2,
        remainderRight: 2,
        firstRound: false,
      },
      [22, 20],
    ],
    [
      'a Set-aside of 7 in Line 2’s first Round',
      {
        pilesLeft: '5',
        remainderLeft: '3',
        pilesRight: '5',
        remainderRight: '3',
      },
      {
        strip: 'set-aside',
        remainderLeft: 3,
        remainderRight: 3,
        firstRound: true,
      },
      [22, 20, 16],
    ],
  ]

  it.each(failing)(
    'names %s in red, marked with one cross, the gauge unmarked',
    async (_name, counts, strip, start) => {
      const screen = await typedAt(counts, strip, { start })
      for (const row of stripRowsOf(strip))
        expect(isRed(foregroundAt(screen.frame(), row))).toBe(true)
      expect(countOf(screen.plain(), '✗')).toBe(1)
      expect(countOf(screen.plain(), '✓')).toBe(0)
    },
  )

  it('names an over-count as conservation, the gauge going below 0 in red, each marked with a cross', async () => {
    // 4 × 6 + 2 + 4 × 6 + 2 + the Hung Stalk = 53, four past the Round’s 49.
    const strip: StripState = { strip: 'conservation', counted: 53, stalks: 49 }
    const screen = await typedAt(
      {
        pilesLeft: '6',
        remainderLeft: '2',
        pilesRight: '6',
        remainderRight: '2',
      },
      strip,
    )
    expect(stripText(strip)).toBe('✗ The counts make 53 stalks, not 49.')
    expect(missingStalksValue(-4, 'failing')).toBe('-4 ✗')
    expect(screen.plain()).toContain('-4 ✗')
    expect(isRed(foregroundAt(screen.frame(), stripText(strip)))).toBe(true)
    expect(isRed(foregroundAt(screen.frame(), '-4 ✗'))).toBe(true)
    expect(countOf(screen.plain(), '✗')).toBe(2)
  })

  it('names conservation in red, and the gauge counts the missing stalks in red, each marked with a cross', async () => {
    // 4 × 5 + 2 + 4 × 5 + 2 + the Hung Stalk = 45 of the Round’s 49.
    const strip: StripState = { strip: 'conservation', counted: 45, stalks: 49 }
    const screen = await typedAt(
      {
        pilesLeft: '5',
        remainderLeft: '2',
        pilesRight: '5',
        remainderRight: '2',
      },
      strip,
    )
    const gauge = missingStalksValue(4, 'failing')
    expect(screen.plain()).toContain(gauge)
    expect(isRed(foregroundAt(screen.frame(), stripText(strip)))).toBe(true)
    expect(isRed(foregroundAt(screen.frame(), gauge))).toBe(true)
    expect(countOf(screen.plain(), '✗')).toBe(2)
    expect(countOf(screen.plain(), '✓')).toBe(0)
  })

  it('shows the neutral placeholder, unmarked and uncoloured, while a count is missing', async () => {
    const screen = await typedAt(
      {
        pilesLeft: '5',
        remainderLeft: '0',
        pilesRight: '6',
        remainderRight: '',
      },
      { strip: 'complete' },
    )
    const placeholder = stripText({ strip: 'complete' })
    expect(foregroundAt(screen.frame(), placeholder)).toBeUndefined()
    expect(countOf(screen.plain(), '✗')).toBe(0)
    expect(countOf(screen.plain(), '✓')).toBe(0)
  })

  it('shows every check passing in green, the gauge at 0 in green, each marked with a tick', async () => {
    const screen = await typedAt(passingFirstRound, { strip: 'passes' })
    const gauge = missingStalksValue(0, 'passing')
    expect(screen.plain()).toContain(gauge)
    expect(
      isGreen(foregroundAt(screen.frame(), stripText({ strip: 'passes' }))),
    ).toBe(true)
    expect(isGreen(foregroundAt(screen.frame(), gauge))).toBe(true)
    expect(countOf(screen.plain(), '✓')).toBe(2)
    expect(countOf(screen.plain(), '✗')).toBe(0)
  })

  it('names the next check as the counts are corrected, without Enter', async () => {
    const screen = await typedAt(
      {
        pilesLeft: '5',
        remainderLeft: '0',
        pilesRight: '6',
        remainderRight: '2',
      },
      { strip: 'remainders', left: 0, right: undefined },
    )
    // Back to the left Remainder: 1 makes the Set-aside 4, not 5 or 9.
    await typeKeys(screen, [SHIFT_TAB, SHIFT_TAB, BACKSPACE, '1'])
    await waitFor(() => {
      stripShown(
        screen.plain(),
        stripRowsOf({
          strip: 'set-aside',
          remainderLeft: 1,
          remainderRight: 2,
          firstRound: true,
        }),
      )
    })
    // The left Remainder's strip ran onto a second row, now blank.
    expect(screen.plain()).not.toContain('never 0.')
    expect(screen.steps.build).not.toHaveBeenCalled()
    expect(screen.plain()).toContain(progressLine(0))
  })
})

describe('without colour (NO_COLOR)', () => {
  it('marks conservation in the strip and the gauge with a cross, and carries no colour', async () => {
    const strip: StripState = { strip: 'conservation', counted: 45, stalks: 49 }
    const screen = await typedAt(
      {
        pilesLeft: '5',
        remainderLeft: '2',
        pilesRight: '5',
        remainderRight: '2',
      },
      strip,
      { colour: false },
    )
    expect(screen.plain()).toContain(missingStalksValue(4, 'failing'))
    expect(countOf(screen.plain(), '✗')).toBe(2)
    expect(colourParameters(screen.frame())).toEqual([])
  })

  it('marks a failing Remainder with a cross, and carries no colour', async () => {
    const screen = await typedAt(
      {
        pilesLeft: '5',
        remainderLeft: '0',
        pilesRight: '6',
        remainderRight: '2',
      },
      { strip: 'remainders', left: 0, right: undefined },
      { colour: false },
    )
    expect(countOf(screen.plain(), '✗')).toBe(1)
    expect(colourParameters(screen.frame())).toEqual([])
  })

  it('marks every check passing, and the gauge, with a tick, and carries no colour', async () => {
    const screen = await typedAt(
      passingFirstRound,
      { strip: 'passes' },
      { colour: false },
    )
    expect(screen.plain()).toContain(missingStalksValue(0, 'passing'))
    expect(countOf(screen.plain(), '✓')).toBe(2)
    expect(colourParameters(screen.frame())).toEqual([])
  })

  it('marks a resolved Round with a tick, and carries no colour', async () => {
    const screen = await typedAt(
      passingFirstRound,
      { strip: 'passes' },
      { colour: false },
    )
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    const resolved = stripText({
      strip: 'resolved',
      pick: 22,
      next: { stalks: 44 },
    })
    await waitFor(() => expect(screen.plain()).toContain(resolved))
    expect(screen.plain()).toContain(missingStalksValue(0, 'passing'))
    expect(colourParameters(screen.frame())).toEqual([])
  })
})

/** Writes each key alone, as a person types. */
async function typeKeys(
  screen: MountedPhysicalViewer,
  keys: readonly string[],
): Promise<void> {
  for (const key of keys) {
    screen.stdin.write(key)
    await yieldMacrotask()
  }
}

describe('moving between the counts', () => {
  it('asks for the count Tab moves to, with its range', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, [TAB])
    await waitFor(() => {
      expect(screen.plain()).toContain(countPrompts.remainderLeft)
      expect(screen.plain()).toContain(countRange('remainderLeft', 49))
    })
    await typeKeys(screen, [TAB])
    await waitFor(() =>
      expect(screen.plain()).toContain(countPrompts.pilesRight),
    )
    await typeKeys(screen, [TAB])
    await waitFor(() =>
      expect(screen.plain()).toContain(countPrompts.remainderRight),
    )
  })

  it('cycles with Tab from the last count back to the first', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, [TAB, TAB, TAB, TAB])
    await waitFor(() =>
      expect(screen.plain()).toContain(countPrompts.pilesLeft),
    )
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
  })

  it('cycles with Shift+Tab from the first count back to the last', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, [SHIFT_TAB])
    await waitFor(() =>
      expect(screen.plain()).toContain(countPrompts.remainderRight),
    )
    await typeKeys(screen, [
      '2',
      SHIFT_TAB,
      '6',
      SHIFT_TAB,
      '2',
      SHIFT_TAB,
      '5',
    ])
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
  })
})

describe('typing a count', () => {
  const passes = (): string => stripText({ strip: 'passes' })

  it('types a pile count of two digits, as a chunk', async () => {
    // Piles 10 and 0, Remainders 4 and 4: Pick 44 of 49.
    await typedAt(
      {
        pilesLeft: '10',
        remainderLeft: '4',
        pilesRight: '0',
        remainderRight: '4',
      },
      { strip: 'passes' },
    )
  })

  it('types nothing past a pile count’s two digits', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, ['1', '0', '5'])
    await typeCounts(screen, {
      pilesLeft: '',
      remainderLeft: '4',
      pilesRight: '0',
      remainderRight: '4',
    })
    await waitFor(() => expect(screen.plain()).toContain(passes()))
  })

  it('types nothing past a Remainder’s one digit', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, ['5', TAB, '2', '3', TAB, '6', TAB, '2'])
    await waitFor(() => expect(screen.plain()).toContain(passes()))
  })

  it('types nothing for a chunk that is not all digits', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, ['5a', '5 ', '5'])
    await typeCounts(screen, { ...passingFirstRound, pilesLeft: '' })
    await waitFor(() => expect(screen.plain()).toContain(passes()))
  })

  it('types nothing for a key that is no digit', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, ['a', '-', '+', '.', ' ', 'e', '5'])
    await typeCounts(screen, { ...passingFirstRound, pilesLeft: '' })
    await waitFor(() => expect(screen.plain()).toContain(passes()))
  })

  it('types nothing for a digit that is not ASCII', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    // Fullwidth ５ and Arabic-Indic ٥ are digits, but no ASCII digit.
    await typeKeys(screen, ['５', '٥', '5'])
    await typeCounts(screen, { ...passingFirstRound, pilesLeft: '' })
    await waitFor(() => expect(screen.plain()).toContain(passes()))
  })

  it('takes the last digit off on Backspace', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, ['5', '9', BACKSPACE])
    await typeCounts(screen, { ...passingFirstRound, pilesLeft: '' })
    await waitFor(() => expect(screen.plain()).toContain(passes()))
  })

  it('takes the last digit off on Forward-Delete', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeKeys(screen, ['5', '9', FORWARD_DELETE])
    await typeCounts(screen, { ...passingFirstRound, pilesLeft: '' })
    await waitFor(() => expect(screen.plain()).toContain(passes()))
  })

  it('leaves the count empty, and the placeholder shown, when every digit is taken off', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeCounts(screen, passingFirstRound)
    await waitFor(() => expect(screen.plain()).toContain(passes()))
    await typeKeys(screen, [BACKSPACE])
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'complete' })),
    )
  })
})

describe('a refused Enter', () => {
  it('changes nothing: the Round stays awaited, the strip and the counts as they were', async () => {
    const strip: StripState = { strip: 'conservation', counted: 45, stalks: 49 }
    const screen = await typedAt(
      {
        pilesLeft: '5',
        remainderLeft: '2',
        pilesRight: '5',
        remainderRight: '2',
      },
      strip,
    )
    const before = screen.plain()
    screen.stdin.write(ENTER)
    await yieldMacrotask()
    expect(screen.plain()).toBe(before)
    expect(screen.plain()).not.toContain(roundResolvedLines[0])
    expect(screen.plain()).toContain(progressLine(0))
    expect(screen.onRoundReady).toHaveBeenCalledTimes(1)
    expect(screen.steps.build).not.toHaveBeenCalled()
    // The counts stay editable: the right piles corrected to 6 pass.
    await typeKeys(screen, [SHIFT_TAB, BACKSPACE, '6'])
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain(roundResolvedLines[0]))
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain(progressLine(1)))
  })

  it('on an incomplete Transcription changes nothing', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeCounts(screen, { ...passingFirstRound, remainderRight: '' })
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'complete' })),
    )
    const before = screen.plain()
    screen.stdin.write(ENTER)
    await yieldMacrotask()
    expect(screen.plain()).toBe(before)
    expect(screen.onRoundReady).toHaveBeenCalledTimes(1)
  })
})

/** Begins under fake timers and commits Line 1’s first Round: Pick 22. */
async function resolvedFirstRound(
  revealMs = defaultPhysicalPace.revealMs,
  columns = 100,
): Promise<MountedPhysicalViewer> {
  const screen = await mountPhysicalViewer({ pace: { revealMs } }, columns)
  screen.stdin.write(query)
  await waitFor(() => expect(screen.plain()).toContain(query))
  fakeTimers()
  screen.stdin.write(ENTER)
  await formsReady(screen, 1)
  await typeCounts(screen, passingFirstRound)
  await waitFor(() =>
    expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
  )
  screen.stdin.write(ENTER)
  await waitFor(() =>
    expect(screen.plain()).toContain(
      stripText({ strip: 'resolved', pick: 22, next: { stalks: 44 } }),
    ),
  )
  return screen
}

describe('a Round committed', () => {
  it('is shown resolved: the Pick and the next Round’s stalks in green with a tick, the gauge too, the Round not yet in the ledger or the progress', async () => {
    const screen = await resolvedFirstRound()
    const resolved = stripText({
      strip: 'resolved',
      pick: 22,
      next: { stalks: 44 },
    })
    const plain = screen.plain()
    for (const line of roundResolvedLines) expect(plain).toContain(line)
    expect(plain).toContain(transcriptionTitle(1, 1))
    expect(plain).toContain(missingStalksValue(0, 'passing'))
    expect(plain).toContain(progressLine(0))
    expect(lowestPick(plain)).toBe('·')
    expect(isGreen(foregroundAt(screen.frame(), resolved))).toBe(true)
    expect(
      isGreen(foregroundAt(screen.frame(), missingStalksValue(0, 'passing'))),
    ).toBe(true)
  })

  it('shows the resolved key hints while it is shown', async () => {
    const screen = await resolvedFirstRound()
    expect(screen.plain()).toContain(physicalKeyHints.resolved)
    expect(screen.plain()).not.toContain(physicalKeyHints.transcribing)
  })

  it('stays resolved for --manual-reveal-ms, then asks for the next Round, no count typed', async () => {
    const screen = await resolvedFirstRound()
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs - 1)
    await yieldMacrotask()
    expect(screen.plain()).toContain(roundResolvedLines[0])
    expect(screen.plain()).toContain(transcriptionTitle(1, 1))
    vi.advanceTimersByTime(1)
    await awaitingRound(screen, 1, 2)
    expect(screen.plain()).toContain(countPrompts.pilesLeft)
    expect(screen.plain()).toContain(countRange('pilesLeft', 44))
    expect(screen.plain()).toContain(progressLine(1))
    await formsReady(screen, 2)
  })

  it('goes on at a second Enter, before its while is out', async () => {
    const screen = await resolvedFirstRound()
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await awaitingRound(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
  })

  it('commits once when a second Enter comes in the same chunk, read against the Round it opened', async () => {
    const screen = await mountPhysicalViewer({}, 100, 40)
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await formsReady(screen, 1)
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    // The second Enter meets the resolved Round, not the drawn form.
    screen.stdin.write(`${ENTER}${ARROW_UP}${ENTER}`)
    await awaitingRound(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('names the Line Value after a Line’s third Round', async () => {
    const steps = fakePhysicalSteps(xZhiXAfter(2))
    const screen = await mountPhysicalViewer({ steps })
    await beginTranscribing(screen)
    expect(screen.plain()).toContain(transcriptionTitle(1, 3))
    await typeCounts(screen, xZhiXCounts(3))
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.plain()).toContain(
        stripText({
          strip: 'resolved',
          pick: xZhiXPicks[2] ?? 0,
          next: { lineValue: lineValueOf(xZhiX.casting.rounds[0]) },
        }),
      ),
    )
  })
})

describe('quitting while a Round is shown resolved (CLI manual, section 6.1)', () => {
  it('asks to abandon the Casting, the Round shown not yet counted', async () => {
    const screen = await resolvedFirstRound()
    await escapeUnderFakeTimers(screen)
    await physicalConfirmationShown(screen, abandonCasting.title)
    expect(screen.plain()).toContain(progressLine(0))
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('abandons on Y, building and keeping nothing', async () => {
    const screen = await resolvedFirstRound()
    await escapeUnderFakeTimers(screen)
    await physicalConfirmationShown(screen, abandonCasting.title)
    screen.stdin.write('y')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'abandoned',
        by: 'escape',
      }),
    )
    expect(screen.steps.build).not.toHaveBeenCalled()
    expect(screen.steps.keep).not.toHaveBeenCalled()
  })

  it('on N shows the Round resolved again for its whole while before the next Round', async () => {
    const screen = await resolvedFirstRound()
    vi.advanceTimersByTime(1500)
    await yieldMacrotask()
    await escapeUnderFakeTimers(screen)
    await physicalConfirmationShown(screen, abandonCasting.title)
    vi.advanceTimersByTime(5 * defaultPhysicalPace.revealMs)
    await yieldMacrotask()
    screen.stdin.write('n')
    await waitFor(() => {
      expect(screen.plain()).not.toContain(abandonCasting.title)
      expect(screen.plain()).toContain(roundResolvedLines[0])
    })
    await yieldMacrotask()
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs - 1)
    await yieldMacrotask()
    expect(screen.plain()).toContain(roundResolvedLines[0])
    expect(screen.plain()).toContain(transcriptionTitle(1, 1))
    vi.advanceTimersByTime(1)
    await awaitingRound(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
  })

  it('asks the same on a SIGINT from outside the terminal', async () => {
    const screen = await resolvedFirstRound()
    screen.interrupt()
    await physicalConfirmationShown(screen, abandonCasting.title)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })
})

describe('quitting at Line 1’s first Round, nothing typed', () => {
  it.each([
    [
      'Escape',
      (screen: MountedPhysicalViewer) => screen.stdin.write(ESCAPE),
      'escape',
    ],
    [
      'Ctrl+C',
      (screen: MountedPhysicalViewer) => screen.stdin.write(CTRL_C),
      'interrupt',
    ],
    [
      'a SIGINT',
      (screen: MountedPhysicalViewer) => screen.interrupt(),
      'interrupt',
    ],
  ] as const)(
    '%s asks to abandon the Casting; Y abandons, keeping nothing',
    async (_name, quit, by) => {
      const screen = await mountPhysicalViewer()
      await beginTranscribing(screen)
      quit(screen)
      await physicalConfirmationShown(screen, abandonCasting.title)
      expect(screen.onEnd).not.toHaveBeenCalled()
      screen.stdin.write('y')
      await waitFor(() =>
        expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
          ending: 'abandoned',
          by,
        }),
      )
      expect(screen.steps.build).not.toHaveBeenCalled()
      expect(screen.steps.keep).not.toHaveBeenCalled()
    },
  )

  it('N goes back to the form, which still takes the counts', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    screen.stdin.write(ESCAPE)
    await physicalConfirmationShown(screen, abandonCasting.title)
    screen.stdin.write('n')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(abandonCasting.title),
    )
    expect(screen.plain()).toContain(stripText({ strip: 'complete' }))
    await yieldMacrotask()
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
  })

  it('keeps the counts typed when cancelled mid-Round', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    screen.stdin.write(CTRL_C)
    await physicalConfirmationShown(screen, abandonCasting.title)
    screen.stdin.write('n')
    await waitFor(() => {
      expect(screen.plain()).not.toContain(abandonCasting.title)
      expect(screen.plain()).toContain(stripText({ strip: 'passes' }))
    })
  })
})

describe('an Enter that arrives as a confirmation opens', () => {
  it('commits nothing; after N, Enter commits the Round once', async () => {
    const screen = await mountPhysicalViewer()
    await beginTranscribing(screen)
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    // No re-render between the two: the Enter meets a confirmation opening.
    screen.interrupt()
    screen.stdin.write(ENTER)
    await physicalConfirmationShown(screen, abandonCasting.title)
    await yieldMacrotask()
    expect(screen.plain()).toContain(progressLine(0))
    screen.stdin.write('n')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(abandonCasting.title),
    )
    expect(screen.plain()).toContain(progressLine(0))
    expect(screen.plain()).not.toContain(roundResolvedLines[0])
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain(roundResolvedLines[0]))
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain(progressLine(1)))
  })

  it('at the eighteenth Round builds nothing; after N, Enter builds once, then the Readout', async () => {
    const steps = fakePhysicalSteps(xZhiXAfter(17))
    const screen = await mountPhysicalViewer({ steps, pace: { revealMs: 0 } })
    await beginTranscribing(screen)
    await typeCounts(screen, xZhiXCounts(18))
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    screen.interrupt()
    screen.stdin.write(ENTER)
    await physicalConfirmationShown(screen, abandonCasting.title)
    await yieldMacrotask(200)
    expect(steps.build).not.toHaveBeenCalled()
    expect(steps.readout).not.toHaveBeenCalled()
    screen.stdin.write('n')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(abandonCasting.title),
    )
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(steps.readout).toHaveBeenCalledTimes(1))
    expect(steps.build).toHaveBeenCalledExactlyOnceWith(query, xZhiX.casting)
  })
})

describe('the eighteenth Round', () => {
  it('reads the Clock once at its Enter, before the reveal, and builds the Readout once the reveal is out', async () => {
    const steps = fakePhysicalSteps(xZhiXAfter(17))
    const screen = await mountPhysicalViewer({ steps })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    fakeTimers()
    screen.stdin.write(ENTER)
    await formsReady(screen, 1)
    expect(screen.plain()).toContain(transcriptionTitle(6, 3))
    expect(screen.plain()).toContain(progressLine(17))
    await typeCounts(screen, xZhiXCounts(18))
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    screen.stdin.write(ENTER)
    await waitFor(() => expect(steps.build).toHaveBeenCalledTimes(1))
    expect(steps.build).toHaveBeenCalledWith(query, xZhiX.casting)
    await waitFor(() => {
      expect(screen.plain()).toContain(
        stripText({
          strip: 'resolved',
          pick: xZhiXPicks[17] ?? 0,
          next: { lineValue: lineValueOf(xZhiX.casting.rounds[5]) },
        }),
      )
      expect(screen.plain()).toContain(progressLine(17))
    })
    expect(steps.readout).not.toHaveBeenCalled()
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs)
    await waitFor(() => expect(steps.keep).toHaveBeenCalledTimes(1))
    expect(steps.readout).toHaveBeenCalledTimes(1)
    expect(steps.build).toHaveBeenCalledTimes(1)
  })

  it('keeps the Cast Consultation built, with Division Method Physical', async () => {
    const steps = fakePhysicalSteps(xZhiXAfter(17))
    const screen = await mountPhysicalViewer({ steps, pace: { revealMs: 0 } })
    await beginTranscribing(screen)
    await typeCounts(screen, xZhiXCounts(18))
    screen.stdin.write(ENTER)
    await waitFor(() => expect(steps.keep).toHaveBeenCalledTimes(1))
    expect(steps.readout).toHaveBeenCalledWith(physicalConsultation(query))
    expect(steps.keep).toHaveBeenCalledWith(physicalConsultation(query))
    expect(steps.keep.mock.calls[0]?.[0]?.divisionMethod).toBe('physical')
  })
})

describe('every Transcription, each resolved Round shown for no time', () => {
  it('commits eighteen Rounds, builds once after the last, keeps, and quits naming the file', async () => {
    const screen = await mountPhysicalViewer({ pace: { revealMs: 0 } })
    await beginTranscribing(screen)
    for (let taken = 1; taken <= 18; taken += 1) {
      const line = ([1, 2, 3, 4, 5, 6] as const)[Math.floor((taken - 1) / 3)]
      const round = ([1, 2, 3] as const)[(taken - 1) % 3]
      if (line === undefined || round === undefined) throw new Error('no Round')
      await awaitingRound(screen, line, round)
      expect(screen.steps.build).not.toHaveBeenCalled()
      await typeCounts(screen, xZhiXCounts(taken))
      await waitFor(() =>
        expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
      )
      screen.stdin.write(ENTER)
    }
    await waitFor(() =>
      expect(screen.plain()).toContain(
        consultationKeptLine('journal/a.md', paletteFor(false)),
      ),
    )
    expect(screen.steps.build).toHaveBeenCalledExactlyOnceWith(
      query,
      xZhiX.casting,
    )
    expect(screen.steps.keep).toHaveBeenCalledExactlyOnceWith(
      physicalConsultation(query),
    )
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'quit once kept',
        file: 'journal/a.md',
        by: 'escape',
      }),
    )
  }, 30_000)
})

describe('the screen’s keys while a Round is shown resolved', () => {
  it('↑ scrolls the ledger and > pans the form on a narrow terminal, the Round staying resolved and its while running on', async () => {
    const screen = await resolvedFirstRound(defaultPhysicalPace.revealMs, 80)
    // Half the while passes before the keys, so a timer they restarted
    // would still have a whole while to run when the first half is out.
    const half = Math.floor(defaultPhysicalPace.revealMs / 2)
    vi.advanceTimersByTime(half)
    // Ink binds the newly drawn stage's keys in a passive effect.
    await yieldMacrotask()
    expect(screen.plain()).toContain(roundResolvedLines[0])
    const resolvedAt = screen.plain()
    screen.stdin.write(ARROW_UP)
    await waitFor(() => expect(screen.plain()).not.toBe(resolvedAt))
    expect(screen.plain()).toContain(roundResolvedLines[0])
    const scrolled = screen.plain()
    await yieldMacrotask()
    screen.stdin.write('>')
    await waitFor(() => expect(screen.plain()).not.toBe(scrolled))
    expect(screen.plain()).toContain(roundResolvedLines[0])
    expect(screen.plain()).toContain(progressLine(0))
    // The keys restart nothing: the rest of the while brings the next Round.
    const rest = defaultPhysicalPace.revealMs - half
    vi.advanceTimersByTime(rest - 1)
    await yieldMacrotask()
    expect(screen.plain()).toContain(roundResolvedLines[0])
    vi.advanceTimersByTime(1)
    await awaitingRound(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
  })
})

describe('the screen’s keys while the user transcribes', () => {
  it('↑ and ↓ scroll the ledger, the counts kept', async () => {
    const screen = await mountPhysicalViewer({}, 100, 40)
    await beginTranscribing(screen)
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    const following = screen.plain()
    screen.stdin.write(ARROW_UP)
    await waitFor(() => expect(screen.plain()).not.toBe(following))
    expect(screen.plain()).toContain(stripText({ strip: 'passes' }))
    expect(screen.plain()).toContain(countPrompts.remainderRight)
    await yieldMacrotask()
    screen.stdin.write(ARROW_DOWN)
    await waitFor(() => expect(screen.plain()).toBe(following))
  })

  it('> and < pan the form on a terminal narrower than it, the counts kept', async () => {
    const screen = await mountPhysicalViewer({}, 80, 40)
    await beginTranscribing(screen)
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(missingStalksValue(0, 'passing')),
    )
    const unpanned = screen.plain()
    screen.stdin.write('>')
    await waitFor(() => expect(screen.plain()).not.toBe(unpanned))
    await yieldMacrotask()
    screen.stdin.write('<')
    await waitFor(() => expect(screen.plain()).toBe(unpanned))
  })
})

describe('a build that fails', () => {
  it.each(['the Clock cannot be read', 'the Random Source failed'] as const)(
    'ends with its failure (%s), nothing read out or kept',
    async (failure) => {
      const steps = fakePhysicalSteps(xZhiXAfter(17))
      steps.build.mockImplementation(() => ({ outcome: 'failed', failure }))
      const screen = await mountPhysicalViewer({ steps, pace: { revealMs: 0 } })
      await beginTranscribing(screen)
      await typeCounts(screen, xZhiXCounts(18))
      screen.stdin.write(ENTER)
      await waitFor(() =>
        expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
          ending: 'cast failed',
          failure,
        }),
      )
      await yieldMacrotask()
      expect(steps.build).toHaveBeenCalledTimes(1)
      expect(steps.readout).not.toHaveBeenCalled()
      expect(steps.keep).not.toHaveBeenCalled()
    },
  )
})

describe('an error that is no port’s failure, while the user transcribes', () => {
  const thrown = new Error('bug')

  it('ends with it when the Casting is begun', async () => {
    const steps = fakePhysicalSteps()
    steps.begin.mockImplementation(() => {
      throw thrown
    })
    const screen = await mountPhysicalViewer({ steps })
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'threw',
        error: thrown,
      }),
    )
  })

  it('ends with it when a Transcription is checked, keeping nothing', async () => {
    const steps = fakePhysicalSteps()
    steps.transcribe.mockImplementation(() => {
      throw thrown
    })
    const screen = await mountPhysicalViewer({ steps })
    await beginTranscribing(screen)
    await typeCounts(screen, passingFirstRound)
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'threw',
        error: thrown,
      }),
    )
    expect(steps.keep).not.toHaveBeenCalled()
  })

  it('ends with it once when only the check at Enter throws, the form drawn without it, keeping nothing', async () => {
    const steps = fakePhysicalSteps()
    const checks = steps.transcribe.getMockImplementation()
    if (checks === undefined) throw new Error('no transcribe')
    let atEnter = false
    steps.transcribe.mockImplementation((casting, transcription) => {
      if (atEnter) throw thrown
      return checks(casting, transcription)
    })
    const screen = await mountPhysicalViewer({ steps })
    await beginTranscribing(screen)
    await typeCounts(screen, passingFirstRound)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    atEnter = true
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'threw',
        error: thrown,
      }),
    )
    await yieldMacrotask(200)
    expect(screen.onEnd).toHaveBeenCalledTimes(1)
    expect(steps.build).not.toHaveBeenCalled()
    expect(steps.keep).not.toHaveBeenCalled()
  })

  it('ends with it when the Cast Consultation is built, keeping nothing', async () => {
    const steps = fakePhysicalSteps(xZhiXAfter(17))
    steps.build.mockImplementation(() => {
      throw thrown
    })
    const screen = await mountPhysicalViewer({ steps, pace: { revealMs: 0 } })
    await beginTranscribing(screen)
    await typeCounts(screen, xZhiXCounts(18))
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'threw',
        error: thrown,
      }),
    )
    expect(steps.keep).not.toHaveBeenCalled()
  })
})
