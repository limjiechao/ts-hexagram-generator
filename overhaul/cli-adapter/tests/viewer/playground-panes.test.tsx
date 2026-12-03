import { transformationReadoutFor } from '@hexagram/application/consultation-readout'
import type { ScriptureCatalogue } from '@hexagram/application/scripture-catalogue'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { LinePosition } from '@hexagram/oracle/line-position'
import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CommandIo } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import { playgroundFullScreenRun } from '#src/commands/playground-full-screen.js'
import { lineGlyph } from '#src/readout/figure-rows.js'
import {
  exploredInkSections,
  type ExploredSections,
} from '#src/readout/ink-sections.js'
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
  physicalKeyHints,
  tabLabels,
} from '#src/viewer/viewer-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
  deferred,
  fullScreenTerminal,
} from '../support/full-screen-terminal.js'
import {
  colourParameters,
  fitsTerminal,
  plainFrame,
  renderAt,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { ESCAPE } from '../support/keystrokes.js'
import {
  lineCell,
  lineRowIn,
  linesPaneLabel,
  linesPaneText,
  paneIn,
  paneOf,
  positionLabel,
  readoutPaneLabel,
} from '../support/playground-panes.js'
import { inkSectionsFixture } from '../support/readout-cases.js'
import { untouchedPorts } from '../support/untouched-ports.js'

// The Playground's screen (CLI manual, section 6.6, and its preamble): the
// title, two stacked bordered panes, the Lines pane on top, and each pane's
// key line over the note that nothing is kept. The active pane's border is
// double, the inactive one's round and dim, so the cue holds without
// colour (ADR-0010). The Lines pane draws the Readout's Transformation tab's
// Figures without its heading, the chosen Line marked `› `, and its names
// once the Readout is built; it pans on its own on a narrow terminal, and
// on a short one leaves out its names before a notice replaces both panes.
//
// First the screen, drawn by ink-testing-library over invented sections and
// steps the test controls; then the run, `playgroundFullScreenRun` over the
// bundled Catalogue, where the names come from. Every key waits for a
// witness (ADR-0012); no bin is run.

// Ink's colour library reads FORCE_COLOR once, when first loaded; the
// package's test script sets it, and this sets it too for a bare `vitest
// run`, so a row without colour proves the colour is left out.
await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

/** The Lines pane's key line, word for word. */
const linesKeyLine =
  '↑↓ focus · Space flip · ←/→ cycle · 6-9 type · Del erase · r reset · Esc quit'

const linePositions: readonly LinePosition[] = [1, 2, 3, 4, 5, 6]

/** The Line Value each Line Value's Changed Line takes. */
const changedValues: Readonly<Record<LineValue, LineValue>> = {
  6: 7,
  7: 7,
  8: 8,
  9: 8,
}

const tabBarStart = numberedTabLabel(1, tabLabels.transformation)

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

// --- Styles -------------------------------------------------------------

interface Style {
  readonly dim: boolean
  /** The SGR foreground colour, e.g. 36 for cyan; undefined for none. */
  readonly foreground: number | undefined
}

// oxlint-disable-next-line no-control-regex
const sgrAtStart = /^\u001B\[([\d;]*)m/u

/**
 * The style each character of a drawn row is shown in, indexed as the row
 * is without its escape codes.
 */
function stylesOf(raw: string): readonly Style[] {
  const styles: Style[] = []
  let dim = false
  let foreground: number | undefined
  let at = 0
  while (at < raw.length) {
    const code = sgrAtStart.exec(raw.slice(at))
    if (code === null) {
      styles.push({ dim, foreground })
      at += 1
      continue
    }
    at += code[0].length
    const parameters = (code[1] ?? '')
      .split(';')
      .map((each) => (each === '' ? 0 : Number(each)))
    for (let index = 0; index < parameters.length; index += 1) {
      const parameter = parameters[index] ?? 0
      switch (parameter) {
        case 0:
          dim = false
          foreground = undefined
          break
        case 2:
          dim = true
          break
        case 22:
          dim = false
          break
        case 39:
          foreground = undefined
          break
        case 38:
        case 48: {
          // An extended colour: 5;n or 2;r;g;b follow.
          if (parameter === 38) foreground = 38
          index += parameters[index + 1] === 5 ? 2 : 4
          break
        }
        default:
          if (
            (parameter >= 30 && parameter <= 37) ||
            (parameter >= 90 && parameter <= 97)
          )
            foreground = parameter
      }
    }
  }
  return styles
}

/** The style of the `nth` character of frame row `row`, as drawn. */
function styleAt(frame: string, row: number, column: number): Style {
  const style = stylesOf(frame.split('\n')[row] ?? '')[column]
  if (style === undefined)
    throw new Error(`row ${String(row)} has no character ${String(column)}`)
  return style
}

/** Every character of `text` where it first stands in frame row `row`. */
function stylesOfText(
  frame: string,
  row: number,
  text: string,
  from = 0,
): readonly Style[] {
  const plain = plainFrame(frame).split('\n')[row] ?? ''
  const start = plain.indexOf(text, from)
  if (start === -1)
    throw new Error(`row ${String(row)} shows no ${text}: ${plain}`)
  return stylesOf(frame.split('\n')[row] ?? '').slice(
    start,
    start + text.length,
  )
}

// --- The screen ---------------------------------------------------------

/** Invented sections standing for the Readout of `transformation`. */
function invented(
  transformation: Transformation,
  transformationWidth = 0,
): ExploredSections {
  const named = transformation.join('')
  return {
    transformation: [
      `TRANSFORMATION ${named}`,
      ...(transformationWidth > 0 ? ['='.repeat(transformationWidth)] : []),
    ].join('\n'),
    standing: [
      `STANDING ${named}`,
      ...Array.from(
        { length: 3 },
        (_, index) => `standing ${named} row ${String(index + 1)}`,
      ),
    ].join('\n'),
    emerging: `EMERGING ${named}\nemerging ${named}`,
  }
}

type Readout = PlaygroundSteps['readout']

/** A SIGINT listener's place: no row here sends one. */
function noListener(): void {}

const mountedScreens: { readonly unmount: () => void }[] = []

afterEach(() => {
  for (const each of mountedScreens.splice(0)) each.unmount()
})

/** Draws the Playground at `columns` by `rows` and waits for its keys. */
async function mountPlayground(
  options: {
    readonly columns?: number
    readonly rows?: number
    readonly colour?: boolean
    readonly transformationWidth?: number
  } = {},
) {
  const onReady = vi.fn()
  const onReadoutShown = vi.fn()
  const onEnd = vi.fn<(ending: PlaygroundEnding) => void>()
  const width = options.transformationWidth ?? 0
  const readout = vi.fn<Readout>((transformation) =>
    Promise.resolve({
      outcome: 'built',
      sections: invented(transformation, width),
    }),
  )
  const props: PlaygroundProps = {
    opening: invented([7, 7, 7, 7, 7, 7], width),
    steps: { readout },
    colour: options.colour ?? true,
    wrapWidth: 120,
    signals: { on: noListener, off: noListener },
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
    onEnd,
    onReadoutShown,
    frame,
    plain,
    lines: (): readonly string[] => plain().split('\n'),
  }
}

type Mounted = Awaited<ReturnType<typeof mountPlayground>>

/** Waits until the pane labelled `label` is drawn with a `border` border. */
async function borderShown(
  screen: Mounted,
  label: string,
  border: 'double' | 'round',
): Promise<void> {
  await waitFor(() =>
    expect(paneIn(screen.lines(), label)?.border).toBe(border),
  )
}

/** The frame row holding Line `position` in the Lines pane. */
function lineRowAt(screen: Mounted, position: LinePosition): number {
  const lines = screen.lines()
  const pane = paneOf(lines, linesPaneLabel)
  const at = lines.findIndex(
    (each, index) =>
      index > pane.top &&
      index < pane.bottom &&
      each.includes(positionLabel(position)),
  )
  if (at === -1)
    throw new Error(`the Lines pane shows no Line ${String(position)}`)
  return at
}

/** The key line: the footer's row just above the note. */
function keyLineOf(lines: readonly string[]): string {
  const note = lines.findIndex((each) => each.includes(playgroundNote))
  if (note < 1) throw new Error('no note drawn')
  return (lines[note - 1] ?? '').trim()
}

describe('the title', () => {
  it('is `Playground`, on the first row, alone', async () => {
    expect(playgroundTitle).toBe('Playground')
    const screen = await mountPlayground()
    const lines = screen.lines()
    expect(lines.find((each) => each.trim() !== '')?.trim()).toBe('Playground')
  })
})

describe('the two panes', () => {
  it('are stacked, the Lines pane on top, the Readout pane with its tabs below, then the key line and the note', async () => {
    const screen = await mountPlayground()
    expect(fitsTerminal(screen.frame(), 120, 40)).toBe(true)
    const lines = screen.lines()
    const linesPane = paneOf(lines, linesPaneLabel)
    const readout = paneOf(lines, readoutPaneLabel)
    const at = (text: string): number =>
      lines.findIndex((each) => each.includes(text))
    const order = [
      linesPane.top,
      linesPane.bottom,
      readout.top,
      at(tabBarStart),
      at('STANDING 777777'),
      readout.bottom,
      at(linesKeyLine),
      at(playgroundNote),
    ]
    expect(order.every((index) => index >= 0)).toBe(true)
    expect(order).toEqual(order.toSorted((left, right) => left - right))
    expect(new Set(order).size).toBe(order.length)
  })

  it('as it opens, the Lines pane is active, double-bordered, and the Readout pane round-bordered', async () => {
    const screen = await mountPlayground()
    const lines = screen.lines()
    const linesPane = paneOf(lines, linesPaneLabel)
    expect(linesPane.border).toBe('double')
    expect(linesPane.topEdge).toMatch(/^╔═+ Lines · E ═+╗$/u)
    expect(linesPane.bottomEdge).toMatch(/^╚═+╝$/u)
    for (const side of linesPane.sides) expect(side).toMatch(/^║.*║$/u)
    const readout = paneOf(lines, readoutPaneLabel)
    expect(readout.border).toBe('round')
    expect(readout.topEdge).toMatch(/^╭─+ Readout · V ─+╮$/u)
    expect(readout.bottomEdge).toMatch(/^╰─+╯$/u)
    for (const side of readout.sides) expect(side).toMatch(/^│.*│$/u)
  })

  it('V makes the Readout pane active, its border double, the Lines pane’s round; E makes the Lines pane active again', async () => {
    const screen = await mountPlayground()
    await press(screen, 'V')
    await borderShown(screen, readoutPaneLabel, 'double')
    let lines = screen.lines()
    expect(paneOf(lines, readoutPaneLabel).topEdge).toMatch(
      /^╔═+ Readout · V ═+╗$/u,
    )
    expect(paneOf(lines, linesPaneLabel).border).toBe('round')
    expect(paneOf(lines, linesPaneLabel).topEdge).toMatch(
      /^╭─+ Lines · E ─+╮$/u,
    )
    await press(screen, 'E')
    await borderShown(screen, linesPaneLabel, 'double')
    lines = screen.lines()
    expect(paneOf(lines, readoutPaneLabel).border).toBe('round')
  })

  it('without colour, the border’s style still tells the active pane, and nothing is coloured', async () => {
    const screen = await mountPlayground({ colour: false })
    expect(colourParameters(screen.frame())).toEqual([])
    expect(paneOf(screen.lines(), linesPaneLabel).border).toBe('double')
    expect(paneOf(screen.lines(), readoutPaneLabel).border).toBe('round')
    await press(screen, 'V')
    await borderShown(screen, readoutPaneLabel, 'double')
    expect(paneOf(screen.lines(), linesPaneLabel).border).toBe('round')
    expect(colourParameters(screen.frame())).toEqual([])
  })

  it('with colour, the active pane’s border is cyan; the inactive pane’s border and label are dim, its text not', async () => {
    const screen = await mountPlayground()
    const check = (active: string, inactive: string, inactiveText: string) => {
      const frame = screen.frame()
      const lines = screen.lines()
      const on = paneOf(lines, active)
      const off = paneOf(lines, inactive)
      const onEdge = lines[on.top] ?? ''
      const offEdge = lines[off.top] ?? ''
      const onCorner = styleAt(frame, on.top, onEdge.indexOf('╔'))
      expect(onCorner).toEqual({ dim: false, foreground: 36 })
      const onLabel = stylesOfText(frame, on.top, active)
      for (const style of onLabel) expect(style.dim).toBe(false)
      const offCorner = styleAt(frame, off.top, offEdge.indexOf('╭'))
      expect(offCorner.dim).toBe(true)
      expect(offCorner.foreground).not.toBe(36)
      for (const style of stylesOfText(frame, off.top, inactive))
        expect(style.dim).toBe(true)
      const textRow = lines.findIndex(
        (each, index) =>
          index > off.top && index < off.bottom && each.includes(inactiveText),
      )
      expect(textRow).toBeGreaterThan(off.top)
      for (const style of stylesOfText(frame, textRow, inactiveText))
        expect(style.dim).toBe(false)
    }
    check(linesPaneLabel, readoutPaneLabel, 'STANDING 777777')
    await press(screen, 'V')
    await borderShown(screen, readoutPaneLabel, 'double')
    check(readoutPaneLabel, linesPaneLabel, lineGlyph(7))
  })

  it('name E and V only on their top edges', async () => {
    const screen = await mountPlayground()
    for (const label of [linesPaneLabel, readoutPaneLabel])
      expect(
        screen.lines().filter((each) => each.includes(label)),
      ).toHaveLength(1)
  })
})

describe('the Lines pane: its Figures', () => {
  it('as it opens: the Hexagrams’ headings, then the six Lines at 7 directly under them, Line 6 at the top, no arrow, and no `recordLine` row', async () => {
    const screen = await mountPlayground()
    const text = linesPaneText(screen.lines())
    expect(text[0]).toMatch(/^ {2}Standing Hexagram +Emerging Hexagram$/u)
    for (const [index, position] of linePositions.toReversed().entries()) {
      const row = text[index + 1] ?? ''
      const indent = position === 1 ? '› ' : '  '
      expect(row).toMatch(
        new RegExp(
          `^${escaped(indent + lineCell(position, 7))} +${escaped(lineCell(position, 7))}$`,
          'u',
        ),
      )
    }
    expect(screen.plain()).not.toMatch(/Line \d {2}7 Young Yang/u)
    expect(screen.plain()).not.toContain('choose the Line')
  })

  it('a Moving Line’s row has an arrow to its Changed Line; a Line that does not move has none', async () => {
    const screen = await mountPlayground()
    await press(screen, '9', '6')
    await waitFor(() =>
      expect(screen.readout).toHaveBeenCalledWith([9, 6, 7, 7, 7, 7]),
    )
    await waitFor(() => {
      const lines = screen.lines()
      expect(lineRowIn(lines, 1)).toMatch(
        new RegExp(
          `^ {2}${escaped(lineCell(1, 9))}─+▶ ${escaped(lineCell(1, 8))}$`,
          'u',
        ),
      )
      expect(lineRowIn(lines, 2)).toMatch(
        new RegExp(
          `^ {2}${escaped(lineCell(2, 6))}─+▶ ${escaped(lineCell(2, 7))}$`,
          'u',
        ),
      )
      expect(lineRowIn(lines, 3)).toMatch(
        new RegExp(
          `^› ${escaped(lineCell(3, 7))} +${escaped(lineCell(3, 7))}$`,
          'u',
        ),
      )
    })
  })

  it.each([
    { colour: true, shown: 'with colour' },
    { colour: false, shown: 'without colour' },
  ])(
    '$shown, with no Moving Line the Emerging side of each Line is dim and the Standing side not; once a Line moves neither is',
    async ({ colour }) => {
      const screen = await mountPlayground({ colour })
      const sidesDim = (position: LinePosition, value: LineValue) => {
        const frame = screen.frame()
        const row = lineRowAt(screen, position)
        const standing = stylesOfText(frame, row, lineCell(position, value))
        const plain = screen.lines()[row] ?? ''
        const changed = changedValues[value]
        const emerging = stylesOfText(
          frame,
          row,
          lineCell(position, changed),
          plain.indexOf(lineCell(position, value)) + 1,
        )
        return {
          standing: standing.some((style) => style.dim),
          emerging: emerging.every((style) => style.dim),
          emergingAny: emerging.some((style) => style.dim),
        }
      }
      for (const position of linePositions) {
        const sides = sidesDim(position, 7)
        expect(sides.standing).toBe(false)
        expect(sides.emerging).toBe(true)
      }
      await press(screen, '9')
      await waitFor(() => expect(screen.onReadoutShown).toHaveBeenCalled())
      await waitFor(() => expect(sidesDim(1, 9).emergingAny).toBe(false))
      for (const position of [2, 3, 4, 5, 6] as const) {
        const sides = sidesDim(position, 7)
        expect(sides.standing).toBe(false)
        expect(sides.emergingAny).toBe(false)
      }
    },
  )
})

describe('the key lines', () => {
  it.each([80, 120])(
    'at %i columns, the Lines pane’s key line, whole on one row, over the note; the Readout pane’s once V is pressed; the Lines pane’s again on E',
    async (columns) => {
      const screen = await mountPlayground({ columns })
      expect(keyLineOf(screen.lines())).toBe(linesKeyLine)
      expect(screen.plain()).not.toContain(keyHints.readout)
      await press(screen, 'V')
      await waitFor(() =>
        expect(keyLineOf(screen.lines())).toBe(keyHints.readout),
      )
      expect(screen.plain()).not.toContain(linesKeyLine)
      expect(screen.plain()).toContain(playgroundNote)
      await press(screen, 'E')
      await waitFor(() => expect(keyLineOf(screen.lines())).toBe(linesKeyLine))
    },
  )
})

describe('a narrow terminal: 40 columns', () => {
  /** The Lines pane's heading row, as drawn in its window. */
  const headingRow = (screen: Mounted): string =>
    linesPaneText(screen.lines())[0] ?? ''

  it('the frame fits; the Lines pane keeps its borders, its rows cut at its window', async () => {
    const screen = await mountPlayground({ columns: 40 })
    expect(fitsTerminal(screen.frame(), 40, 40)).toBe(true)
    const pane = paneOf(screen.lines(), linesPaneLabel)
    expect(pane.topEdge).toMatch(/^╔.*╗$/u)
    expect(pane.bottomEdge).toMatch(/^╚═+╝$/u)
    for (const side of pane.sides) expect(side).toMatch(/^║.*║$/u)
    expect(headingRow(screen)).toMatch(/^ {2}Standing Hexagram/u)
    expect(lineRowIn(screen.lines(), 1).startsWith(`› ${lineCell(1, 7)}`)).toBe(
      true,
    )
  })

  it('> pans the Lines pane while it is active, and < pans it back', async () => {
    const screen = await mountPlayground({ columns: 40 })
    const unpanned = headingRow(screen)
    await press(screen, '>')
    await waitFor(() => expect(headingRow(screen)).not.toBe(unpanned))
    expect(fitsTerminal(screen.frame(), 40, 40)).toBe(true)
    await press(screen, '<')
    await waitFor(() => expect(headingRow(screen)).toBe(unpanned))
  })

  it('with the Lines pane active, the key line’s row ends with its whole pan status, whose first column grows on >', async () => {
    const screen = await mountPlayground({ columns: 40 })
    const panStatus = /◀ (\d+)–(\d+) of (\d+) ▶$/u
    const firstShown = (): number => {
      const match = panStatus.exec(keyLineOf(screen.lines()))
      if (match === null)
        throw new Error('the key line ends with no pan status')
      return Number(match[1])
    }
    const before = firstShown()
    await press(screen, '>')
    await waitFor(() => expect(firstShown()).toBeGreaterThan(before))
  })

  it('the Lines pane’s pan is its own: < and > in the Readout pane pan the Readout, and E finds the Lines pane as it was left', async () => {
    const screen = await mountPlayground({
      columns: 40,
      transformationWidth: 100,
    })
    const unpanned = headingRow(screen)
    await press(screen, '>')
    await waitFor(() => expect(headingRow(screen)).not.toBe(unpanned))
    const panned = headingRow(screen)
    await press(screen, 'V', '1')
    await waitFor(() =>
      expect(screen.plain()).toContain('TRANSFORMATION 777777'),
    )
    await press(screen, '>')
    await waitFor(() =>
      expect(screen.plain()).not.toContain('TRANSFORMATION 777777'),
    )
    expect(headingRow(screen)).toBe(panned)
    await press(screen, '<')
    await waitFor(() =>
      expect(screen.plain()).toContain('TRANSFORMATION 777777'),
    )
    expect(headingRow(screen)).toBe(panned)
    await press(screen, 'E')
    await borderShown(screen, linesPaneLabel, 'double')
    expect(headingRow(screen)).toBe(panned)
    await press(screen, '<')
    await waitFor(() => expect(headingRow(screen)).toBe(unpanned))
  })
})

// --- The run ------------------------------------------------------------

/**
 * The bundled Catalogue, which a row can hold: once `hold` is called every
 * use waits for `release`.
 */
function holdableCatalogue() {
  let holding = false
  const started = deferred()
  const released = deferred()
  const use = async <T,>(answer: () => Promise<T>): Promise<T> => {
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
    hold: () => {
      holding = true
    },
    started: started.promise,
    release: released.settle,
  }
}

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

interface Started {
  readonly playground: MountedScreen
  readonly catalogue: ReturnType<typeof holdableCatalogue>
  readonly running: Promise<FullScreenOutcome>
}

/**
 * Starts `playgroundFullScreenRun` at `columns` by `rows`, in the mode
 * `NO_COLOR` gives, and waits for its screen to have its keys.
 */
async function startRun(
  columns: number,
  rows: number,
  env: CommandIo['env'] = {},
): Promise<Started> {
  const log: string[] = []
  const screen = recordingMount({ columns, rows }, log)
  recordingMounts.push(screen)
  const terminal = fullScreenTerminal(env, screen, log)
  const catalogue = holdableCatalogue()
  const ports = untouchedPorts([], { scriptureCatalogue: catalogue.catalogue })
  const mode =
    env.NO_COLOR === undefined
      ? ('full-screen' as const)
      : ('full-screen, no colour, typed input' as const)
  const running = playgroundFullScreenRun(
    terminal.io,
    ports,
    defaultReadingPreference,
    mode,
  )
  const playground = await screen.mounted()
  await waitForReady(playground.onReady)
  return { playground, catalogue, running }
}

/** Quits with Escape and checks the run ends as quit, exit 0. */
async function quit(started: Started): Promise<void> {
  started.playground.stdin.write(ESCAPE)
  expect(await started.running).toEqual({ exitCode: 0, interrupted: false })
}

/**
 * Closes the typing run the row's digits opened by making the Readout pane
 * active, since Escape with a run open reverts it (CLI manual, section 6.6),
 * then quits with Escape there.
 */
async function quitWithRunOpen(started: Started): Promise<void> {
  await press(started.playground, 'V')
  await waitFor(() =>
    expect(started.playground.plain()).toContain(keyHints.readout),
  )
  await quit(started)
}

/**
 * What the Lines pane draws of a Transformation tab, `tab`: the tab's grid
 * without its `TRANSFORMATION:` heading, the six Line rows directly under
 * the Hexagrams' headings, the chosen Line's indent `› `, a blank, then the
 * names.
 */
function linesPaneFrom(tab: string, chosen: LinePosition): readonly string[] {
  const rows = plainFrame(tab)
    .split('\n')
    .map((each) => each.trimEnd())
  // The tab: its heading, a blank, the Hexagrams' headings, a blank, the
  // six Lines, a blank, the names.
  expect(rows[0]).toBe('TRANSFORMATION:')
  expect([rows[1], rows[3], rows[10]]).toEqual(['', '', ''])
  const lineRows = rows
    .slice(4, 10)
    .map((each, index) => (6 - index === chosen ? `› ${each.slice(2)}` : each))
  return [rows[2] ?? '', ...lineRows, '', ...rows.slice(11)]
}

/** The names the Lines pane draws of a Transformation tab: its last rows. */
const namesOf = (tab: string): readonly string[] =>
  linesPaneFrom(tab, 1).slice(8)

/** The Transformation tab of `transformation`'s Readout, without colour. */
async function transformationTabOf(
  transformation: Transformation,
): Promise<string> {
  const readout = await transformationReadoutFor(
    { scriptureCatalogue: bundledScriptureCatalogue },
    transformation,
    defaultReadingPreference,
  )
  return exploredInkSections(readout, { colour: false }).transformation
}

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
] as const satisfies readonly {
  readonly shown: string
  readonly fixture: string
  readonly transformation: Transformation
}[]

/** Whether the Lines pane, as drawn, holds any of the names. */
const namesShown = (lines: readonly string[]): boolean =>
  linesPaneText(lines).some(
    (each) => each.includes('Upper:') || each.includes('Lower:'),
  )

describe('the run: the Lines pane’s Figures and names', () => {
  it('as it opens: 乾之乾’s Transformation tab, without its heading, Line 1 chosen', async () => {
    const started = await startRun(160, 60)
    const expected = linesPaneFrom(
      inkSectionsFixture('ink-recorded-day.json').transformation,
      1,
    )
    expect(linesPaneText(started.playground.plain().split('\n'))).toEqual(
      expected,
    )
    await quit(started)
  })

  it.each(exploredCases)(
    '$shown, set Line by Line: the Transformation tab’s grid, without its heading, once its Readout is built',
    async ({ fixture, transformation }) => {
      const started = await startRun(160, 60)
      await press(started.playground, ...transformation.map(String))
      const expected = linesPaneFrom(
        inkSectionsFixture(fixture).transformation,
        6,
      )
      await waitFor(() =>
        expect(linesPaneText(started.playground.plain().split('\n'))).toEqual(
          expected,
        ),
      )
      await quitWithRunOpen(started)
    },
  )

  it('the Lines change at once; the names stay the Readout shown’s, as drawn, until the new one is built, then catch up', async () => {
    const started = await startRun(160, 60)
    const before = await transformationTabOf([7, 7, 7, 7, 7, 7])
    const after = await transformationTabOf([9, 7, 7, 7, 7, 7])
    started.catalogue.hold()
    started.playground.stdin.write('9')
    await started.catalogue.started
    const lines = (): readonly string[] =>
      started.playground.plain().split('\n')
    const pending = linesPaneFrom(after, 2)
    await waitFor(() =>
      expect(linesPaneText(lines()).slice(0, 7)).toEqual(pending.slice(0, 7)),
    )
    await yieldMacrotask()
    expect(linesPaneText(lines()).slice(7)).toEqual(['', ...namesOf(before)])
    started.catalogue.release()
    await waitFor(() => expect(linesPaneText(lines())).toEqual(pending))
    await quitWithRunOpen(started)
  })

  it('without colour, with no Moving Line the Emerging Hexagram’s names are dim and the Standing Hexagram’s not; once a Line moves, neither', async () => {
    const started = await startRun(160, 60, { NO_COLOR: '1' })
    const { playground } = started
    /** Whether the name rows' Standing and Emerging cells are dim. */
    const namesDim = (name: string) => {
      const frame = playground.frame()
      const lines = playground.plain().split('\n')
      const pane = paneOf(lines, linesPaneLabel)
      const row = lines.findIndex(
        (each, index) =>
          index > pane.top && index < pane.bottom && each.includes(name),
      )
      expect(row).toBeGreaterThan(pane.top)
      const standing = stylesOfText(frame, row, name)
      const emerging = stylesOfText(
        frame,
        row,
        name,
        (lines[row] ?? '').indexOf(name) + name.length,
      )
      return {
        standing: standing.some((style) => style.dim),
        emerging: emerging.every((style) => style.dim),
        emergingAny: emerging.some((style) => style.dim),
      }
    }
    // 乾之乾: each name row the same on both sides.
    for (const name of ['#1 乾', 'Upper: 乾', 'Lower: 乾']) {
      const dim = namesDim(name)
      expect(dim.standing).toBe(false)
      expect(dim.emerging).toBe(true)
    }
    const moved = linesPaneFrom(
      await transformationTabOf([9, 7, 7, 7, 7, 7]),
      2,
    )
    playground.stdin.write('9')
    await waitFor(() => expect(playground.onReadoutShown).toHaveBeenCalled())
    await waitFor(() =>
      expect(linesPaneText(playground.plain().split('\n'))).toEqual(moved),
    )
    const frame = playground.frame()
    const lines = playground.plain().split('\n')
    const pane = paneOf(lines, linesPaneLabel)
    for (let row = pane.top + 1; row < pane.bottom; row += 1)
      for (const style of stylesOf(frame.split('\n')[row] ?? ''))
        expect(style.dim).toBe(false)
    await quitWithRunOpen(started)
  })
})

describe('the run: a short terminal', () => {
  it('at 80 columns by 40 rows, the Lines pane shows its names', async () => {
    const started = await startRun(80, 40)
    expect(fitsTerminal(started.playground.frame(), 80, 40)).toBe(true)
    expect(namesShown(started.playground.plain().split('\n'))).toBe(true)
    await quit(started)
  })

  it('at 80 by 24, both panes are drawn, the Readout pane with at least 3 rows of its text', async () => {
    const started = await startRun(80, 24)
    const { playground } = started
    expect(fitsTerminal(playground.frame(), 80, 24)).toBe(true)
    const lines = playground.plain().split('\n')
    paneOf(lines, linesPaneLabel)
    paneOf(lines, readoutPaneLabel)
    expect(lineRowIn(lines, 6)).toContain(lineCell(6, 7))
    expect(lineRowIn(lines, 1)).toContain(lineCell(1, 7))
    // The Readout's scroll status shows only once its pane is active.
    expect(playground.plain()).not.toMatch(/▲ .* ▼/u)
    await press(playground, 'V')
    await waitFor(() => expect(playground.plain()).toContain(keyHints.readout))
    const status = textRowsShown(playground.plain())
    expect(status).toBeGreaterThanOrEqual(3)
    await quit(started)
  })

  it('shorter, the Lines pane leaves out its names first, once keeping them would leave the Readout pane fewer than 3 rows of its text; a notice naming the rows needed replaces both panes only once the Readout pane would show fewer than 3', async () => {
    const heights = Array.from({ length: 33 }, (_, index) => 40 - index)
    const drawn: {
      readonly rows: number
      readonly panes: boolean
      readonly names: boolean
      readonly plain: string
    }[] = []
    for (const rows of heights) {
      const started = await startRun(80, rows)
      const { playground } = started
      expect(fitsTerminal(playground.frame(), 80, rows)).toBe(true)
      const plain = playground.plain()
      const lines = plain.split('\n')
      const panes =
        paneIn(lines, linesPaneLabel) !== undefined &&
        paneIn(lines, readoutPaneLabel) !== undefined
      drawn.push({ rows, panes, names: panes && namesShown(lines), plain })
      await quit(started)
    }
    const fewest = Math.min(
      ...drawn.filter((each) => each.panes).map((each) => each.rows),
    )
    expect(fewest).toBeLessThanOrEqual(24)
    expect(fewest).toBeGreaterThan(8)
    expect(drawn.map(({ rows, panes }) => ({ rows, panes }))).toEqual(
      heights.map((rows) => ({ rows, panes: rows >= fewest })),
    )
    // The names, once left out as the rows fall, stay out.
    const names = drawn.map((each) => each.names)
    expect(names[0]).toBe(true)
    const firstWithout = names.indexOf(false)
    expect(firstWithout).toBeGreaterThan(0)
    expect(names.slice(firstWithout).every((each) => !each)).toBe(true)
    const fewestWithNames = heights[firstWithout - 1] ?? 0
    expect(fewestWithNames).toBeGreaterThan(fewest)
    // Each notice names the rows there are and the rows needed.
    for (const { rows, panes, plain } of drawn) {
      if (panes) continue
      expect(plain).toContain(
        `This terminal is ${String(rows)} rows tall; the Playground needs at least ${String(fewest)}.`,
      )
      expect(plain).toContain('Make it taller to go on. Nothing is lost.')
    }
    // The fewest rows with the names, and the fewest that draw both panes
    // without them: each leaves the Readout pane exactly 3 rows of text.
    for (const rows of [fewestWithNames, fewest]) {
      const started = await startRun(80, rows)
      const { playground } = started
      const lines = playground.plain().split('\n')
      expect(namesShown(lines)).toBe(rows === fewestWithNames)
      for (const position of linePositions)
        expect(lineRowIn(lines, position)).toContain(lineCell(position, 7))
      await press(playground, 'V')
      await waitFor(() =>
        expect(playground.plain()).toContain(keyHints.readout),
      )
      expect(textRowsShown(playground.plain())).toBe(3)
      await quit(started)
    }
  })

  it('the notice replaces both panes and the key line is the too-short one; Escape quits', async () => {
    const started = await startRun(80, 10)
    const { playground } = started
    const plain = playground.plain()
    expect(fitsTerminal(playground.frame(), 80, 10)).toBe(true)
    expect(plain).not.toContain(linesPaneLabel)
    expect(plain).not.toContain(readoutPaneLabel)
    expect(plain).not.toContain(tabBarStart)
    expect(plain).not.toContain(linesKeyLine)
    expect(plain).toContain(physicalKeyHints.tooShort)
    await quit(started)
  })

  it('during the notice 8 and V change nothing; once the terminal is taller, the panes are back with the Lines as set and the Lines pane active', async () => {
    const started = await startRun(80, 40)
    const { playground } = started
    await press(playground, '9', '6')
    await waitFor(() =>
      expect(lineRowIn(playground.plain().split('\n'), 2).slice(2)).toMatch(
        new RegExp(`^${escaped(lineCell(2, 6))}`, 'u'),
      ),
    )
    playground.resizeTo(80, 10)
    await waitFor(() => {
      expect(playground.plain()).toContain(physicalKeyHints.tooShort)
      expect(playground.plain()).not.toContain(linesPaneLabel)
    })
    // While the notice shows, only Escape and Ctrl+C act.
    await press(playground, '8', 'V')
    playground.resizeTo(80, 40)
    await waitFor(() => {
      const lines = playground.plain().split('\n')
      expect(lineRowIn(lines, 1).slice(2)).toMatch(
        new RegExp(`^${escaped(lineCell(1, 9))}`, 'u'),
      )
      expect(lineRowIn(lines, 2).slice(2)).toMatch(
        new RegExp(`^${escaped(lineCell(2, 6))}`, 'u'),
      )
      expect(lineRowIn(lines, 3).slice(0, 2)).toBe('› ')
      expect(lineRowIn(lines, 3).slice(2)).toMatch(
        new RegExp(`^${escaped(lineCell(3, 7))}`, 'u'),
      )
      expect(paneOf(lines, linesPaneLabel).border).toBe('double')
    })
    await quitWithRunOpen(started)
  })
})

/** The Readout pane's text rows shown, read from its scroll status. */
function textRowsShown(plain: string): number {
  const match = /▲ (\d+)–(\d+) of (\d+) ▼/u.exec(plain)
  if (match === null) throw new Error('no scroll status shown')
  return Number(match[2]) - Number(match[1]) + 1
}

/** `text` as a regular expression matching it literally. */
function escaped(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)
}
