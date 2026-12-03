import type { Clock } from '@hexagram/application/clock'
import { transformationReadoutFor } from '@hexagram/application/consultation-readout'
import type { ConsultationStore } from '@hexagram/application/consultation-store'
import type { RandomSource } from '@hexagram/application/random-source'
import type { ScriptureCatalogue } from '@hexagram/application/scripture-catalogue'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { Text, useInput } from 'ink'
import { render } from 'ink-testing-library'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import * as playgroundCommand from '#src/commands/hexagram-playground.js'
import { playgroundFullScreenRun } from '#src/commands/playground-full-screen.js'
import {
  exploredInkSections,
  type ExploredSections,
} from '#src/readout/ink-sections.js'
import { textWidth } from '#src/readout/text-width.js'
import type {
  PlaygroundEnding,
  PlaygroundSteps,
} from '#src/viewer/playground-flow.js'
import {
  playgroundNote,
  playgroundTitle,
} from '#src/viewer/playground-wording.js'
import { Playground, type PlaygroundProps } from '#src/viewer/playground.js'
import {
  keyHints,
  numberedTabLabel,
  tabLabels,
} from '#src/viewer/viewer-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
  crashViewer,
  deferred,
  expectWrittenBelowTheScreen,
  fullScreenTerminal,
  type Terminal,
} from '../support/full-screen-terminal.js'
import {
  colourParameters,
  fitsTerminal,
  plainFrame,
  renderAt,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  ARROW_LEFT,
  ARROW_RIGHT,
  ARROW_UP,
  BACKSPACE,
  CTRL_C,
  ESCAPE,
  SHIFT_ARROW_DOWN,
  SHIFT_ARROW_LEFT,
  SHIFT_ARROW_RIGHT,
  SHIFT_ARROW_UP,
  SPACE,
  TAB,
} from '../support/keystrokes.js'
import { brokenPipe } from '../support/plain-casting-ports.js'
import {
  lineCell,
  lineRowIn,
  linesPaneLabel,
  linesPaneText,
  paneOf,
  positionLabel,
  readoutPaneLabel,
} from '../support/playground-panes.js'
import { inkSectionsFixture } from '../support/readout-cases.js'

// `hexagram-playground` (CLI manual, sections 5 and 6.6), in three parts.
// First, Ink's own parse of the shifted arrows, which act as the plain
// arrows in both panes. Then the screen, `Playground`, drawn by ink-testing-library
// over invented sections that name the Transformation they stand for,
// and steps the test controls. Then the run, `playgroundFullScreenRun`
// and the command's entry point, driven in process on a recording
// terminal over the bundled Catalogue and ports that fail the row if the
// Store, the Clock, the Random Source or the Journal folder is touched,
// since the Playground keeps nothing. Every key waits for a witness
// (ADR-0012); no bin is run.

// Ink's colour library reads FORCE_COLOR once, when first loaded; the
// package's test script sets it, and this sets it too for a bare `vitest
// run`, so a row without colour proves the colour is left out.
await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const line = (text: string): string => `${text}\n`

/** Every control character but the line feed, C0, DEL and C1. */
// oxlint-disable-next-line no-control-regex
const controlCharacter = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u

const linePositions: readonly LinePosition[] = [1, 2, 3, 4, 5, 6]

const FORWARD_DELETE = '\u001B[3~'
const PAGE_UP = '\u001B[5~'
const PAGE_DOWN = '\u001B[6~'
const HOME = '\u001B[H'
const END = '\u001B[F'

/** Writes each key, a macrotask apart, as a person types them. */
async function press(
  target: { readonly stdin: { readonly write: (data: string) => void } },
  ...keys: readonly string[]
): Promise<void> {
  for (const key of keys) {
    target.stdin.write(key)
    await yieldMacrotask()
  }
}

/**
 * The keys that set the Lines from the opening's six 7s to `values`: the
 * six digits typed from Line 1, each choosing the Line above.
 */
function keysFor(values: Transformation): readonly string[] {
  return values.map(String)
}

// --- Ink's parse of the shifted arrows ------------------------------------

interface Seen {
  readonly up: boolean
  readonly down: boolean
  readonly shift: boolean
}

function KeyProbe(props: {
  readonly seen: Seen[]
  readonly onReady: () => void
}) {
  useInput((_input, key) => {
    props.seen.push({ up: key.upArrow, down: key.downArrow, shift: key.shift })
  })
  // Declared after `useInput`, so it runs once that hook's own effect has
  // bound the key handler.
  useEffect(() => {
    props.onReady()
  }, [props])
  return <Text>probe</Text>
}

describe('Ink’s parse of the shifted arrows', () => {
  it.each([
    {
      key: 'Shift+↑',
      bytes: SHIFT_ARROW_UP,
      seen: { up: true, down: false, shift: true },
    },
    {
      key: 'Shift+↓',
      bytes: SHIFT_ARROW_DOWN,
      seen: { up: false, down: true, shift: true },
    },
    {
      key: '↑',
      bytes: ARROW_UP,
      seen: { up: true, down: false, shift: false },
    },
    {
      key: '↓',
      bytes: ARROW_DOWN,
      seen: { up: false, down: true, shift: false },
    },
  ])(
    '$key reaches a key handler as its arrow, shift $seen.shift',
    async ({ bytes, seen }) => {
      const onReady = vi.fn()
      const keys: Seen[] = []
      const probe = render(<KeyProbe seen={keys} onReady={onReady} />)
      await waitForReady(onReady)
      probe.stdin.write(bytes)
      await waitFor(() => expect(keys).toEqual([seen]))
      probe.unmount()
    },
  )
})

// --- The screen -------------------------------------------------------------

interface Shape {
  /** The Standing Hexagram tab's rows after its title. */
  readonly rows?: number
  /** The width of the Transformation tab's second row, 0 for none. */
  readonly width?: number
}

/** Invented sections standing for the Readout of `transformation`. */
function invented(
  transformation: Transformation,
  shape: Shape = {},
): ExploredSections {
  const named = transformation.join('')
  const rows = shape.rows ?? 3
  const width = shape.width ?? 0
  return {
    transformation: [
      `TRANSFORMATION ${named}`,
      ...(width > 0 ? ['='.repeat(width)] : []),
    ].join('\n'),
    standing: [
      `STANDING ${named}`,
      ...Array.from(
        { length: rows },
        (_, index) => `standing ${named} row ${String(index + 1)}`,
      ),
    ].join('\n'),
    emerging: `EMERGING ${named}\nemerging ${named}`,
  }
}

type Readout = PlaygroundSteps['readout']

/** Steps that build each Readout at once, of the shape `shapeOf` gives. */
function buildingSteps(
  shapeOf: (transformation: Transformation) => Shape = () => ({}),
) {
  return vi.fn<Readout>((transformation) =>
    Promise.resolve({
      outcome: 'built',
      sections: invented(transformation, shapeOf(transformation)),
    }),
  )
}

/**
 * Steps whose first build waits for `release`; every later one is built
 * at once.
 */
function firstBuildHeld() {
  const released = deferred()
  const started = deferred()
  let calls = 0
  const readout = vi.fn<Readout>(async (transformation) => {
    calls += 1
    if (calls === 1) {
      started.settle()
      await released.promise
    }
    return { outcome: 'built', sections: invented(transformation) }
  })
  return {
    readout,
    started: started.promise,
    release: released.settle,
  }
}

