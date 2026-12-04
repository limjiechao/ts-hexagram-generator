import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type {
  FullScreenOutcome,
  MountFullScreen,
} from '#src/commands/full-screen.js'
import * as homeCommand from '#src/commands/hexagram.js'
import {
  homeFullScreenRun,
  type HomeOptions,
} from '#src/commands/home-full-screen.js'
import { homeItems, type HomeItem } from '#src/viewer/home-flow.js'
import { homeItemLabels } from '#src/viewer/home-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
  deferred,
  expectWrittenBelowTheScreen,
  fullScreenTerminal,
  type Terminal,
} from '../support/full-screen-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { ARROW_DOWN, ENTER, ESCAPE } from '../support/keystrokes.js'
import { recordedCatalogue } from '../support/recorded-catalogue.js'
import { untouchedPorts } from '../support/untouched-ports.js'

// How `hexagram`'s Home hands the terminal to each item (CLI manual,
// section 6.2): the run takes Home down, calls the item's own full-screen
// run with the options that item takes, and, as that run ends, shows Home
// again with the item focused, or ends. The six runs are fakes here, each
// a stand-in for its command's run that a row scripts, so a row sees
// exactly what Home passes and does with each outcome. Home itself
// reads only the Catalogue, for its banner's names, before its menu.
// Every key waits for a witness (ADR-0012); no bin is
// run.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

type FakeRun = (...args: readonly unknown[]) => Promise<FullScreenOutcome>

const fakes = vi.hoisted(() => ({
  virtual: vi.fn<FakeRun>(),
  automatic: vi.fn<FakeRun>(),
  physical: vi.fn<FakeRun>(),
  record: vi.fn<FakeRun>(),
  browse: vi.fn<FakeRun>(),
  explore: vi.fn<FakeRun>(),
}))

vi.mock('#src/commands/interactive-full-screen.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  interactiveFullScreenRun: fakes.virtual,
}))
vi.mock('#src/commands/random-full-screen.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  randomFullScreenRun: fakes.automatic,
}))
vi.mock('#src/commands/manual-full-screen.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  manualFullScreenRun: fakes.physical,
}))
vi.mock('#src/commands/record-full-screen.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  recordFullScreenRun: fakes.record,
}))
vi.mock('#src/commands/history-full-screen.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  historyFullScreenRun: fakes.browse,
}))
vi.mock('#src/commands/playground-full-screen.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  playgroundFullScreenRun: fakes.explore,
}))

const quitByEscape: FullScreenOutcome = { exitCode: 0, interrupted: false }

beforeEach(() => {
  for (const fake of Object.values(fakes)) {
    fake.mockReset()
    fake.mockResolvedValue(quitByEscape)
  }
})

const line = (text: string): string => `${text}\n`

async function press(
  target: { readonly stdin: { readonly write: (data: string) => void } },
  ...keys: readonly string[]
): Promise<void> {
  for (const key of keys) {
    target.stdin.write(key)
    await yieldMacrotask()
  }
}

function downTo(item: HomeItem): readonly string[] {
  return Array.from({ length: homeItems.indexOf(item) }, () => ARROW_DOWN)
}

/**
 * The item whose row is marked: the one whose marker differs from the
 * rest, the blanks that centre each row left out.
 */
function focusedIn(plain: string): HomeItem | undefined {
  const markers = homeItems.map((item) => {
    const label = homeItemLabels[item]
    const row = plain.split('\n').find((each) => each.includes(label)) ?? ''
    return row.slice(0, row.indexOf(label)).trim()
  })
  const marked = homeItems.filter(
    (_item, index) =>
      markers.filter((marker) => marker === markers[index]).length === 1,
  )
  return marked.length === 1 ? marked[0] : undefined
}

const defaultOptions: HomeOptions = {
  mode: 'full-screen',
  numericInput: false,
  wrapWidth: 120,
  automaticPace: { sliderSweepMs: 1800, castBounceMs: 1500, castRevealMs: 700 },
  virtualPace: { sliderSweepMs: 1800 },
  physicalPace: { revealMs: 2500 },
  bannerIntervalMs: 2160,
}

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

