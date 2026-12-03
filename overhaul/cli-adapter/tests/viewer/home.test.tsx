import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { ScriptureCatalogue } from '@hexagram/application/scripture-catalogue'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import { isUtcOffset } from '@hexagram/consultation-journal/divined-at'
import type { LineValue } from '@hexagram/oracle/line-value'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import * as homeCommand from '#src/commands/hexagram.js'
import {
  homeFullScreenRun,
  type HomeOptions,
} from '#src/commands/home-full-screen.js'
import { lineGlyph } from '#src/readout/figure-rows.js'
import {
  homeItems,
  type HomeEnding,
  type HomeItem,
} from '#src/viewer/home-flow.js'
import {
  homeIdentity,
  homeItemLabels,
  homeItemNotes,
  homeKeyHints,
  tooShortForPhysical,
} from '#src/viewer/home-wording.js'
import { Home, type HomeProps } from '#src/viewer/home.js'
import { recordTitle } from '#src/viewer/journal-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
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
  ARROW_UP,
  CTRL_C,
  ENTER,
  ESCAPE,
} from '../support/keystrokes.js'
import { brokenPipe } from '../support/plain-casting-ports.js'
import { linesPaneLabel } from '../support/playground-panes.js'
import { recordedCatalogue } from '../support/recorded-catalogue.js'
import { untouchedPorts } from '../support/untouched-ports.js'

// `hexagram`'s Home (CLI manual, section 6.2; ADR-0014), in two parts.
// First the screen, `Home`, drawn by ink-testing-library: the banner's
// identity lines, the menu, its footer and its keys. Then the run,
// `homeFullScreenRun` and the command's entry point, driven in process on
// a recording terminal over ports that fail the row if touched, save the
// bundled Catalogue, recorded, and those an item it opens needs: Home
// itself reads only the Catalogue, for its banner's names, once before its
// menu, and each item is its own command's run, here the real ones, so
// their lines name their own command. Every key waits for a witness (ADR-0012); no bin is run.
// The hand-off to each item, over fake runs, is `home-handoff.test.tsx`'s.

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

async function press(
  target: { readonly stdin: { readonly write: (data: string) => void } },
  ...keys: readonly string[]
): Promise<void> {
  for (const key of keys) {
    target.stdin.write(key)
    await yieldMacrotask()
  }
}

/** The keys that move the focus from Virtual Division to `item`. */
function downTo(item: HomeItem): readonly string[] {
  return Array.from({ length: homeItems.indexOf(item) }, () => ARROW_DOWN)
}

const adr0014 = readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    '..',
    'docs',
    'adr',
    '0014-product-identity.md',
  ),
  'utf8',
)

// --- The screen -------------------------------------------------------------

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

async function mountHome(
  options: {
    readonly focus?: HomeItem
    readonly colour?: boolean
    readonly animated?: boolean
    readonly bannerIntervalMs?: number
    readonly random?: () => number
    readonly bannerPace?: { readonly halfMs: number; readonly beatMs: number }
    readonly columns?: number
    readonly rows?: number
  } = {},
) {
  const interrupts = interruptSource()
  const onReady = vi.fn()
  const onEnd = vi.fn<(ending: HomeEnding) => void>()
  const props: HomeProps = {
    focus: options.focus,
    colour: options.colour ?? true,
    animated: options.animated ?? true,
    // A fixed `random`, so the banner draws the same Hexagram each time.
    random: options.random ?? (() => 0.3),
    bannerPace: options.bannerPace ?? {
      halfMs: options.bannerIntervalMs ?? 2160,
      beatMs: 108,
    },
    signals: interrupts.signals,
    onEnd,
    onReady,
  }
  const screen = await renderAt(
    <Home {...props} />,
    options.columns ?? 120,
    options.rows ?? 40,
  )
  mountedScreens.push(screen)
  await waitForReady(onReady)
  const frame = (): string => screen.lastFrame() ?? ''
  const plain = (): string => plainFrame(frame())
  return {
    ...screen,
    interrupts,
    onEnd,
    frame,
    plain,
    lines: (): readonly string[] => plain().split('\n'),
  }
}

type Mounted = Awaited<ReturnType<typeof mountHome>>