function interruptSource() {
  const listeners = new Set<() => void>()
  return {
    signals: {
      on: (_event: 'SIGINT', listener: () => void) => {
        listeners.add(listener)
      },
      off: (_event: 'SIGINT', listener: () => void) => {
        listeners.delete(listener)
      },
    },
    interrupt: () => {
      for (const listener of Array.from(listeners)) listener()
    },
    listening: () => listeners.size,
  }
}

const mountedScreens: { readonly unmount: () => void }[] = []

afterEach(() => {
  for (const each of mountedScreens.splice(0)) each.unmount()
})

/** Draws the Playground at `columns` by `rows` and waits for its keys. */
async function mountPlayground(
  options: {
    readonly readout?: Readout
    readonly opening?: ExploredSections
    readonly columns?: number
    readonly rows?: number
    readonly colour?: boolean
    readonly wrapWidth?: number
  } = {},
) {
  const interrupts = interruptSource()
  const onReady = vi.fn()
  const onReadoutShown = vi.fn()
  const onEnd = vi.fn<(ending: PlaygroundEnding) => void>()
  const readout = options.readout ?? buildingSteps()
  const props: PlaygroundProps = {
    opening: options.opening ?? invented([7, 7, 7, 7, 7, 7]),
    steps: { readout },
    colour: options.colour ?? true,
    wrapWidth: options.wrapWidth ?? 120,
    signals: interrupts.signals,
    onEnd,
    onReady,
    onReadoutShown,
  }
  const screen = await renderAt(
    <Playground {...props} />,
    options.columns ?? 120,
    options.rows ?? 40,
  )
  mountedScreens.push(screen)
  await waitForReady(onReady)
  const frame = (): string => screen.lastFrame() ?? ''
  const plain = (): string => plainFrame(frame())
  return {
    ...screen,
    readout,
    interrupts,
    onEnd,
    onReadoutShown,
    frame,
    plain,
    lines: (): readonly string[] => plain().split('\n'),
  }
}

type Mounted = Awaited<ReturnType<typeof mountPlayground>>

/**
 * The Lines pane's row for Line `position`, once it shows `value` there,
 * on the Standing Hexagram's side.
 */
function lineRow(
  screen: { readonly plain: () => string },
  position: LinePosition,
  value: LineValue,
): string {
  const row = lineRowIn(screen.plain().split('\n'), position)
  if (!row.slice(2).startsWith(lineCell(position, value)))
    throw new Error(`the Lines pane shows no ${lineCell(position, value)}`)
  return row
}

/**
 * What a Line's row in the Lines pane draws in its two-column indent: the
 * chosen Line's mark, or blank.
 */
function markerOf(screen: Mounted, position: LinePosition): string {
  return lineRowIn(screen.lines(), position).slice(0, 2)
}

const verticalStatus = /▲ (\d+)–(\d+) of (\d+) ▼/u
const horizontalStatus = /◀ (\d+)–(\d+) of (\d+) ▶/u

function statusOf(
  plain: string,
  pattern: RegExp,
): { readonly first: number; readonly last: number; readonly of: number } {
  const match = pattern.exec(plain)
  if (match === null) throw new Error(`no status ${String(pattern)} shown`)
  return {
    first: Number(match[1]),
    last: Number(match[2]),
    of: Number(match[3]),
  }
}

const tabBar = [
  numberedTabLabel(1, tabLabels.transformation),
  numberedTabLabel(2, tabLabels.standing),
  numberedTabLabel(3, tabLabels.emerging),
]

describe('the screen: its frame', () => {
  it('shows the title, the Lines pane with the six Lines at 7, Line 6 at the top, the Readout pane with its tabs, then the note', async () => {
    const screen = await mountPlayground({ columns: 160 })
    const lines = screen.lines()
    const at = (text: string): number =>
      lines.findIndex((each) => each.includes(text))
    const order = [
      lines.findIndex((each) => each.trim() === playgroundTitle),
      at(linesPaneLabel),
      ...linePositions
        .toReversed()
        .map((position) => at(lineCell(position, 7))),
      at(readoutPaneLabel),
      at(tabBar[0] ?? ''),
      at('STANDING 777777'),
      at(playgroundNote),
    ]
    expect(order.every((index) => index >= 0)).toBe(true)
    expect(order).toEqual(order.toSorted((left, right) => left - right))
    expect(new Set(order).size).toBe(order.length)
  })

  it('has three tabs, numbered 1 to 3, Transformation, Standing Hexagram and Emerging Hexagram, and no Casting tab', async () => {
    const screen = await mountPlayground({ columns: 160 })
    const bar = screen.lines().find((each) => each.includes(tabBar[0] ?? ''))
    for (const label of tabBar) expect(bar).toContain(label)
    expect(screen.plain()).not.toContain(tabLabels.casting)
    expect(screen.plain()).not.toContain('<4>')
  })

  it('in the Readout pane, the digits 1 to 3 jump to their tab, and set no Line', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V')
    for (const [digit, title] of [
      ['3', 'EMERGING 777777'],
      ['1', 'TRANSFORMATION 777777'],
      ['2', 'STANDING 777777'],
    ] as const) {
      screen.stdin.write(digit)
      await waitFor(() => expect(screen.plain()).toContain(title))
      await yieldMacrotask()
    }
    expect(screen.readout).not.toHaveBeenCalled()
    for (const position of linePositions) lineRow(screen, position, 7)
  })

  it('opens the Readout pane on the Standing Hexagram tab, 2', async () => {
    const screen = await mountPlayground()
    expect(screen.plain()).toContain('STANDING 777777')
    expect(screen.plain()).not.toContain('TRANSFORMATION 777777')
    expect(screen.plain()).not.toContain('EMERGING 777777')
  })

  it('in the Lines pane, the digits 4, 5 and 0 set no Line and choose no other', async () => {
    const screen = await mountPlayground()
    await press(screen, '4', '5', '0', '9')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    expect(vi.mocked(screen.readout).mock.calls).toEqual([[[9, 7, 7, 7, 7, 7]]])
  })

  it('in the Readout pane, the digits 4, 5 and 0 change no tab, set no Line and ask for no Readout', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V', '3')
    await waitFor(() => expect(screen.plain()).toContain('EMERGING 777777'))
    await press(screen, '4', '5', '0', 'E', '8')
    await waitFor(() => expect(screen.plain()).toContain('EMERGING 877777'))
    expect(screen.plain()).not.toContain('TRANSFORMATION 877777')
    expect(screen.plain()).not.toContain('STANDING 877777')
    expect(vi.mocked(screen.readout).mock.calls).toEqual([[[8, 7, 7, 7, 7, 7]]])
  })

  it('at 40 columns, each Line takes one row of the Lines pane, cut at its window, not wrapped', async () => {
    const screen = await mountPlayground({ columns: 40, rows: 40 })
    expect(fitsTerminal(screen.frame(), 40, 40)).toBe(true)
    const lines = screen.lines()
    const pane = paneOf(lines, linesPaneLabel)
    for (const position of linePositions) {
      const rows = lines.filter((each) =>
        each.includes(positionLabel(position)),
      )
      expect(rows).toHaveLength(1)
      const at = lines.indexOf(rows[0] ?? '')
      expect(at).toBeGreaterThan(pane.top)
      expect(at).toBeLessThan(pane.bottom)
    }
    // The Emerging Hexagram's side starts past the window: cut, not wrapped.
    for (const row of linesPaneText(lines))
      expect(row).not.toContain('Emerging Hexagram')
    lineRow(screen, 1, 7)
  })

  it('marks the chosen Line by `› ` in its indent, Line 1 as it opens, and no other', async () => {
    const screen = await mountPlayground()
    expect(markerOf(screen, 1)).toBe('› ')
    for (const position of [2, 3, 4, 5, 6] as const)
      expect(markerOf(screen, position)).toBe('  ')
    await press(screen, ARROW_UP, ARROW_UP)
    await waitFor(() => expect(markerOf(screen, 3)).toBe('› '))
    for (const position of [1, 2, 4, 5, 6] as const)
      expect(markerOf(screen, position)).toBe('  ')
  })

  it('in the Readout pane, shows the Readout’s key hints over the note that nothing is kept', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V')
    await waitFor(() => expect(screen.plain()).toContain(keyHints.readout))
    const lines = screen.lines()
    const hints = lines.findIndex((each) => each.includes(keyHints.readout))
    const note = lines.findIndex((each) => each.includes(playgroundNote))
    expect(hints).toBeGreaterThanOrEqual(0)
    expect(note).toBe(hints + 1)
    expect(playgroundNote).toBe('Nothing in the Playground is kept.')
  })

  it('draws no colour with colour off, the Readout’s or its own', async () => {
    const sections = inkSectionsFixture(
      'ink-cast-several-moving.no-colour.json',
    )
    const screen = await mountPlayground({
      colour: false,
      opening: {
        transformation: sections.transformation,
        standing: sections.standing,
        emerging: sections.emerging,
      },
    })
    expect(colourParameters(screen.frame())).toEqual([])
    await press(screen, 'V', '3')
    await waitFor(() =>
      expect(screen.plain()).toContain(
        plainFrame(sections.emerging).split('\n')[0] ?? '',
      ),
    )
    expect(colourParameters(screen.frame())).toEqual([])
  })

  it('draws no control character but the line break, in its own wording or its frame', async () => {
    for (const text of [playgroundTitle, playgroundNote])
      expect(text).not.toMatch(controlCharacter)
    const screen = await mountPlayground()
    expect(screen.plain()).not.toMatch(controlCharacter)
  })
})