interface Started {
  readonly terminal: Terminal
  readonly screen: RecordingMount
  readonly ports: CommandPorts
  readonly touched: readonly string[]
  readonly running: Promise<PromiseSettledResult<ExitCode>>
}

function start(
  options: {
    readonly env?: CommandIo['env']
    readonly argv?: readonly string[]
    /** The terminal's mount as the run sees it, made from the recording one. */
    readonly mount?: (
      terminal: Terminal,
      recording: MountFullScreen,
    ) => MountFullScreen
  } = {},
): Started {
  const log: string[] = []
  const screen = recordingMount({ columns: 120, rows: 40 }, log)
  recordingMounts.push(screen)
  const env = options.env ?? {}
  const terminal = fullScreenTerminal(env, screen, log)
  const io: CommandIo = {
    ...terminal.io,
    mountFullScreen:
      options.mount?.(terminal, screen.mount) ?? terminal.io.mountFullScreen,
  }
  const touched: string[] = []
  const ports = untouchedPorts(touched, {
    scriptureCatalogue: recordedCatalogue(touched),
  })
  const running = Promise.allSettled([
    Promise.resolve().then(() =>
      options.argv === undefined
        ? homeFullScreenRun(io, ports, defaultReadingPreference, defaultOptions)
        : homeCommand.run(options.argv, io, ports),
    ),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  return { terminal, screen, ports, touched, running }
}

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

/** Chooses `item` on Home's menu, the `index`th screen. */
async function choose(
  started: Started,
  item: HomeItem,
  index = 0,
): Promise<MountedScreen> {
  const home = await screenAt(started, index)
  await press(home, ...downTo(item))
  await waitFor(() => expect(focusedIn(home.plain())).toBe(item))
  home.stdin.write(ENTER)
  return home
}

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
  expect(started.touched).toEqual(['Scripture Catalogue'])
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/**
 * Home's origin value, which only Home's hand-off passes: a casting run
 * opened from Home names `Esc` as Home, and says so in each box `Escape`
 * opens (CLI manual, section 6.1). Each command run on its own passes
 * none, and keeps its own wording. Its name and spelling are the
 * adapter's own; renaming it changes this one line.
 */
const openedFromHome = { escapeTo: 'Home' } as const

/** What Home passes each item's run after the io and the ports. */
function expectedArguments(
  item: HomeItem,
  options: HomeOptions,
): readonly unknown[] {
  const castingMode =
    options.mode === 'full-screen' && !options.numericInput
      ? 'full-screen'
      : 'full-screen, typed input'
  switch (item) {
    case 'virtual':
      return [
        {
          mode: castingMode,
          wrapWidth: options.wrapWidth,
          pace: options.virtualPace,
          ...openedFromHome,
        },
      ]
    case 'automatic':
      return [
        {
          mode: castingMode,
          wrapWidth: options.wrapWidth,
          pace: options.automaticPace,
          ...openedFromHome,
        },
      ]
    case 'physical':
      return [
        {
          mode: options.mode,
          wrapWidth: options.wrapWidth,
          pace: options.physicalPace,
          ...openedFromHome,
        },
      ]
    case 'record':
    case 'browse':
    case 'explore':
      return [options.mode]
  }
}

/**
 * The item's run was called once, after the io, with the run's own ports,
 * the Reading Preference and the arguments given. The ports are compared
 * by identity, since reading them would touch the Journal folder.
 */
function expectCalledWith(
  item: HomeItem,
  started: Started,
  preference: unknown,
  rest: readonly unknown[],
): void {
  expect(fakes[item]).toHaveBeenCalledTimes(1)
  const call = fakes[item].mock.calls[0] ?? []
  expect(call[1]).toBe(started.ports)
  expect(call[2]).toEqual(preference)
  expect(call.slice(3)).toEqual(rest)
}

describe('choosing an item hands the terminal to its run', () => {
  it.each(homeItems)(
    '%s: Home taken down, its run called with its options, then Home back with it focused',
    async (item) => {
      const started = start()
      let homeDownFirst = false
      fakes[item].mockImplementation(() => {
        homeDownFirst = started.screen.screens[0]?.unmounted() === true
        return Promise.resolve(quitByEscape)
      })
      await choose(started, item)
      const again = await screenAt(started, 1)
      expect(homeDownFirst).toBe(true)
      expectCalledWith(
        item,
        started,
        defaultReadingPreference,
        expectedArguments(item, defaultOptions),
      )
      for (const other of homeItems.filter((each) => each !== item))
        expect(fakes[other]).not.toHaveBeenCalled()
      await waitFor(() => expect(focusedIn(again.plain())).toBe(item))
      again.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
      expect(started.terminal.stderr()).toBe('')
    },
  )

  it('an item opened twice in one run: Home comes back each time', async () => {
    const started = start()
    await choose(started, 'browse', 0)
    const second = await screenAt(started, 1)
    second.stdin.write(ENTER)
    const third = await screenAt(started, 2)
    expect(fakes.browse).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(focusedIn(third.plain())).toBe('browse'))
    third.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
  })
})

describe('how an item’s run ends decides what follows', () => {
  it.each(homeItems)(
    '%s quit by Ctrl+C or a SIGINT, interrupted: Home quits too, exit 0, nothing more written',
    async (item) => {
      const started = start()
      fakes[item].mockResolvedValue({ exitCode: 0, interrupted: true })
      await choose(started, item)
      expect(await ended(started)).toBe(0)
      expect(started.terminal.stderr()).toBe('')
      expect(started.screen.screens).toHaveLength(1)
    },
  )

  it.each(homeItems)(
    '%s ending with exit 1, its line written: Home ends with exit 1, writing nothing more, not drawn again',
    async (item) => {
      const started = start()
      fakes[item].mockImplementation(() => {
        started.terminal.io.stderr.write(line('an invented item line'))
        return Promise.resolve({ exitCode: 1, interrupted: false })
      })
      await choose(started, item)
      expect(await ended(started)).toBe(1)
      expect(started.terminal.stderr()).toBe(line('an invented item line'))
      expect(started.screen.screens).toHaveLength(1)
    },
  )

  it('an item’s run that throws: Home’s run throws that error, the screen taken down', async () => {
    const started = start()
    const error = new Error('an invented error that is no port’s failure')
    fakes.explore.mockRejectedValue(error)
    await choose(started, 'explore')
    await expect(ended(started)).rejects.toBe(error)
    expect(started.screen.screens).toHaveLength(1)
  })

  it('a kept line the item writes as it ends lands below Home, in the scrollback; Home comes back', async () => {
    const started = start()
    const kept = line('Consultation kept in consultations/an-invented-file.md.')
    fakes.virtual.mockImplementation(() => {
      started.terminal.io.stderr.write(kept)
      return Promise.resolve(quitByEscape)
    })
    await choose(started, 'virtual')
    const again = await screenAt(started, 1)
    again.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
    expect(started.terminal.stderr()).toBe(kept)
    const log = started.terminal.log
    expect(log.indexOf('unmounted')).toBeLessThan(
      log.indexOf(`stderr: ${kept}`),
    )
  })

  it('a stream ending inside an item: the item’s line alone, exit 1, Home adding none of its own', async () => {
    const started = start()
    const settle = deferred()
    fakes.automatic.mockImplementation(async () => {
      await settle.promise
      started.terminal.io.stderr.write(
        line('hexagram-random: stdin cannot be read'),
      )
      return { exitCode: 1, interrupted: false }
    })
    await choose(started, 'automatic')
    await waitFor(() => expect(fakes.automatic).toHaveBeenCalled())
    started.terminal.endStdin()
    settle.settle()
    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(
      line('hexagram-random: stdin cannot be read'),
    )
  })
})

describe('one SIGINT listener across the loop', () => {
  it('while an item’s run is in hand, Home’s run alone listens, once', async () => {
    const started = start()
    let listening = -1
    fakes.browse.mockImplementation(() => {
      listening = started.terminal.listening().interrupt
      return Promise.resolve(quitByEscape)
    })
    await choose(started, 'browse')
    const again = await screenAt(started, 1)
    expect(listening).toBe(1)
    again.stdin.write(ESCAPE)
    expect(await ended(started)).toBe(0)
  })

  it('a SIGINT Home’s run hears while an item’s run is in hand quits Home once that run ends: exit 0, nothing written, Home not drawn again', async () => {
    const started = start()
    fakes.browse.mockImplementation(() => {
      started.terminal.interrupt()
      return Promise.resolve(quitByEscape)
    })
    await choose(started, 'browse')
    expect(await ended(started)).toBe(0)
    expect(started.terminal.stderr()).toBe('')
    expect(started.screen.screens).toHaveLength(1)
  })

  it('a SIGINT as the menu is taken down, before the chosen item opens: Home quits, exit 0, the item never opened, nothing written', async () => {
    let mounts = 0
    const started = start({
      mount: (terminal, recording) => (screen, goneByItself) => {
        mounts += 1
        const mounted = recording(screen, goneByItself)
        if (mounts > 1) return mounted
        return {
          unmount: async () => {
            const down = mounted.unmount()
            terminal.interrupt()
            await down
          },
        }
      },
    })
    await choose(started, 'browse')
    expect(await ended(started)).toBe(0)
    // Counted, not matched, so a failure never prints the ports, whose
    // Journal folder throws when read.
    expect(fakes.browse.mock.calls.length).toBe(0)
    expect(started.terminal.stderr()).toBe('')
    expect(started.screen.screens).toHaveLength(1)
  })
})

describe('the options each item is given, from the entry point', () => {
  const given = [
    '--wrap-width',
    '80',
    '--slider-sweep-ms',
    '900',
    '--cast-bounce-ms',
    '1000',
    '--cast-reveal-ms',
    '300',
    '--manual-reveal-ms',
    '1200',
    '--banner-interval-ms',
    '500',
  ]
  const parsed: HomeOptions = {
    mode: 'full-screen',
    numericInput: false,
    wrapWidth: 80,
    automaticPace: {
      sliderSweepMs: 900,
      castBounceMs: 1000,
      castRevealMs: 300,
    },
    virtualPace: { sliderSweepMs: 900 },
    physicalPace: { revealMs: 1200 },
    bannerIntervalMs: 500,
  }

  it.each(homeItems)(
    '%s, with every casting option given: the casting items get --wrap-width and their pace, the others Home’s mode alone',
    async (item) => {
      const started = start({ argv: given })
      await choose(started, item)
      const again = await screenAt(started, 1)
      expectCalledWith(
        item,
        started,
        defaultReadingPreference,
        expectedArguments(item, parsed),
      )
      again.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
    },
  )

  it.each(homeItems)(
    '%s, with --numeric-input: typed input for the two casting items with a slider alone',
    async (item) => {
      const started = start({ argv: ['--numeric-input'] })
      await choose(started, item)
      const again = await screenAt(started, 1)
      expectCalledWith(
        item,
        started,
        defaultReadingPreference,
        expectedArguments(item, { ...defaultOptions, numericInput: true }),
      )
      again.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
    },
  )

  it.each(homeItems)(
    '%s, under NO_COLOR: typed input for the casting items with a slider, no colour for the rest',
    async (item) => {
      const started = start({ argv: [], env: { NO_COLOR: '1' } })
      await choose(started, item)
      const again = await screenAt(started, 1)
      expectCalledWith(
        item,
        started,
        defaultReadingPreference,
        expectedArguments(item, {
          ...defaultOptions,
          mode: 'full-screen, no colour, typed input',
        }),
      )
      again.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
    },
  )

  it.each(homeItems)(
    '%s, with --script simplified: the Reading Preference it is given',
    async (item) => {
      const started = start({ argv: ['--script', 'simplified'] })
      await choose(started, item)
      const again = await screenAt(started, 1)
      expectCalledWith(
        item,
        started,
        { ...defaultReadingPreference, script: 'simplified' },
        expectedArguments(item, defaultOptions),
      )
      again.stdin.write(ESCAPE)
      expect(await ended(started)).toBe(0)
    },
  )
})