/** What an item's row draws before its label: its marker, if focused. */
function markerOf(plain: string, item: HomeItem): string {
  const label = homeItemLabels[item]
  const row = plain.split('\n').find((each) => each.includes(label))
  if (row === undefined) throw new Error(`no row shows ${label}`)
  return row.slice(0, row.indexOf(label))
}

/** The item whose row is marked: the one whose marker differs from the rest. */
function focusedIn(plain: string): HomeItem {
  const markers = homeItems.map((item) => markerOf(plain, item))
  const marked = homeItems.filter(
    (_item, index) =>
      markers.filter((marker) => marker === markers[index]).length === 1,
  )
  const [focused] = marked
  if (marked.length !== 1 || focused === undefined)
    throw new Error(`no one item is marked: ${JSON.stringify(markers)}`)
  return focused
}

describe('the screen: the banner', () => {
  it('shows ADR-0014’s three identity lines, each on a row of its own, in order', async () => {
    const identity = [
      homeIdentity.name,
      homeIdentity.tagline,
      homeIdentity.englishName,
    ]
    for (const text of identity) expect(adr0014).toContain(`**${text}**`)
    const screen = await mountHome()
    const rows = screen.lines().map((each) => each.trim())
    const at = identity.map((text) => rows.indexOf(text))
    expect(at.every((index) => index >= 0)).toBe(true)
    expect(at).toEqual(at.toSorted((left, right) => left - right))
  })

  it('stands still when not animated', async () => {
    const screen = await mountHome({
      animated: false,
      colour: false,
      bannerIntervalMs: 20,
    })
    const first = screen.frame()
    await yieldMacrotask(200)
    expect(screen.frame()).toBe(first)
  })

  it('moves when animated', async () => {
    const screen = await mountHome({ bannerIntervalMs: 20 })
    const first = screen.frame()
    await waitFor(() => expect(screen.frame()).not.toBe(first))
  })

  it('draws no colour with colour off', async () => {
    const screen = await mountHome({ colour: false, animated: false })
    expect(colourParameters(screen.frame())).toEqual([])
  })
})

/** These numbers in order, then 0.9, which moves no Line, ever after. */
function drawing(...numbers: readonly number[]): () => number {
  const left = [...numbers]
  return () => left.shift() ?? 0.9
}

/** Draws that give these Young Lines, Line Position 1 first. */
const young = (...values: readonly (7 | 8)[]): readonly number[] =>
  values.map((value) => (value === 7 ? 0.1 : 0.6))

/** The Line Value of each drawn row that shows a Line, top first. */
function drawnLines(plain: string): readonly LineValue[] {
  const values: readonly LineValue[] = [6, 7, 8, 9]
  return plain.split('\n').flatMap((row) => {
    const found = values.filter((value) => row.includes(lineGlyph(value)))
    return found.length === 1 ? found : []
  })
}