/** Mounts the Playground over a Standing Hexagram tab long enough to scroll. */
const tallPlayground = () =>
  mountPlayground({
    opening: invented([7, 7, 7, 7, 7, 7], { rows: 80 }),
    readout: buildingSteps(() => ({ rows: 80 })),
    columns: 100,
    rows: 30,
  })

/** The first row the Readout pane's tab shows, read once it is active. */
const firstRowShown = (screen: Mounted): number =>
  statusOf(screen.plain(), verticalStatus).first

describe('the screen: choosing and setting a Line', () => {
  it.each([6, 8, 9] as const)(
    '%s sets Line 1 as it opens and asks for that Transformation’s Readout',
    async (value) => {
      const screen = await mountPlayground()
      screen.stdin.write(String(value))
      await waitFor(() =>
        expect(screen.readout).toHaveBeenCalledWith([value, 7, 7, 7, 7, 7]),
      )
      await waitFor(() => lineRow(screen, 1, value))
    },
  )

  it('7 on Line 1 as it opens changes no Line Value, asks for nothing, and chooses Line 2', async () => {
    const screen = await mountPlayground()
    await press(screen, '7', '9')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 797777'))
    expect(vi.mocked(screen.readout).mock.calls).toEqual([[[7, 9, 7, 7, 7, 7]]])
  })

  it('a digit sets the chosen Line and chooses the Line above', async () => {
    const screen = await mountPlayground()
    await press(screen, '9', '8')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 987777'))
  })

  it('six digits typed from Line 1 set the six Lines in turn', async () => {
    const screen = await mountPlayground()
    await press(screen, '9', '8', '7', '6', '9', '8')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 987698'))
  })

  it('at Line 6 a digit sets it and the choice stays; the run’s later digits are ignored', async () => {
    const screen = await mountPlayground()
    await press(screen, ARROW_DOWN, ARROW_DOWN, '9', '8', '6', '9')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([7, 7, 7, 7, 9, 8]),
    )
    await press(screen, ARROW_UP, '6')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 677798'))
    for (const call of vi.mocked(screen.readout).mock.calls)
      expect(call[0].slice(4)).not.toContain(6)
  })

  it('↑ chooses the Line above', async () => {
    const screen = await mountPlayground()
    await press(screen, ARROW_UP, '8')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([7, 8, 7, 7, 7, 7]),
    )
  })

  it('choosing up from Line 6 wraps to Line 1', async () => {
    const screen = await mountPlayground()
    await press(screen, ...Array.from({ length: 6 }, () => ARROW_UP), '9')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([9, 7, 7, 7, 7, 7]),
    )
  })

  it('choosing down from Line 1 wraps to Line 6', async () => {
    const screen = await mountPlayground()
    await press(screen, ARROW_DOWN, '9')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([7, 7, 7, 7, 7, 9]),
    )
  })

  it.each([
    { key: 'Shift+↑', bytes: SHIFT_ARROW_UP, set: [7, 8, 7, 7, 7, 7] },
    { key: 'Shift+↓', bytes: SHIFT_ARROW_DOWN, set: [7, 7, 7, 7, 7, 8] },
  ])(
    '$key chooses the Line as the plain arrow does',
    async ({ bytes, set }) => {
      const screen = await mountPlayground()
      await press(screen, bytes, '8')
      await waitFor(() => expect(screen.readout).toHaveBeenCalledWith(set))
    },
  )

  it('9, ↑ and 8 in one chunk set Line 1 to 9 and Line 3 to 8, and show that Readout', async () => {
    const screen = await mountPlayground()
    screen.stdin.write(`9${ARROW_UP}8`)
    await waitFor(() => expect(screen.plain()).toContain('STANDING 978777'))
  })

  it('a pasted chunk of digits sets nothing and chooses no other Line', async () => {
    const screen = await mountPlayground()
    screen.stdin.write('9876')
    await yieldMacrotask()
    await press(screen, '8')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 877777'))
    expect(vi.mocked(screen.readout).mock.calls).toEqual([[[8, 7, 7, 7, 7, 7]]])
  })

  it('→ steps the chosen Line 7, 9, 8, 6 and round to 7; ← steps back the other way', async () => {
    const screen = await mountPlayground()
    for (const value of [9, 8, 6, 7] as const) {
      await press(screen, ARROW_RIGHT)
      await waitFor(() =>
        expect(screen.plain()).toContain(`STANDING ${String(value)}77777`),
      )
    }
    await press(screen, ARROW_UP)
    for (const value of [6, 8, 9, 7] as const) {
      await press(screen, ARROW_LEFT)
      await waitFor(() =>
        expect(screen.plain()).toContain(`STANDING 7${String(value)}7777`),
      )
    }
  })

  it('Shift+→ and Shift+← step the chosen Line as → and ← do, wrapping', async () => {
    const screen = await mountPlayground()
    await press(screen, SHIFT_ARROW_RIGHT)
    await waitFor(() => lineRow(screen, 1, 9))
    await press(screen, SHIFT_ARROW_RIGHT, SHIFT_ARROW_RIGHT)
    await waitFor(() => lineRow(screen, 1, 6))
    await press(screen, SHIFT_ARROW_LEFT)
    await waitFor(() => lineRow(screen, 1, 8))
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([8, 7, 7, 7, 7, 7]),
    )
  })

  it.each([
    { key: 'Ctrl', right: '\u001B[1;5C', left: '\u001B[1;5D' },
    { key: 'Meta', right: '\u001B[1;3C', left: '\u001B[1;3D' },
  ])(
    '$key+→ and $key+← step the chosen Line as → and ← do',
    async ({ right, left }) => {
      const screen = await mountPlayground()
      for (const [bytes, shown] of [
        [right, '977777'],
        [right, '877777'],
        [left, '977777'],
      ] as const) {
        await press(screen, bytes)
        await waitFor(() =>
          expect(screen.plain()).toContain(`STANDING ${shown}`),
        )
      }
    },
  )

  it('Space flips the chosen Line, 7 to 8 and back, 9 to 6 and back, and stays on it', async () => {
    const screen = await mountPlayground()
    for (const [key, shown] of [
      [SPACE, '877777'],
      [SPACE, '777777'],
      [ARROW_RIGHT, '977777'],
      [SPACE, '677777'],
      [SPACE, '977777'],
    ] as const) {
      await press(screen, key)
      await waitFor(() => expect(screen.plain()).toContain(`STANDING ${shown}`))
    }
  })

  it('in the Lines pane, ↓ and ↑ choose the Line and scroll nothing', async () => {
    const screen = await tallPlayground()
    await press(screen, ARROW_DOWN, ARROW_DOWN, ARROW_UP, '9')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([7, 7, 7, 7, 7, 9]),
    )
    await press(screen, 'V')
    await waitFor(() => expect(firstRowShown(screen)).toBe(1))
  })

  it('in the Lines pane, Tab, ], [, 1 to 3, PgUp, PgDn, Home, End, g and G change no tab and scroll nothing', async () => {
    const screen = await tallPlayground()
    await press(
      screen,
      TAB,
      ']',
      '[',
      '1',
      '3',
      PAGE_DOWN,
      PAGE_DOWN,
      PAGE_UP,
      END,
      HOME,
      'G',
      'g',
      'G',
      '9',
    )
    await waitFor(() =>
      expect(screen.plain()).toContain('standing 977777 row 1'),
    )
    expect(screen.plain()).toContain('STANDING 977777')
    expect(vi.mocked(screen.readout).mock.calls).toEqual([[[9, 7, 7, 7, 7, 7]]])
    await press(screen, 'V')
    await waitFor(() => expect(firstRowShown(screen)).toBe(1))
    expect(screen.plain()).toContain('STANDING 977777')
  })

  it('in the Readout pane, ↓ and ↑ scroll and choose no Line', async () => {
    const screen = await tallPlayground()
    await press(screen, 'V', ARROW_DOWN)
    await waitFor(() => expect(firstRowShown(screen)).toBe(2))
    await press(screen, ARROW_DOWN, ARROW_DOWN, ARROW_UP)
    await waitFor(() => expect(firstRowShown(screen)).toBe(3))
    await press(screen, 'E', '9')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([9, 7, 7, 7, 7, 7]),
    )
  })

  it('in the Readout pane, Shift+↓ and Shift+↑ scroll as ↓ and ↑ do, and choose no Line', async () => {
    const screen = await tallPlayground()
    await press(screen, 'V', SHIFT_ARROW_DOWN)
    await waitFor(() => expect(firstRowShown(screen)).toBe(2))
    await press(screen, SHIFT_ARROW_DOWN, SHIFT_ARROW_DOWN, SHIFT_ARROW_UP)
    await waitFor(() => expect(firstRowShown(screen)).toBe(3))
    await press(screen, 'E', '6')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([6, 7, 7, 7, 7, 7]),
    )
  })

  it('in the Readout pane, PgDn, PgUp, G, g, End and Home scroll', async () => {
    const screen = await tallPlayground()
    await press(screen, 'V', PAGE_DOWN)
    await waitFor(() => expect(firstRowShown(screen)).toBeGreaterThan(1))
    await press(screen, PAGE_UP)
    await waitFor(() => expect(firstRowShown(screen)).toBe(1))
    for (const [key, atEnd] of [
      ['G', true],
      ['g', false],
      [END, true],
      [HOME, false],
    ] as const) {
      await press(screen, key)
      await waitFor(() => {
        const status = statusOf(screen.plain(), verticalStatus)
        expect(status.last === status.of).toBe(atEnd)
        expect(status.first === 1).toBe(!atEnd)
      })
    }
  })

  it('in the Readout pane, Tab and ] step to the next tab, [ back', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V', TAB)
    await waitFor(() => expect(screen.plain()).toContain('EMERGING 777777'))
    await press(screen, '[')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 777777'))
    await press(screen, '[')
    await waitFor(() =>
      expect(screen.plain()).toContain('TRANSFORMATION 777777'),
    )
    await press(screen, ']')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 777777'))
  })

  it('in the Readout pane, 6 to 9, ←, →, Space and r change no Line', async () => {
    const screen = await mountPlayground()
    await press(screen, '9')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    await press(screen, 'V', '6', '8', ARROW_RIGHT, ARROW_LEFT, SPACE, 'r')
    await press(screen, 'E', '8')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 987777'))
    expect(vi.mocked(screen.readout).mock.calls).toEqual([
      [[9, 7, 7, 7, 7, 7]],
      [[9, 8, 7, 7, 7, 7]],
    ])
  })
})

describe('the screen: the two panes', () => {
  it.each([
    { keys: 'V and E', readout: 'V', lines: 'E' },
    { keys: 'v and e', readout: 'v', lines: 'e' },
  ])(
    '$keys switch panes, keeping the tab, its scroll and the chosen Line',
    async ({ readout, lines }) => {
      const screen = await tallPlayground()
      await press(screen, ARROW_UP, ARROW_UP, readout, ARROW_DOWN, ARROW_DOWN)
      await waitFor(() => expect(firstRowShown(screen)).toBe(3))
      await press(screen, lines, readout)
      await waitFor(() => expect(firstRowShown(screen)).toBe(3))
      expect(screen.plain()).toContain('standing 777777 row 1')
      await press(screen, lines, '9')
      await waitFor(() =>
        expect(screen.readout).toHaveBeenCalledWith([7, 7, 9, 7, 7, 7]),
      )
      await press(screen, readout)
      await waitFor(() =>
        expect(screen.plain()).toContain('standing 779777 row 3'),
      )
      expect(firstRowShown(screen)).toBe(3)
    },
  )

  it('V and E keep the tab chosen in the Readout pane', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V', '1')
    await waitFor(() =>
      expect(screen.plain()).toContain('TRANSFORMATION 777777'),
    )
    await press(screen, 'E', '9', 'V')
    await waitFor(() =>
      expect(screen.plain()).toContain('TRANSFORMATION 977777'),
    )
    expect(screen.plain()).not.toContain('STANDING 977777')
  })

  it('V in the Readout pane and E in the Lines pane change nothing', async () => {
    const screen = await tallPlayground()
    await press(screen, 'V', 'V', ARROW_DOWN)
    await waitFor(() => expect(firstRowShown(screen)).toBe(2))
    await press(screen, 'E', 'E', ARROW_UP, '9')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([7, 9, 7, 7, 7, 7]),
    )
  })

  it('in the Readout pane, Escape quits at once, by escape', async () => {
    const screen = await mountPlayground()
    await press(screen, '9')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    await press(screen, 'V')
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
    expect(screen.onEnd).toHaveBeenCalledTimes(1)
  })

  it('in the Readout pane, Ctrl+C quits at once, by interrupt', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V')
    screen.stdin.write(CTRL_C)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'interrupt',
      }),
    )
  })
})