describe('the screen: the banner’s Hexagram, from the `random` it is given', () => {
  it.each([
    {
      shown: 'Lines 8 7 8 8 7 7 from Line 1, none moving, then Line 2 forced',
      draws: [...young(8, 7, 8, 8, 7, 7), 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.2],
      expected: [7, 7, 8, 8, 9, 8],
    },
    {
      shown: 'six Young yang Lines, each moving',
      draws: [...young(7, 7, 7, 7, 7, 7), 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
      expected: [9, 9, 9, 9, 9, 9],
    },
    {
      shown: 'six Young yin Lines, none moving, then Line 4 forced',
      draws: [...young(8, 8, 8, 8, 8, 8), 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.6],
      expected: [8, 8, 6, 8, 8, 8],
    },
  ] as const)(
    'without colour, still, it draws the pulsing half’s first frame, Moving Lines as 6 or 9 with their marks: $shown',
    async ({ draws, expected }) => {
      const screen = await mountHome({
        colour: false,
        animated: false,
        random: drawing(...draws),
        // A pace that would move the banner at once, were a timer running.
        bannerPace: { halfMs: 1, beatMs: 108 },
      })
      expect(drawnLines(screen.plain())).toEqual(expected)
      const first = screen.frame()
      await yieldMacrotask(300)
      expect(screen.frame()).toBe(first)
    },
  )
})

describe('the screen: the menu', () => {
  it('lists the six items in order, under the banner, Virtual Division focused and marked by text', async () => {
    const screen = await mountHome()
    const lines = screen.lines()
    const at = homeItems.map((item) =>
      lines.findIndex((each) => each.includes(homeItemLabels[item])),
    )
    expect(at.every((index) => index >= 0)).toBe(true)
    expect(at).toEqual(at.toSorted((left, right) => left - right))
    expect(
      lines.findIndex((each) => each.trim() === homeIdentity.englishName),
    ).toBeLessThan(at[0] ?? -1)
    expect(focusedIn(screen.plain())).toBe('virtual')
    expect(markerOf(screen.plain(), 'virtual').trim()).not.toBe('')
  })

  it('the footer shows the key hints over the focused item’s note', async () => {
    const screen = await mountHome()
    const lines = screen.lines()
    const hints = lines.findIndex((each) => each.includes(homeKeyHints))
    expect(hints).toBeGreaterThanOrEqual(0)
    expect(lines[hints + 1]).toContain(homeItemNotes.virtual)
    expect(homeKeyHints).toBe('↑↓ move · Enter choose · Esc quit')
  })

  it('↓ moves the focus and its note through every item, wrapping to the first', async () => {
    const screen = await mountHome()
    const order: readonly HomeItem[] = [...homeItems.slice(1), 'virtual']
    for (const item of order) {
      await press(screen, ARROW_DOWN)
      await waitFor(() => {
        expect(focusedIn(screen.plain())).toBe(item)
        expect(screen.plain()).toContain(homeItemNotes[item])
      })
    }
  })

  it('↑ wraps from the first item to the last', async () => {
    const screen = await mountHome()
    await press(screen, ARROW_UP)
    await waitFor(() => {
      expect(focusedIn(screen.plain())).toBe('explore')
      expect(screen.plain()).toContain(homeItemNotes.explore)
    })
  })

  it.each(homeItems)('opens with %s focused when given it', async (item) => {
    const screen = await mountHome({ focus: item })
    expect(focusedIn(screen.plain())).toBe(item)
    expect(screen.plain()).toContain(homeItemNotes[item])
  })

  it('on a terminal too short for it, keeps the footer and fits the terminal', async () => {
    const screen = await mountHome({ columns: 60, rows: 12 })
    await waitFor(() => {
      expect(fitsTerminal(screen.frame(), 60, 12)).toBe(true)
      expect(screen.plain()).toContain(homeKeyHints)
      expect(screen.plain()).toContain(homeItemNotes.virtual)
    })
  })

  it('draws no control character but the line break, in its wording or its frame', async () => {
    for (const text of [
      ...Object.values(homeIdentity),
      ...Object.values(homeItemLabels),
      ...Object.values(homeItemNotes),
      homeKeyHints,
      tooShortForPhysical(31),
    ])
      expect(text).not.toMatch(controlCharacter)
    const screen = await mountHome({ animated: false })
    expect(screen.plain()).not.toMatch(controlCharacter)
  })
})

describe('the screen: a footer note too wide for the terminal', () => {
  /** The footer's bottom line, the row under the key hints, its padding trimmed. */
  function bottomLine(screen: Mounted): string {
    const lines = screen.lines()
    const hints = lines.findIndex((each) => each.includes(homeKeyHints))
    if (hints === -1) throw new Error('no key hints shown')
    return (lines[hints + 1] ?? '').trim()
  }

  it('at 60 columns, Record’s note is cut at its end, its start kept', async () => {
    const screen = await mountHome({ columns: 60, rows: 40 })
    await press(screen, ...downTo('record'))
    await waitFor(() => expect(focusedIn(screen.plain())).toBe('record'))
    const shown = bottomLine(screen)
    expect(shown.startsWith(homeItemNotes.record.slice(0, 20))).toBe(true)
    expect(shown).not.toContain(homeItemNotes.record.slice(-12))
  })

  it('at 60 columns, Physical Division’s too-short note is cut at its end, its start kept', async () => {
    const screen = await mountHome({ columns: 60, rows: 31 })
    await press(screen, ...downTo('physical'))
    screen.stdin.write(ENTER)
    const noteStart = tooShortForPhysical(31).slice(0, 20)
    await waitFor(() => expect(screen.plain()).toContain(noteStart))
    const shown = bottomLine(screen)
    expect(shown.startsWith(noteStart)).toBe(true)
    expect(shown).not.toContain(tooShortForPhysical(31).slice(-12))
  })
})

describe('the screen: choosing and quitting', () => {
  it.each(homeItems)('Enter on %s ends Home with it chosen', async (item) => {
    const screen = await mountHome()
    await press(screen, ...downTo(item))
    await waitFor(() => expect(focusedIn(screen.plain())).toBe(item))
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({ ending: 'chosen', item }),
    )
    expect(screen.onEnd).toHaveBeenCalledTimes(1)
  })

  it('Physical Division under 34 rows: the note in place of its own, Home stays; the next key clears it', async () => {
    const screen = await mountHome({ rows: 31 })
    await press(screen, ...downTo('physical'))
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.plain()).toContain(tooShortForPhysical(31)),
    )
    expect(tooShortForPhysical(31)).toBe(
      'Physical Division needs a terminal at least 34 rows tall; yours is 31.',
    )
    expect(screen.plain()).not.toContain(homeItemNotes.physical)
    expect(screen.onEnd).not.toHaveBeenCalled()
    await yieldMacrotask()
    await press(screen, ARROW_DOWN)
    await waitFor(() => {
      expect(screen.plain()).not.toContain(tooShortForPhysical(31))
      expect(screen.plain()).toContain(homeItemNotes.record)
    })
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it.each([
    { key: 'Escape', act: (screen: Mounted) => screen.stdin.write(ESCAPE) },
    { key: 'Ctrl+C', act: (screen: Mounted) => screen.stdin.write(CTRL_C) },
    {
      key: 'a SIGINT',
      act: (screen: Mounted) => screen.interrupts.interrupt(),
    },
  ])('$key quits at once', async ({ act }) => {
    const screen = await mountHome()
    act(screen)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledWith({ ending: 'quit' }),
    )
    expect(screen.onEnd).toHaveBeenCalledTimes(1)
  })

  it('removes its SIGINT listener as it ends', async () => {
    const screen = await mountHome()
    await waitFor(() => expect(screen.interrupts.listening()).toBe(1))
    screen.stdin.write(CTRL_C)
    await waitFor(() => expect(screen.onEnd).toHaveBeenCalled())
    await waitFor(() => expect(screen.interrupts.listening()).toBe(0))
  })
})