describe('the screen: the typing run', () => {
  it.each([
    { key: 'Backspace', bytes: BACKSPACE },
    { key: 'Delete', bytes: FORWARD_DELETE },
  ])(
    '$key takes back the run’s last digit and chooses its Line again',
    async ({ bytes }) => {
      const screen = await mountPlayground()
      await press(screen, '9', '8')
      await waitFor(() => expect(screen.plain()).toContain('STANDING 987777'))
      await press(screen, bytes)
      await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
      await press(screen, '6')
      await waitFor(() => expect(screen.plain()).toContain('STANDING 967777'))
    },
  )

  it('Escape with a run open reverts the run and does not quit; Escape again quits', async () => {
    const screen = await mountPlayground()
    await press(screen, ARROW_RIGHT, ARROW_UP, '8', '6')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 986777'))
    await press(screen, ESCAPE)
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    expect(screen.onEnd).not.toHaveBeenCalled()
    await press(screen, '6')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 967777'))
    await press(screen, ESCAPE)
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    expect(screen.onEnd).not.toHaveBeenCalled()
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
  })

  it.each([
    { key: '↑', bytes: ARROW_UP },
    { key: '↓', bytes: ARROW_DOWN },
    { key: '→', bytes: ARROW_RIGHT },
    { key: '←', bytes: ARROW_LEFT },
    { key: 'Space', bytes: SPACE },
  ])('$key closes the run: Escape then quits', async ({ bytes }) => {
    const screen = await mountPlayground()
    await press(screen, '9')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    await press(screen, bytes)
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
  })

  it('V closes the run: back in the Lines pane, Escape quits', async () => {
    const screen = await mountPlayground()
    await press(screen, '9')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    await press(screen, 'V', 'E')
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
  })

  it('r sets all six Lines to 7 and chooses Line 1', async () => {
    const screen = await mountPlayground()
    await press(screen, ARROW_RIGHT, ARROW_UP, SPACE, ARROW_UP)
    await waitFor(() => expect(screen.plain()).toContain('STANDING 987777'))
    await press(screen, 'r')
    await waitFor(() => expect(screen.plain()).toContain('STANDING 777777'))
    await press(screen, ARROW_RIGHT)
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
  })
})

describe('the screen: the Readout as the Lines change', () => {
  it('the Readout of the Transformation now set replaces the one shown once built, and says so', async () => {
    const screen = await mountPlayground()
    await press(screen, '9')
    await waitFor(() => expect(screen.onReadoutShown).toHaveBeenCalled())
    expect(screen.plain()).toContain('STANDING 977777')
    expect(screen.plain()).not.toContain('STANDING 777777')
  })

  it('the Readout on screen stays until the one asked for is built', async () => {
    const held = firstBuildHeld()
    const screen = await mountPlayground({ readout: held.readout })
    screen.stdin.write('9')
    await held.started
    await waitFor(() => lineRow(screen, 1, 9))
    await yieldMacrotask()
    expect(screen.plain()).toContain('STANDING 777777')
    expect(screen.onReadoutShown).not.toHaveBeenCalled()
    held.release()
    await waitFor(() => expect(screen.plain()).toContain('STANDING 977777'))
    await waitFor(() => expect(screen.onReadoutShown).toHaveBeenCalled())
  })

  it('a Readout built for a Transformation no longer set is never left on screen', async () => {
    const held = firstBuildHeld()
    const screen = await mountPlayground({ readout: held.readout })
    screen.stdin.write('9')
    await held.started
    await yieldMacrotask()
    await press(screen, '6')
    held.release()
    await waitFor(() => expect(screen.plain()).toContain('STANDING 967777'))
    await yieldMacrotask()
    expect(screen.plain()).toContain('STANDING 967777')
    expect(screen.plain()).not.toContain('STANDING 977777')
  })

  it('the tab shown stays as a Line changes', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V', '3')
    await waitFor(() => expect(screen.plain()).toContain('EMERGING 777777'))
    await press(screen, 'E', '9')
    await waitFor(() => expect(screen.plain()).toContain('EMERGING 977777'))
    expect(screen.plain()).not.toContain('TRANSFORMATION 977777')
    expect(screen.plain()).not.toContain('STANDING 977777')
  })

  it('a tab’s scroll is kept as a Line changes', async () => {
    const screen = await mountPlayground({
      opening: invented([7, 7, 7, 7, 7, 7], { rows: 80 }),
      readout: buildingSteps(() => ({ rows: 80 })),
      columns: 100,
      rows: 30,
    })
    await press(screen, 'V', ARROW_DOWN, ARROW_DOWN, ARROW_DOWN)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(4),
    )
    await press(screen, 'E', '9')
    await waitFor(() => expect(screen.onReadoutShown).toHaveBeenCalled())
    await waitFor(() =>
      expect(screen.plain()).toContain('standing 977777 row 3'),
    )
    await press(screen, 'V')
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(4),
    )
  })

  it('a tab scrolled past the end of the new text is clamped to it', async () => {
    const screen = await mountPlayground({
      opening: invented([7, 7, 7, 7, 7, 7], { rows: 80 }),
      readout: buildingSteps(() => ({ rows: 40 })),
      columns: 100,
      rows: 30,
    })
    await press(screen, 'V', 'G')
    const before = await waitFor(() => {
      const status = statusOf(screen.plain(), verticalStatus)
      expect(status.last).toBe(status.of)
      return status
    })
    await press(screen, 'E', '9')
    await waitFor(() => expect(screen.onReadoutShown).toHaveBeenCalled())
    await press(screen, 'V')
    await waitFor(() => {
      const status = statusOf(screen.plain(), verticalStatus)
      expect(status.of).toBeLessThan(before.of)
      expect(status.last).toBe(status.of)
      expect(status.first).toBeGreaterThan(1)
    })
    expect(screen.plain()).toContain('standing 977777 row 40')
  })

  it('a tab panned past the edge of the new text is clamped to it, its pan kept', async () => {
    const screen = await mountPlayground({
      opening: invented([7, 7, 7, 7, 7, 7], { width: 100 }),
      readout: buildingSteps(() => ({ width: 90 })),
      columns: 80,
      rows: 40,
    })
    await press(screen, 'V', '1', ...Array.from({ length: 40 }, () => '>'))
    await waitFor(() => {
      const status = statusOf(screen.plain(), horizontalStatus)
      expect(status.of).toBe(100)
      expect(status.last).toBe(100)
    })
    await press(screen, 'E', '9')
    await waitFor(() => expect(screen.onReadoutShown).toHaveBeenCalled())
    await press(screen, 'V')
    await waitFor(() => {
      const status = statusOf(screen.plain(), horizontalStatus)
      expect(status.of).toBe(90)
      expect(status.last).toBe(90)
      expect(status.first).toBeGreaterThan(1)
    })
  })
})

describe('the screen: quitting', () => {
  it.each([
    {
      key: 'Escape',
      act: (screen: Mounted) => screen.stdin.write(ESCAPE),
      by: 'escape',
    },
    {
      key: 'Ctrl+C',
      act: (screen: Mounted) => screen.stdin.write(CTRL_C),
      by: 'interrupt',
    },
    {
      key: 'a SIGINT',
      act: (screen: Mounted) => screen.interrupts.interrupt(),
      by: 'interrupt',
    },
  ] as const)(
    '$key quits at once, by $by, asking nothing',
    async ({ act, by }) => {
      const screen = await mountPlayground()
      act(screen)
      await waitFor(() =>
        expect(screen.onEnd).toHaveBeenCalledWith({ ending: 'quit', by }),
      )
      expect(screen.onEnd).toHaveBeenCalledTimes(1)
    },
  )

  it('quits at once while a Readout is built, the Readout dropped', async () => {
    const held = firstBuildHeld()
    const screen = await mountPlayground({ readout: held.readout })
    screen.stdin.write(ARROW_RIGHT)
    await held.started
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
    held.release()
    await yieldMacrotask()
    expect(screen.onEnd).toHaveBeenCalledTimes(1)
  })

  it('removes its SIGINT listener as it ends', async () => {
    const screen = await mountPlayground()
    await waitFor(() => expect(screen.interrupts.listening()).toBe(1))
    screen.stdin.write(CTRL_C)
    await waitFor(() => expect(screen.onEnd).toHaveBeenCalled())
    await waitFor(() => expect(screen.interrupts.listening()).toBe(0))
  })
})

describe('the screen: a step that fails', () => {
  it('the Catalogue cannot be read for a Readout after a change: it ends as failed', async () => {
    const screen = await mountPlayground({
      readout: vi.fn<Readout>(() =>
        Promise.resolve({ outcome: 'failed', failure: 'catalogue' }),
      ),
    })
    await press(screen, '9')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({
        ending: 'failed',
        failure: 'catalogue',
      }),
    )
    expect(screen.onEnd).toHaveBeenCalledTimes(1)
  })

  it('a step that rejects with no port’s failure: it ends as threw, with that error', async () => {
    const error = new Error('an invented error that is no port’s failure')
    const screen = await mountPlayground({
      readout: vi.fn<Readout>(() => Promise.reject(error)),
    })
    await press(screen, '9')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({ ending: 'threw', error }),
    )
    expect(screen.onEnd).toHaveBeenCalledTimes(1)
  })
})

// --- The Readout's sections ---------------------------------------------

const exploredCases = [
  {
    shown: 'no Moving Line, X之X',
    fixture: 'ink-cast-x-zhi-x.json',
    transformation: [7, 8, 7, 8, 7, 8],
  },
  {
    shown: 'one Moving Line',
    fixture: 'ink-recorded-moment.json',
    transformation: [6, 7, 8, 7, 8, 7],
  },
  {
    shown: 'several Moving Lines',
    fixture: 'ink-cast-several-moving.json',
    transformation: [6, 9, 7, 8, 7, 8],
  },
  {
    shown: 'all six Lines moving',
    fixture: 'ink-cast-all-moving.json',
    transformation: [9, 9, 9, 9, 9, 9],
  },
  {
    shown: 'the opening, 乾之乾',
    fixture: 'ink-recorded-day.json',
    transformation: [7, 7, 7, 7, 7, 7],
  },
] as const satisfies readonly {
  readonly shown: string
  readonly fixture: string
  readonly transformation: Transformation
}[]

/** A fixture's tabs, less the Query and the Casting tab. */
function exploredFixture(fileName: string): ExploredSections {
  const { transformation, standing, emerging } = inkSectionsFixture(fileName)
  return { transformation, standing, emerging }
}

describe('the Readout’s sections: a Consultation’s tabs of the same Transformation, byte for byte', () => {
  it.each(exploredCases)(
    '$shown, with colour',
    async ({ fixture, transformation }) => {
      const readout = await transformationReadoutFor(
        { scriptureCatalogue: bundledScriptureCatalogue },
        transformation,
        defaultReadingPreference,
      )
      expect(exploredInkSections(readout, { colour: true })).toEqual(
        exploredFixture(fixture),
      )
    },
  )

  it('several Moving Lines, without colour: no escape code, Moving Lines still marked', async () => {
    const readout = await transformationReadoutFor(
      { scriptureCatalogue: bundledScriptureCatalogue },
      [6, 9, 7, 8, 7, 8],
      defaultReadingPreference,
    )
    expect(exploredInkSections(readout, { colour: false })).toEqual(
      exploredFixture('ink-cast-several-moving.no-colour.json'),
    )
  })
})

// --- The run ----------------------------------------------------------------

const command = 'hexagram-playground'
const catalogueLine = line(`${command}: the Scripture Catalogue cannot be read`)
const stdinLine = line(`${command}: stdin cannot be read`)
const stdoutLine = line(`${command}: stdout cannot be written`)

/**
 * The bundled Catalogue, each use recorded, which a row can make fail or
 * hold: once `fail` is called every use rejects, and once `hold` is called
 * every use waits for `release`. Once `failNextOnRelease` is called, the
 * next use alone waits for `release` and then rejects; every other use
 * answers.
 */
function controlledCatalogue(touched: string[]) {
  let failing = false
  let holding = false
  let failNext: 'unarmed' | 'armed' | 'spent' = 'unarmed'
  const started = deferred()
  const released = deferred()
  const use = async <T,>(answer: () => Promise<T>): Promise<T> => {
    touched.push('Scripture Catalogue')
    if (failing) throw new Error('an invented Catalogue failure')
    if (failNext === 'armed') {
      failNext = 'spent'
      started.settle()
      await released.promise
      throw new Error('an invented Catalogue failure')
    }
    if (holding) {
      started.settle()
      await released.promise
    }
    return answer()
  }
  const catalogue: ScriptureCatalogue = {
    passageTexts: (...args) =>
      use(() => bundledScriptureCatalogue.passageTexts(...args)),
    hexagramNames: (...args) =>
      use(() => bundledScriptureCatalogue.hexagramNames(...args)),
    receivedSequenceNumber: (...args) =>
      use(() => bundledScriptureCatalogue.receivedSequenceNumber(...args)),
    trigramNames: (...args) =>
      use(() => bundledScriptureCatalogue.trigramNames(...args)),
    editions: (...args) =>
      use(() => bundledScriptureCatalogue.editions(...args)),
  }
  return {
    catalogue,
    fail: () => {
      failing = true
    },
    hold: () => {
      holding = true
    },
    failNextOnRelease: () => {
      failNext = 'armed'
    },
    started: started.promise,
    release: released.settle,
  }
}

/**
 * The run's ports: the Catalogue given, and a Store, Clock, Random Source,
 * Journal folder and maintenance runs that throw and are recorded if
 * touched, since the Playground keeps nothing.
 */
function playgroundPorts(
  touched: string[],
  scriptureCatalogue: ScriptureCatalogue,
): CommandPorts {
  const untouched = (port: string) => (): never => {
    touched.push(port)
    throw new Error(`the Playground touched the ${port}`)
  }
  const consultationStore: ConsultationStore = {
    keep: untouched('Consultation Store'),
    list: untouched('Consultation Store'),
    get: untouched('Consultation Store'),
    remove: untouched('Consultation Store'),
    deletionRecords: untouched('Consultation Store'),
  }
  const randomSource: RandomSource = {
    integerBelow: untouched('Random Source'),
  }
  const clock: Clock = { now: untouched('Clock') }
  return {
    scriptureCatalogue,
    consultationStore,
    randomSource,
    clock,
    get journalFolder(): string {
      touched.push('Journal folder')
      throw new Error('the Playground read the Journal folder')
    },
    moveToLegacy: untouched('Markdown Consultation Store'),
    rerenderBodies: untouched('Markdown Consultation Store'),
    compilePdf: untouched('PDF compiler'),
  }
}

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