// --- The run ----------------------------------------------------------------

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

/** Home's options as `hexagram` gives them with no option. */
const defaultOptions: HomeOptions = {
  mode: 'full-screen',
  numericInput: false,
  wrapWidth: 120,
  automaticPace: { sliderSweepMs: 1800, castBounceMs: 1500, castRevealMs: 700 },
  virtualPace: { sliderSweepMs: 1800 },
  physicalPace: { revealMs: 2500 },
  bannerIntervalMs: 2160,
}

interface Started {
  readonly terminal: Terminal
  readonly screen: RecordingMount
  /** The props each screen mounted was given by the run, in order. */
  readonly props: readonly Record<string, unknown>[]
  readonly touched: readonly string[]
  readonly running: Promise<PromiseSettledResult<ExitCode>>
}

/**
 * The run's own ports for Home: every port fails the row if touched, save
 * the bundled Catalogue, recorded once, which Home reads for its banner's
 * names before its menu (CLI manual, section 6.2).
 */
const homePorts = (touched: string[]): CommandPorts =>
  untouchedPorts(touched, { scriptureCatalogue: recordedCatalogue(touched) })

function start(
  options: {
    readonly env?: CommandIo['env']
    readonly rows?: number
    readonly argv?: readonly string[]
    readonly ports?: (touched: string[]) => CommandPorts
  } = {},
): Started {
  const log: string[] = []
  const screen = recordingMount({ columns: 120, rows: options.rows ?? 40 }, log)
  recordingMounts.push(screen)
  const props: Record<string, unknown>[] = []
  const env = options.env ?? {}
  const terminal = fullScreenTerminal(
    env,
    {
      ...screen,
      mount: (mounted, goneByItself) => {
        const given: unknown = mounted.viewer.props
        if (typeof given === 'object' && given !== null)
          props.push({ ...given })
        return screen.mount(mounted, goneByItself)
      },
    },
    log,
  )
  const touched: string[] = []
  const ports = (options.ports ?? homePorts)(touched)
  const mode =
    env.NO_COLOR === undefined
      ? ('full-screen' as const)
      : ('full-screen, no colour, typed input' as const)
  const running = Promise.allSettled([
    Promise.resolve().then(() =>
      options.argv === undefined
        ? homeFullScreenRun(terminal.io, ports, defaultReadingPreference, {
            ...defaultOptions,
            mode,
          })
        : homeCommand.run(options.argv, terminal.io, ports),
    ),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  return { terminal, screen, props, touched, running }
}

/** Waits for the `index`th screen mounted (0 first) and its keys. */
async function screenAt(
  started: Started,
  index: number,
): Promise<MountedScreen> {
  const screen = await Promise.race([
    waitFor(() => {
      const each = started.screen.screens[index]
      if (each === undefined) throw new Error(`no screen ${String(index)}`)
      return each
    }),
    started.running.then((outcome) => {
      throw new Error(
        `the run ended before screen ${String(index)}: ${JSON.stringify(outcome)} ${started.terminal.stderr()}`,
      )
    }),
  ])
  await waitForReady(screen.onReady)
  return screen
}

/**
 * The run's exit code once it ends, having left no listener, heard every
 * stream error, taken every screen down before writing below it, and
 * written nothing to stdout.
 */
async function ended(started: Started): Promise<ExitCode> {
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
  if (started.terminal.stderr() !== '')
    expectWrittenBelowTheScreen(started.terminal)
  expect(started.terminal.stdout()).toBe('')
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/** The bundled Catalogue while `readable` says so; after, each lookup throws. */
function unreadableUnless(readable: () => boolean): ScriptureCatalogue {
  const checked =
    <Inputs extends unknown[], Output>(
      lookUp: (...inputs: Inputs) => Promise<Output>,
    ) =>
    (...inputs: Inputs): Promise<Output> => {
      if (!readable()) throw new Error('an invented Catalogue failure')
      return lookUp(...inputs)
    }
  return {
    passageTexts: checked((...inputs) =>
      bundledScriptureCatalogue.passageTexts(...inputs),
    ),
    hexagramNames: checked((...inputs) =>
      bundledScriptureCatalogue.hexagramNames(...inputs),
    ),
    receivedSequenceNumber: checked((...inputs) =>
      bundledScriptureCatalogue.receivedSequenceNumber(...inputs),
    ),
    trigramNames: checked((...inputs) =>
      bundledScriptureCatalogue.trigramNames(...inputs),
    ),
    editions: checked((...inputs) =>
      bundledScriptureCatalogue.editions(...inputs),
    ),
  }
}

/** The Playground's own ports: the bundled Catalogue, and nothing else. */
const catalogueOnly = (touched: string[]): CommandPorts =>
  untouchedPorts(touched, { scriptureCatalogue: bundledScriptureCatalogue })

describe('the run: the menu', () => {
  it('draws Home in its mode; Escape quits, exit 0, nothing written, no port touched but the Catalogue', async () => {
    const started = start()
    const home = await screenAt(started, 0)
    expect(home.mode).toBe('full-screen')
    expect(home.plain()).toContain(homeItemLabels.virtual)
    home.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
    expect(started.terminal.stderr()).toBe('')
    expect(started.touched).toEqual(['Scripture Catalogue'])
    expect(started.screen.screens).toHaveLength(1)
  })

  it.each([
    {
      key: 'Ctrl+C',
      act: (home: MountedScreen) => home.stdin.write(CTRL_C),
    },
    {
      key: 'a SIGINT',
      act: (_home: MountedScreen, terminal: Terminal) => terminal.interrupt(),
    },
  ])('$key on the menu: exit 0, nothing written', async ({ act }) => {
    const started = start()
    const home = await screenAt(started, 0)
    act(home, started.terminal)
    expect(await ended(started)).toBe(0)
    expect(started.terminal.stderr()).toBe('')
    expect(started.touched).toEqual(['Scripture Catalogue'])
  })

  it.each([
    {
      stream: 'stdin ends',
      act: (terminal: Terminal) => terminal.endStdin(),
      expected: line('hexagram: stdin cannot be read'),
    },
    {
      stream: 'stdin cannot be read',
      act: (terminal: Terminal) =>
        terminal.failStdin(new Error('EIO: i/o error, read')),
      expected: line('hexagram: stdin cannot be read'),
    },
    {
      stream: 'stdout cannot be written',
      act: (terminal: Terminal) => terminal.failStdout(brokenPipe()),
      expected: line('hexagram: stdout cannot be written'),
    },
  ])(
    '$stream on the menu: its line below the screen, exit 1',
    async ({ act, expected }) => {
      const started = start()
      await screenAt(started, 0)
      act(started.terminal)
      expect(await ended(started)).toBe(1)
      expect(started.terminal.stderr()).toBe(expected)
      expect(started.touched).toEqual(['Scripture Catalogue'])
    },
  )

  it('NO_COLOR: Home in its mode, with no colour, its banner still', async () => {
    const started = start({ env: { NO_COLOR: '1' } })
    const home = await screenAt(started, 0)
    expect(home.mode).toBe('full-screen, no colour, typed input')
    expect(colourParameters(home.frame())).toEqual([])
    const first = home.frame()
    await yieldMacrotask(300)
    expect(home.frame()).toBe(first)
    home.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
  })

  it('Physical Division under 34 rows: its note, Home stays, no port touched but the Catalogue', async () => {
    const started = start({ rows: 31 })
    const home = await screenAt(started, 0)
    await press(home, ...downTo('physical'))
    home.stdin.write(ENTER)
    await waitFor(() => expect(home.plain()).toContain(tooShortForPhysical(31)))
    await yieldMacrotask()
    expect(started.screen.screens).toHaveLength(1)
    home.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
    expect(started.touched).toEqual(['Scripture Catalogue'])
  })
})

describe('the run: an item, its own command’s run', () => {
  it('Explore: Home taken down and the Playground drawn; Escape there brings Home back, Explore focused', async () => {
    const started = start({ ports: catalogueOnly })
    const home = await screenAt(started, 0)
    await press(home, ...downTo('explore'))
    home.stdin.write(ENTER)
    const playground = await screenAt(started, 1)
    expect(home.unmounted()).toBe(true)
    expect(playground.plain()).toContain(linesPaneLabel)
    playground.stdin.write(ESCAPE)
    const again = await screenAt(started, 2)
    expect(playground.unmounted()).toBe(true)
    expect(focusedIn(again.plain())).toBe('explore')
    again.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
    expect(started.terminal.stderr()).toBe('')
    expect(
      started.touched.filter((port) => port !== 'Scripture Catalogue'),
    ).toEqual([])
  })

  it('Explore: Escape in the Playground’s Readout pane brings Home back, Explore focused', async () => {
    const started = start({ ports: catalogueOnly })
    const home = await screenAt(started, 0)
    await press(home, ...downTo('explore'))
    home.stdin.write(ENTER)
    const playground = await screenAt(started, 1)
    await press(playground, 'V')
    playground.stdin.write(ESCAPE)
    const again = await screenAt(started, 2)
    expect(playground.unmounted()).toBe(true)
    expect(focusedIn(again.plain())).toBe('explore')
    again.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
  })

  it.each([
    {
      key: 'Ctrl+C',
      act: (playground: MountedScreen) => playground.stdin.write(CTRL_C),
    },
    {
      key: 'a SIGINT',
      act: (_playground: MountedScreen, terminal: Terminal) =>
        terminal.interrupt(),
    },
  ])(
    '$key in the Playground quits Home too: exit 0, nothing written, Home not drawn again',
    async ({ act }) => {
      const started = start({ ports: catalogueOnly })
      const home = await screenAt(started, 0)
      await press(home, ...downTo('explore'))
      home.stdin.write(ENTER)
      const playground = await screenAt(started, 1)
      act(playground, started.terminal)
      expect(await ended(started)).toBe(0)
      expect(started.terminal.stderr()).toBe('')
      expect(started.screen.screens).toHaveLength(2)
    },
  )

  it('Explore, the Catalogue unreadable once Home is drawn: the Playground’s own line, naming hexagram-playground, exit 1, Home not drawn again', async () => {
    // The Catalogue answers Home's names, then fails every lookup from the
    // moment Home's menu has its keys.
    let readable = true
    const started = start({
      ports: (touched) =>
        untouchedPorts(touched, {
          scriptureCatalogue: unreadableUnless(() => readable),
        }),
    })
    const home = await screenAt(started, 0)
    readable = false
    await press(home, ...downTo('explore'))
    home.stdin.write(ENTER)
    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(
      line('hexagram-playground: the Scripture Catalogue cannot be read'),
    )
    expect(started.screen.screens).toHaveLength(1)
  })

  it('Record, the Clock unreadable for its offset: its line naming hexagram, exit 1, Home not drawn again', async () => {
    const started = start()
    const home = await screenAt(started, 0)
    await press(home, ...downTo('record'))
    home.stdin.write(ENTER)
    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(
      line('hexagram: the Clock cannot be read'),
    )
    expect(started.screen.screens).toHaveLength(1)
    expect(started.touched).toEqual(['Scripture Catalogue', 'Clock'])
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
    'with no option, on $shown: Home in its mode; Escape exits 0, nothing written, no port touched but the Catalogue',
    async ({ env, mode }) => {
      const started = start({ env, argv: [] })
      const home = await screenAt(started, 0)
      expect(started.screen.screens.map((each) => each.mode)).toEqual([mode])
      home.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
      expect(started.terminal.stderr()).toBe('')
      expect(started.touched).toEqual(['Scripture Catalogue'])
    },
  )

  it('Record opens the form alone; Escape on it untouched brings Home back, Record focused', async () => {
    const offset = '+08:00'
    if (!isUtcOffset(offset)) throw new Error(`${offset} is no offset`)
    const started = start({
      argv: [],
      ports: (touched) =>
        untouchedPorts(touched, {
          scriptureCatalogue: recordedCatalogue(touched),
          clock: {
            now: () => {
              touched.push('Clock')
              return {
                precision: 'moment',
                epochMilliseconds: Date.UTC(2026, 10, 30, 1),
                offset,
              }
            },
          },
        }),
    })
    const home = await screenAt(started, 0)
    await press(home, ...downTo('record'))
    home.stdin.write(ENTER)
    const form = await screenAt(started, 1)
    await waitFor(() => expect(form.plain()).toContain(recordTitle))
    form.stdin.write(ESCAPE)
    const again = await screenAt(started, 2)
    expect(focusedIn(again.plain())).toBe('record')
    again.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
    expect(started.terminal.stderr()).toBe('')
    expect(started.touched).toEqual(['Scripture Catalogue', 'Clock'])
  })
})

/**
 * The run's exit code once it ends with no screen ever mounted, having
 * left no listener and written nothing to stdout.
 */
async function endedUndrawn(started: Started): Promise<ExitCode> {
  const outcome = await Promise.race([
    started.running,
    started.screen.mounted().then((screen) => {
      throw new Error(`a screen was drawn: ${screen.plain()}`)
    }),
  ])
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
  expect(started.screen.screens).toHaveLength(0)
  expect(started.terminal.stdout()).toBe('')
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/** A Catalogue whose every lookup is recorded and rejects. */
function rejectingCatalogue(touched: string[]): ScriptureCatalogue {
  const rejected = (): Promise<never> => {
    touched.push('Scripture Catalogue')
    return Promise.reject(new Error('an invented Catalogue failure'))
  }
  return {
    passageTexts: rejected,
    hexagramNames: rejected,
    receivedSequenceNumber: rejected,
    trigramNames: rejected,
    editions: rejected,
  }
}

describe('the run: the banner’s names, read from the Catalogue before the menu', () => {
  it('reads each of the 64 Hexagrams’ names once, with the Reading Preference, before Home is first drawn, and not again when Home comes back', async () => {
    const offset = '+08:00'
    if (!isUtcOffset(offset)) throw new Error(`${offset} is no offset`)
    const asked: {
      readonly hexagram: string
      readonly script: string
      readonly screens: number
    }[] = []
    // The run starts on a later microtask, so this is set before it asks.
    let running: Started | undefined
    const started = start({
      argv: ['--script', 'simplified'],
      ports: (touched) => {
        const catalogue = recordedCatalogue(touched)
        return untouchedPorts(touched, {
          scriptureCatalogue: {
            ...catalogue,
            hexagramNames: (hexagram, preference) => {
              asked.push({
                hexagram: hexagram.join(' '),
                script: preference.script,
                screens: running?.screen.screens.length ?? -1,
              })
              return catalogue.hexagramNames(hexagram, preference)
            },
          },
          clock: {
            now: () => ({
              precision: 'moment',
              epochMilliseconds: Date.UTC(2026, 10, 30, 1),
              offset,
            }),
          },
        })
      },
    })
    running = started
    const home = await screenAt(started, 0)
    expect(asked).toHaveLength(64)
    expect(new Set(asked.map((each) => each.hexagram)).size).toBe(64)
    expect(asked.every((each) => each.script === 'simplified')).toBe(true)
    expect(asked.every((each) => each.screens === 0)).toBe(true)
    await press(home, ...downTo('record'))
    home.stdin.write(ENTER)
    const form = await screenAt(started, 1)
    await waitFor(() => expect(form.plain()).toContain(recordTitle))
    form.stdin.write(ESCAPE)
    const again = await screenAt(started, 2)
    expect(focusedIn(again.plain())).toBe('record')
    again.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
    expect(asked).toHaveLength(64)
  })

  it.each([
    {
      shown: 'each lookup throws',
      argv: undefined,
      env: {},
      ports: (touched: string[]) => untouchedPorts(touched),
    },
    {
      shown: 'each lookup rejects',
      argv: undefined,
      env: {},
      ports: (touched: string[]) =>
        untouchedPorts(touched, {
          scriptureCatalogue: rejectingCatalogue(touched),
        }),
    },
    {
      shown: 'each lookup throws, through the entry point',
      argv: [],
      env: {},
      ports: (touched: string[]) => untouchedPorts(touched),
    },
    {
      shown: 'each lookup rejects, through the entry point under NO_COLOR',
      argv: [],
      env: { NO_COLOR: '1' },
      ports: (touched: string[]) =>
        untouchedPorts(touched, {
          scriptureCatalogue: rejectingCatalogue(touched),
        }),
    },
  ])(
    'the Catalogue unreadable, $shown: its line, exit 1, before any screen is drawn',
    async ({ argv, env, ports }) => {
      const started = start({ argv, env, ports })
      expect(await endedUndrawn(started)).toBe(1)
      expect(started.terminal.stderr()).toBe(
        line('hexagram: the Scripture Catalogue cannot be read'),
      )
      expect(started.touched.length).toBeGreaterThan(0)
      expect(new Set(started.touched)).toEqual(new Set(['Scripture Catalogue']))
    },
  )
})

describe('the run: the banner’s `random` and pace, given to Home', () => {
  it.each([
    { argv: [], halfMs: 2160 },
    { argv: ['--banner-interval-ms', '500'], halfMs: 500 },
    { argv: ['--banner-interval-ms=1'], halfMs: 1 },
  ])(
    '$argv: each half lasts the interval, each beat a fixed 108 ms',
    async ({ argv, halfMs }) => {
      const started = start({ argv })
      const home = await screenAt(started, 0)
      expect(started.props[0]?.bannerPace).toEqual({ halfMs, beatMs: 108 })
      home.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
    },
  )

  it('Home is given a `random` that draws in [0, 1) without Math.random', async () => {
    const started = start({ argv: [] })
    const home = await screenAt(started, 0)
    const random = started.props[0]?.random
    if (typeof random !== 'function') throw new Error('Home has no random')
    const mathRandom = vi.spyOn(Math, 'random')
    try {
      const drawn = Array.from({ length: 200 }, () => Number(random()))
      expect(drawn.every((each) => each >= 0 && each < 1)).toBe(true)
      expect(new Set(drawn).size).toBeGreaterThan(1)
      expect(mathRandom).not.toHaveBeenCalled()
    } finally {
      mathRandom.mockRestore()
    }
    home.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
  })

  it.each([
    { argv: ['--banner-interval-ms', '0'] },
    { argv: ['--banner-interval-ms', '-5'] },
    { argv: ['--banner-interval-ms', '1.5'] },
    { argv: ['--banner-interval-ms='] },
  ])(
    '$argv: refused with the usage line, exit 1, before the Catalogue is read or any screen drawn',
    async ({ argv }) => {
      const started = start({ argv })
      expect(await endedUndrawn(started)).toBe(1)
      expect(started.terminal.stderr()).toBe(line(homeCommand.usage))
      expect(started.touched).toEqual([])
    },
  )

  it('NO_COLOR, with a pace of 1 ms: no timer runs, the banner stands still', async () => {
    const started = start({
      env: { NO_COLOR: '1' },
      argv: ['--banner-interval-ms', '1'],
    })
    const home = await screenAt(started, 0)
    const first = home.frame()
    await yieldMacrotask(300)
    expect(home.frame()).toBe(first)
    home.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
  })
})