interface Started<Result> {
  readonly terminal: Terminal
  readonly screen: RecordingMount
  readonly touched: readonly string[]
  readonly catalogue: ReturnType<typeof controlledCatalogue>
  readonly running: Promise<PromiseSettledResult<Result>>
}

function settled<Result>(
  run: () => Promise<Result>,
): Promise<PromiseSettledResult<Result>> {
  return Promise.allSettled([Promise.resolve().then(run)]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
}

/** A terminal, ports over a controlled Catalogue, and the mount's size. */
function setUp(options: {
  readonly env?: CommandIo['env']
  readonly columns?: number
  readonly rows?: number
  readonly prepare?: (catalogue: ReturnType<typeof controlledCatalogue>) => void
}) {
  const log: string[] = []
  const screen = recordingMount(
    { columns: options.columns ?? 220, rows: options.rows ?? 40 },
    log,
  )
  recordingMounts.push(screen)
  const terminal = fullScreenTerminal(options.env ?? {}, screen, log)
  const touched: string[] = []
  const catalogue = controlledCatalogue(touched)
  options.prepare?.(catalogue)
  const ports = playgroundPorts(touched, catalogue.catalogue)
  return { terminal, screen, touched, catalogue, ports }
}

/** Starts `playgroundFullScreenRun` in the mode `NO_COLOR` gives. */
function startRun(
  options: Parameters<typeof setUp>[0] = {},
): Started<FullScreenOutcome> {
  const { terminal, screen, touched, catalogue, ports } = setUp(options)
  const mode =
    options.env?.NO_COLOR === undefined
      ? ('full-screen' as const)
      : ('full-screen, no colour, typed input' as const)
  const running = settled(() =>
    playgroundFullScreenRun(terminal.io, ports, defaultReadingPreference, mode),
  )
  return { terminal, screen, touched, catalogue, running }
}

/** Starts the command's entry point with `argv`. */
function startCommand(
  argv: readonly string[],
  options: Parameters<typeof setUp>[0] = {},
): Started<ExitCode> {
  const { terminal, screen, touched, catalogue, ports } = setUp(options)
  const running = settled(() => playgroundCommand.run(argv, terminal.io, ports))
  return { terminal, screen, touched, catalogue, running }
}

/** Waits for the Playground to be mounted and to have its keys. */
async function playgroundOf<Result>(
  started: Started<Result>,
): Promise<MountedScreen> {
  const playground = await Promise.race([
    started.screen.mounted(),
    started.running.then((outcome) => {
      throw new Error(
        outcome.status === 'rejected'
          ? `the run ended before mounting its screen: ${String(outcome.reason)}`
          : `the run ended with ${JSON.stringify(outcome.value)} before mounting its screen: ${started.terminal.stderr()}`,
      )
    }),
  ])
  await waitForReady(playground.onReady)
  return playground
}

/**
 * The run's result once it ends, having left no listener, heard every
 * stream error, taken its screen down before writing below it, written
 * nothing to stdout and touched no port but the Catalogue.
 */
async function ended<Result>(started: Started<Result>): Promise<Result> {
  const outcome = await started.running
  expect(started.terminal.listening()).toEqual({
    stdinData: 0,
    stdinEnd: 0,
    stdinError: 0,
    stdoutError: 0,
    stdoutResize: 0,
    stderrError: 0,
    stderrResize: 0,
    interrupt: 0,
  })
  expect(started.terminal.unheardErrors()).toBe(0)
  expect(started.screen.screens.every((each) => each.unmounted())).toBe(true)
  if (started.screen.screens.length > 0)
    expectWrittenBelowTheScreen(started.terminal)
  expect(started.terminal.stdout()).toBe('')
  expect(
    started.touched.filter((port) => port !== 'Scripture Catalogue'),
  ).toEqual([])
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/** Every line of `text` holds in the frame, in order, each on its own row. */
function linesInOrder(plain: string, text: string): boolean {
  const rows = plain.split('\n')
  let at = 0
  for (const wanted of plainFrame(text).split('\n')) {
    const trimmed = wanted.trim()
    if (trimmed === '') continue
    const found = rows.findIndex(
      (row, index) => index >= at && row.includes(trimmed),
    )
    if (found === -1) return false
    at = found + 1
  }
  return true
}

/**
 * The lines of a Hexagram tab narrow enough never to wrap at 120 columns,
 * which a frame of the whole tab shows each on a row of its own.
 */
function unwrappedLines(text: string): readonly string[] {
  return plainFrame(text)
    .split('\n')
    .map((each) => each.trim())
    .filter((each) => each !== '' && textWidth(each) <= 100)
}

describe('the run: the opening', () => {
  it('builds the opening Readout through the Catalogue, then draws six 7s in the Lines pane and 乾之乾’s Transformation tab', async () => {
    const started = startRun()
    const playground = await playgroundOf(started)
    expect(playground.mode).toBe('full-screen')
    expect(started.touched).toContain('Scripture Catalogue')
    for (const position of linePositions) lineRow(playground, position, 7)
    await press(playground, 'V', '1')
    await waitFor(() =>
      expect(
        linesInOrder(
          playground.plain(),
          exploredFixture('ink-recorded-day.json').transformation,
        ),
      ).toBe(true),
    )
    playground.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
    expect(started.terminal.stderr()).toBe('')
  })

  it('draws nothing until the opening Readout is built', async () => {
    const started = startRun({ prepare: (catalogue) => catalogue.hold() })
    await Promise.race([
      started.catalogue.started,
      started.running.then((outcome) => {
        throw new Error(
          `the run ended without reading the Catalogue: ${JSON.stringify(outcome)}`,
        )
      }),
    ])
    await yieldMacrotask()
    expect(started.screen.screens).toEqual([])
    started.catalogue.release()
    const playground = await playgroundOf(started)
    playground.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
  })

  it('the Catalogue cannot be read for the opening Readout: its one line, exit 1, nothing drawn', async () => {
    const started = startRun({ prepare: (catalogue) => catalogue.fail() })
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.screen.screens).toEqual([])
    expect(started.terminal.stderr()).toBe(catalogueLine)
  })
})

describe('the run: the Readout as the Lines change', () => {
  it.each(exploredCases)(
    '$shown, set Line by Line: each tab shows that Transformation’s Readout, every Applicable Passage included',
    async ({ fixture, transformation }) => {
      const started = startRun({ columns: 220, rows: 400 })
      const playground = await playgroundOf(started)
      await press(playground, ...keysFor(transformation))
      const expected = exploredFixture(fixture)
      await waitFor(() => {
        for (const position of linePositions)
          lineRow(playground, position, transformation[position - 1] ?? 7)
      })
      await press(playground, 'V', '1')
      await waitFor(() =>
        expect(linesInOrder(playground.plain(), expected.transformation)).toBe(
          true,
        ),
      )
      for (const [digit, tab] of [
        ['2', expected.standing],
        ['3', expected.emerging],
      ] as const) {
        await press(playground, digit)
        await waitFor(() => {
          for (const each of unwrappedLines(tab))
            expect(playground.plain()).toContain(each)
        })
      }
      playground.stdin.write(ESCAPE)
      expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
    },
  )

  it('the Catalogue cannot be read for a Readout after a change: its one line below the screen, exit 1', async () => {
    const started = startRun()
    const playground = await playgroundOf(started)
    started.catalogue.fail()
    playground.stdin.write('9')
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(catalogueLine)
  })

  it('the Catalogue cannot be read for a Readout no longer wanted: its one line below the screen, exit 1', async () => {
    const started = startRun()
    const playground = await playgroundOf(started)
    started.catalogue.failNextOnRelease()
    playground.stdin.write('9')
    await started.catalogue.started
    await yieldMacrotask()
    await press(playground, SHIFT_ARROW_UP, '8')
    started.catalogue.release()
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(catalogueLine)
  })

  it('without colour, a Readout built after a change has no colour either', async () => {
    const started = startRun({ env: { NO_COLOR: '1' } })
    const playground = await playgroundOf(started)
    expect(playground.mode).toBe('full-screen, no colour, typed input')
    expect(colourParameters(playground.frame())).toEqual([])
    playground.stdin.write('9')
    await waitFor(() => expect(playground.onReadoutShown).toHaveBeenCalled())
    await press(playground, 'V', '3')
    expect(colourParameters(playground.frame())).toEqual([])
    playground.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
  })
})

describe('the run: quitting', () => {
  it.each([
    {
      key: 'Escape',
      act: (playground: MountedScreen) => playground.stdin.write(ESCAPE),
      interrupted: false,
    },
    {
      key: 'Ctrl+C',
      act: (playground: MountedScreen) => playground.stdin.write(CTRL_C),
      interrupted: true,
    },
    {
      key: 'a SIGINT',
      act: (_playground: MountedScreen, terminal: Terminal) =>
        terminal.interrupt(),
      interrupted: true,
    },
  ])(
    '$key: the screen taken down, nothing written, exit 0, interrupted $interrupted',
    async ({ act, interrupted }) => {
      const started = startRun()
      const playground = await playgroundOf(started)
      act(playground, started.terminal)
      expect(await ended(started)).toEqual({ exitCode: 0, interrupted })
      expect(started.terminal.stderr()).toBe('')
    },
  )

  it('Escape while a Readout is built: the run ends at once, exit 0, nothing written', async () => {
    const started = startRun()
    const playground = await playgroundOf(started)
    started.catalogue.hold()
    playground.stdin.write(ARROW_RIGHT)
    await started.catalogue.started
    await yieldMacrotask()
    playground.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
    expect(started.terminal.stderr()).toBe('')
    started.catalogue.release()
  })
})

const streamEndings = [
  {
    stream: 'stdin ends',
    act: (terminal: Terminal) => terminal.endStdin(),
    expected: stdinLine,
  },
  {
    stream: 'stdin cannot be read',
    act: (terminal: Terminal) =>
      terminal.failStdin(new Error('EIO: i/o error, read')),
    expected: stdinLine,
  },
  {
    stream: 'stdout cannot be written',
    act: (terminal: Terminal) => terminal.failStdout(brokenPipe()),
    expected: stdoutLine,
  },
] as const

describe('the run: while the opening Readout is built, before anything is drawn', () => {
  /** Starts the run with the Catalogue held, and waits for its first use. */
  async function heldAtOpening(): Promise<Started<FullScreenOutcome>> {
    const started = startRun({ prepare: (catalogue) => catalogue.hold() })
    await Promise.race([
      started.catalogue.started,
      started.running.then((outcome) => {
        throw new Error(
          `the run ended without reading the Catalogue: ${JSON.stringify(outcome)}`,
        )
      }),
    ])
    return started
  }

  it('a SIGINT: exit 0, interrupted, nothing written, nothing drawn', async () => {
    const started = await heldAtOpening()
    started.terminal.interrupt()
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: true })
    expect(started.screen.screens).toEqual([])
    expect(started.terminal.stderr()).toBe('')
    started.catalogue.release()
  })

  it.each(streamEndings)(
    '$stream: its line alone, exit 1, nothing drawn',
    async ({ act, expected }) => {
      const started = await heldAtOpening()
      act(started.terminal)
      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.screen.screens).toEqual([])
      expect(started.terminal.stderr()).toBe(expected)
      started.catalogue.release()
    },
  )
})

describe('the run: a stream that ends or fails', () => {
  it.each(streamEndings)(
    '$stream: its line alone, below the screen, exit 1',
    async ({ act, expected }) => {
      const started = startRun()
      await playgroundOf(started)
      act(started.terminal)
      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(expected)
    },
  )

  it.each(streamEndings)(
    '$stream while a Readout is built: its line alone, exit 1, the Readout not waited for',
    async ({ act, expected }) => {
      const started = startRun()
      const playground = await playgroundOf(started)
      started.catalogue.hold()
      playground.stdin.write('9')
      await started.catalogue.started
      act(started.terminal)
      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(expected)
      started.catalogue.release()
    },
  )

  it('a stderr error is heard and ignored', async () => {
    const started = startRun()
    const playground = await playgroundOf(started)
    started.terminal.failStderr(brokenPipe())
    await yieldMacrotask()
    playground.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
  })

  it('a resize redraws and ends nothing', async () => {
    const started = startRun()
    const playground = await playgroundOf(started)
    playground.resizeTo(90, 30)
    await waitFor(() => expect(playground.plain()).toContain(linesPaneLabel))
    await yieldMacrotask()
    playground.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
  })
})

describe('the run: a Viewer that fails as it is drawn', () => {
  it('taken down, then the screen line alone, exit 1, not interrupted', async () => {
    const started = startRun()
    const playground = await playgroundOf(started)
    const error = new Error('an invented drawing failure')
    crashViewer(playground, error)
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(
      line(`${command}: the screen failed`),
    )
  })
})

describe('the run through the entry point', () => {
  it.each([
    { shown: 'a TTY', env: {}, mode: 'full-screen' },
    {
      shown: 'a TTY with NO_COLOR',
      env: { NO_COLOR: '1' },
      mode: 'full-screen, no colour, typed input',
    },
  ] as const)(
    'with no option, on $shown: the Playground in its mode; Escape exits 0, nothing written',
    async ({ env, mode }) => {
      const started = startCommand([], { env })
      const playground = await playgroundOf(started)
      expect(started.screen.screens.map((each) => each.mode)).toEqual([mode])
      if (mode !== 'full-screen')
        expect(colourParameters(playground.frame())).toEqual([])
      playground.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
      expect(started.terminal.stderr()).toBe('')
    },
  )

  it('Ctrl+C: exit 0, nothing written', async () => {
    const started = startCommand([])
    const playground = await playgroundOf(started)
    playground.stdin.write(CTRL_C)
    expect(await ended(started)).toBe(0)
    expect(started.terminal.stderr()).toBe('')
  })

  it('the Catalogue cannot be read for the opening Readout: its one line, exit 1, nothing drawn', async () => {
    const started = startCommand([], {
      prepare: (catalogue) => catalogue.fail(),
    })
    expect(await ended(started)).toBe(1)
    expect(started.screen.screens).toEqual([])
    expect(started.terminal.stderr()).toBe(catalogueLine)
  })
})
