import type { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { setTimeout } from 'node:timers'
import { fileURLToPath } from 'node:url'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { Consultation } from '@hexagram/consultation-journal/consultation'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { consultationFileName } from '@hexagram/store-markdown/markdown-consultation-store'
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
import { historyFullScreenRun } from '#src/commands/history-full-screen.js'
import {
  homeFullScreenRun,
  type HomeOptions,
} from '#src/commands/home-full-screen.js'
import { interactiveFullScreenRun } from '#src/commands/interactive-full-screen.js'
import { manualFullScreenRun } from '#src/commands/manual-full-screen.js'
import {
  consultationKeptLine,
  stdinUnreadableLine,
} from '#src/commands/plain-casting-wording.js'
import { playgroundFullScreenRun } from '#src/commands/playground-full-screen.js'
import { randomFullScreenRun } from '#src/commands/random-full-screen.js'
import { recordFullScreenRun } from '#src/commands/record-full-screen.js'
import { paletteFor } from '#src/readout/palette.js'
import { homeItems, type HomeItem } from '#src/viewer/home-flow.js'
import { homeItemLabels } from '#src/viewer/home-wording.js'
import {
  deleteConsultationWording,
  recordTitle,
} from '#src/viewer/journal-wording.js'
import {
  keepingLine,
  stripText,
  transcriptionTitle,
} from '#src/viewer/viewer-wording.js'

import { emptyJournalStore } from '../support/empty-journal.js'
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
  withKeepHeld,
  withRemoveHeld,
  type Terminal,
} from '../support/full-screen-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { ARROW_DOWN, ENTER, ESCAPE, SPACE, TAB } from '../support/keystrokes.js'
import { xZhiXCounts } from '../support/physical-casting.js'
import {
  filesIn,
  idDraws,
  keptConsultations,
  keptIn,
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
  throwingList,
  type PortOptions,
} from '../support/plain-casting-ports.js'
import { untouchedPorts } from '../support/untouched-ports.js'
import { xZhiXPicks } from '../support/virtual-casting.js'
import {
  allDraws,
  expectedConsultation,
  xZhiX,
} from '../support/x-zhi-x-cast.js'

// A full-screen run whose screen goes by itself (CLI manual, section 6.1):
// Ink closes the screen on its own, and the mount tells the run through
// `goneByItself`. In process, each run is driven on
// a recording mount wrapped so that a row can make a screen go: its Ink
// instance torn down, then `goneByItself` called once. The run then ends
// with any line it already owes, such as the kept line, then
// `<command>: the screen failed`, exit 1, never a rethrow and never a
// hang. A Viewer that fails as it is drawn, its own boundary catching the
// error, ends the same way: some rows draw a Viewer again with a SIGINT
// source that throws, some while a keep or deletion the test holds runs
// and stdin ends. A Journal is a fresh temporary folder, never the
// repository's own;
// every Query is invented. Every key waits for a witness (ADR-0012). The
// last rows run `hexagram-playground` as a root script runs it, through
// the process's own io and Ink's real mount (`screen-fails-from-the-root.ts`),
// its Viewer changed in test code so that Ink closes the screen or the
// Viewer's own boundary catches a throw; no Journal is reached there either.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const line = (text: string): string => `${text}\n`

/** The one line a run whose screen failed writes last. */
const screenFailed = (command: string): string =>
  line(`${command}: the screen failed`)

afterEach(removeTemporaryJournals)

const temporaryJournal = () => temporaryJournalIn('screen-crash-')

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

/** A mount over the recording one whose screens a row can make go. */
interface GoingMount {
  readonly mount: MountFullScreen
  /**
   * The `index`th screen goes by itself: its Ink instance is torn down,
   * then the run's `goneByItself` is called, once. A screen the run has
   * already taken down cannot go: the row would prove nothing.
   */
  readonly go: (index: number) => void
}

function goingMount(
  recording: RecordingMount,
  options: {
    /** Each screen goes as it is mounted, before `mount` returns. */
    readonly goneAsMounted?: boolean
    /**
     * Calls `goneByItself` once the run's own `unmount` has resolved,
     * as a mount breaking its contract would: the run must not hear it.
     */
    readonly reportedAfterUnmount?: boolean
  } = {},
): GoingMount {
  const goers: (() => void)[] = []
  const mount: MountFullScreen = (screen, goneByItself) => {
    const inner = recording.mount(screen, () => {})
    let takenDownByTheRun = false
    let reported = false
    const report = () => {
      if (reported) return
      reported = true
      goneByItself()
    }
    const go = () => {
      if (takenDownByTheRun)
        throw new Error('the run took the screen down before it could go')
      // The recording mount takes its Ink instance down at once.
      inner.unmount().catch(() => {})
      report()
    }
    goers.push(go)
    if (options.goneAsMounted === true) go()
    return {
      unmount: async () => {
        takenDownByTheRun = true
        await inner.unmount()
        if (options.reportedAfterUnmount === true) report()
      },
    }
  }
  return {
    mount,
    go: (index) => {
      const go = goers[index]
      if (go === undefined) throw new Error(`no screen ${String(index)}`)
      go()
    },
  }
}

interface Started<Result> {
  readonly terminal: Terminal
  readonly recording: RecordingMount
  readonly going: GoingMount
  readonly running: Promise<PromiseSettledResult<Result>>
}

/**
 * Starts `run` on a TTY whose mount is the going mount, without waiting
 * for a screen.
 */
function startRun<Result>(
  run: (io: CommandIo) => Promise<Result>,
  options: Parameters<typeof goingMount>[1] = {},
): Started<Result> {
  const log: string[] = []
  const recording = recordingMount({ columns: 220, rows: 40 }, log)
  recordingMounts.push(recording)
  const going = goingMount(recording, options)
  const terminal = fullScreenTerminal({}, recording, log)
  const io: CommandIo = { ...terminal.io, mountFullScreen: going.mount }
  const running = Promise.allSettled([
    // Called on a later microtask, so a run that throws as it is called
    // settles as a rejection too.
    Promise.resolve().then(() => run(io)),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  return { terminal, recording, going, running }
}

/** Waits for the `index`th screen and for its key handler. */
async function screenAt<Result>(
  started: Started<Result>,
  index: number,
): Promise<MountedScreen> {
  const screen = await Promise.race([
    waitFor(() => {
      const each = started.recording.screens[index]
      if (each === undefined) throw new Error(`no screen ${String(index)}`)
      return each
    }),
    started.running.then((outcome) => {
      throw new Error(
        `the run ended before screen ${String(index)}: ${outcome.status === 'rejected' ? String(outcome.reason) : JSON.stringify(outcome.value)} ${started.terminal.stderr()}`,
      )
    }),
  ])
  await waitForReady(screen.onReady)
  return screen
}

/**
 * Waits for the run to settle and checks it let go of the terminal: every
 * listener it added removed, no stream error unheard, every screen down,
 * each stderr line below the screen. A rejection is rethrown.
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
  expect(started.recording.screens.every((each) => each.unmounted())).toBe(true)
  if (started.terminal.stderr() !== '')
    expectWrittenBelowTheScreen(started.terminal)
  expect(started.terminal.stdout()).toBe('')
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/**
 * Ports for a first screen: the bundled Catalogue, read-only and
 * unrecorded; an empty Journal's listing, its folder named but never made;
 * a Clock when a row gives one; every other use recorded and failing the
 * row.
 */
function idlePorts(
  touched: string[],
  given: Pick<Parameters<typeof untouchedPorts>[1] & object, 'clock'> = {},
): CommandPorts {
  const untouched = untouchedPorts(touched, {
    ...given,
    scriptureCatalogue: bundledScriptureCatalogue,
  })
  return {
    scriptureCatalogue: untouched.scriptureCatalogue,
    randomSource: untouched.randomSource,
    clock: untouched.clock,
    consultationStore: emptyJournalStore(touched),
    journalFolder: path.join(import.meta.dirname, 'no-journal'),
    moveToLegacy: untouched.moveToLegacy,
    rerenderBodies: untouched.rerenderBodies,
    compilePdf: untouched.compilePdf,
  }
}

/** The ports over the real Markdown Store, cast to X之X. */
function portsOver(options: PortOptions, touched: string[]): CommandPorts {
  return recordingPorts(
    options,
    { moment: xZhiX.divinedAt, draws: allDraws },
    touched,
  )
}

const randomRun =
  (ports: CommandPorts) =>
  (io: CommandIo): Promise<FullScreenOutcome> =>
    randomFullScreenRun(io, ports, defaultReadingPreference, {
      mode: 'full-screen, typed input',
      wrapWidth: 120,
      pace: { sliderSweepMs: 1800, castBounceMs: 1500, castRevealMs: 100_000 },
    })

const historyRun =
  (ports: CommandPorts) =>
  (io: CommandIo): Promise<FullScreenOutcome> =>
    historyFullScreenRun(io, ports, defaultReadingPreference, 'full-screen')

/** Each command's own full-screen run, and what its first screen uses. */
const commands: readonly {
  readonly command: string
  readonly run: (
    ports: CommandPorts,
  ) => (io: CommandIo) => Promise<FullScreenOutcome>
  readonly touched: readonly string[]
}[] = [
  { command: 'hexagram-random', run: randomRun, touched: [] },
  {
    command: 'hexagram-interactive',
    run: (ports) => (io) =>
      interactiveFullScreenRun(io, ports, defaultReadingPreference, {
        mode: 'full-screen, typed input',
        wrapWidth: 120,
        pace: { sliderSweepMs: 1800 },
      }),
    touched: [],
  },
  {
    command: 'hexagram-manual',
    run: (ports) => (io) =>
      manualFullScreenRun(io, ports, defaultReadingPreference, {
        mode: 'full-screen',
        wrapWidth: 120,
        pace: { revealMs: 0 },
      }),
    touched: [],
  },
  {
    command: 'hexagram-history',
    run: historyRun,
    touched: ['Consultation Store'],
  },
  {
    command: 'hexagram-playground',
    run: (ports) => (io) =>
      playgroundFullScreenRun(
        io,
        ports,
        defaultReadingPreference,
        'full-screen',
      ),
    touched: [],
  },
]

/** Types X之X's Query, presses Enter, and skips the playback. */
async function castAndSkip(viewer: MountedScreen): Promise<void> {
  viewer.stdin.write(xZhiX.query)
  await waitFor(() => expect(viewer.plain()).toContain(xZhiX.query))
  viewer.stdin.write(ENTER)
  await waitForReady(viewer.onRoundReady)
  viewer.stdin.write(SPACE)
}

/** Types X之X's Query, presses Enter, and types its eighteen Picks. */
async function divideXZhiX(viewer: MountedScreen): Promise<void> {
  viewer.stdin.write(xZhiX.query)
  await waitFor(() => expect(viewer.plain()).toContain(xZhiX.query))
  viewer.stdin.write(ENTER)
  for (const [index, pick] of xZhiXPicks.entries()) {
    await waitFor(() =>
      expect(viewer.onRoundReady.mock.calls.length).toBeGreaterThan(index),
    )
    viewer.stdin.write(String(pick))
    await yieldMacrotask()
    viewer.stdin.write(ENTER)
  }
}

/**
 * Types X之X's Query, presses Enter, and transcribes its eighteen Rounds,
 * each committed once its strip passes.
 */
async function transcribeXZhiX(viewer: MountedScreen): Promise<void> {
  viewer.stdin.write(xZhiX.query)
  await waitFor(() => expect(viewer.plain()).toContain(xZhiX.query))
  viewer.stdin.write(ENTER)
  const linePositions = [1, 2, 3, 4, 5, 6] as const
  const roundNumbers = [1, 2, 3] as const
  for (let index = 0; index < 18; index += 1) {
    const lineAt = linePositions[Math.floor(index / 3)] ?? 6
    const roundAt = roundNumbers[index % 3] ?? 3
    await waitFor(() => {
      expect(viewer.plain()).toContain(transcriptionTitle(lineAt, roundAt))
      expect(viewer.plain()).toContain(stripText({ strip: 'complete' }))
    })
    // Ink binds the newly drawn form's keys in a passive effect.
    await yieldMacrotask()
    const counts = xZhiXCounts(index + 1)
    for (const [at, count] of [
      counts.pilesLeft,
      counts.remainderLeft,
      counts.pilesRight,
      counts.remainderRight,
    ].entries()) {
      if (at > 0) {
        viewer.stdin.write(TAB)
        await yieldMacrotask()
      }
      viewer.stdin.write(count)
      await yieldMacrotask()
    }
    await waitFor(() =>
      expect(viewer.plain()).toContain(stripText({ strip: 'passes' })),
    )
    viewer.stdin.write(ENTER)
  }
}

/** The kept line on stderr for `consultation` in this Journal folder. */
const keptLineOf = (
  journalFolder: string,
  consultation: Consultation,
): string =>
  line(
    consultationKeptLine(
      path.join(journalFolder, consultationFileName(consultation)),
      paletteFor(true),
    ),
  )

/** The kept line on stderr for X之X in this Journal folder. */
const keptLine = (journalFolder: string): string =>
  keptLineOf(journalFolder, expectedConsultation())

/** What a fresh Store reads back: X之X alone, under its file name. */
async function expectKept(journalFolder: string): Promise<void> {
  expect(await filesIn(journalFolder)).toEqual([
    consultationFileName(expectedConsultation()),
  ])
  expect(await keptIn(journalFolder)).toStrictEqual({
    consultations: [expectedConsultation()],
    unreadable: [],
  })
}

const homeOptions: HomeOptions = {
  mode: 'full-screen',
  numericInput: true,
  wrapWidth: 120,
  automaticPace: {
    sliderSweepMs: 1800,
    castBounceMs: 1500,
    castRevealMs: 100_000,
  },
  virtualPace: { sliderSweepMs: 1800 },
  physicalPace: { revealMs: 0 },
  bannerIntervalMs: 2160,
}

const homeRun =
  (ports: CommandPorts) =>
  (io: CommandIo): Promise<ExitCode> =>
    homeFullScreenRun(io, ports, defaultReadingPreference, homeOptions)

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

/** Chooses `item` on Home's menu, the first screen; gives the item's screen. */
async function open(
  started: Started<ExitCode>,
  item: HomeItem,
): Promise<MountedScreen> {
  const home = await screenAt(started, 0)
  for (let down = homeItems.indexOf(item); down > 0; down -= 1) {
    home.stdin.write(ARROW_DOWN)
    await yieldMacrotask()
  }
  await waitFor(() => expect(focusedIn(home.plain())).toBe(item))
  home.stdin.write(ENTER)
  return screenAt(started, 1)
}

const recordRun =
  (ports: CommandPorts) =>
  (io: CommandIo): Promise<FullScreenOutcome> =>
    recordFullScreenRun(io, ports, defaultReadingPreference, 'full-screen')

/** Waits for the `index`th screen to show the Record form, its keys bound. */
async function recordFormAt<Result>(
  started: Started<Result>,
  index: number,
): Promise<MountedScreen> {
  const form = await screenAt(started, index)
  await waitFor(() => expect(form.plain()).toContain(recordTitle))
  await yieldMacrotask()
  return form
}

const CTRL_D = '\u0004'

const weirQuery = 'Will the invented weir at Fallowmere hold?'

/**
 * Fills the Record form from its opening, the Query focused, field by
 * field in Tab order: the weir's Query, 2026-11-02 21:14 at the offset the
 * form opened with, X之X's own, Line 1 at 9 and the rest at 7.
 */
async function fillWeir(form: MountedScreen): Promise<void> {
  for (const key of [
    ...weirQuery,
    TAB,
    ...'2026-11-02',
    TAB,
    ...'21:14',
    TAB,
    TAB,
    '9',
    ...Array.from({ length: 5 }, () => '7'),
  ]) {
    form.stdin.write(key)
    await yieldMacrotask()
  }
}

/**
 * The weir as recorded: its Id read at X之X's moment, the Clock `portsOver`
 * gives, with the Id's draws alone.
 */
function weirRecorded(): RecordedConsultation {
  if (!isQuery(weirQuery)) throw new Error('a blank Query')
  return {
    origin: 'recorded',
    id: expectedConsultation().id,
    query: weirQuery,
    divinedAt: xZhiX.divinedAt,
    transformation: [9, 7, 7, 7, 7, 7],
  }
}

const buildBug = new Error('an invented bug in building the Readout')

/**
 * The ports with the Catalogue's passages held, so the Readout, a
 * Record's or a Casting's, is held as it is built: `started` settles as they are asked
 * for, and they are answered once `release` is called, by the bundled
 * Catalogue or, `build: 'throws'`, by a list that throws at its first
 * use, an error that is no port's failure. Every keep the Store starts
 * is in `keeps`, so a row can wait for any of them to settle. The Random
 * Source gives `draws`, the Id's alone unless a row names others.
 */
function withBuildHeld(
  journalFolder: string,
  build: 'succeeds' | 'throws',
  draws: readonly number[] = idDraws,
) {
  const started = deferred()
  const released = deferred()
  const keeps: Promise<unknown>[] = []
  const ports = portsOver(
    {
      journalFolder,
      draws,
      scriptureCatalogue: {
        ...bundledScriptureCatalogue,
        passageTexts: async (
          ...args: Parameters<typeof bundledScriptureCatalogue.passageTexts>
        ) => {
          started.settle()
          await released.promise
          return build === 'throws'
            ? throwingList(buildBug)
            : bundledScriptureCatalogue.passageTexts(...args)
        },
      },
    },
    [],
  )
  const store = ports.consultationStore
  return {
    ports: {
      ...ports,
      consultationStore: {
        ...store,
        keep: (consultation: Parameters<typeof store.keep>[0]) => {
          const keeping = store.keep(consultation)
          keeps.push(keeping)
          return keeping
        },
      },
    },
    started: started.promise,
    release: released.settle,
    keeps,
  }
}

/** Released: any step the build's answer starts has run, and any keep settled. */
async function releasedAndSettled(held: ReturnType<typeof withBuildHeld>) {
  held.release()
  await yieldMacrotask()
  await Promise.allSettled(held.keeps)
}

/**
 * As `ended`, failing with its reason if the run has not ended within 5 s:
 * for a row where a run waiting for a keep it never starts would hang.
 */
async function endedWithin5s<Result>(
  started: Started<Result>,
): Promise<Result | string> {
  const hung = deferred()
  const timer = setTimeout(hung.settle, 5000)
  try {
    return await Promise.race([
      ended(started),
      hung.promise.then(() => 'the run did not end within 5 s'),
    ])
  } finally {
    clearTimeout(timer)
  }
}

describe('a screen that goes by itself at the first ready screen', () => {
  it.each(commands)(
    '$command: the screen line alone, exit 1, not interrupted, no listener left',
    async ({ command, run, touched: expected }) => {
      const touched: string[] = []
      const started = startRun(run(idlePorts(touched)))
      await screenAt(started, 0)
      started.going.go(0)

      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(screenFailed(command))
      expect(started.recording.screens).toHaveLength(1)
      expect(touched).toEqual(expected)
    },
  )

  it('gone before mount returns: the screen line alone, exit 1, not interrupted', async () => {
    const touched: string[] = []
    const started = startRun(randomRun(idlePorts(touched)), {
      goneAsMounted: true,
    })

    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram-random'))
    expect(touched).toEqual([])
  })

  it('a normal quit takes the screen down itself: a later report of it gone is not heard, nothing written, exit 0', async () => {
    const touched: string[] = []
    const started = startRun(randomRun(idlePorts(touched)), {
      reportedAfterUnmount: true,
    })
    const viewer = await screenAt(started, 0)
    viewer.stdin.write(ESCAPE)

    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
    await yieldMacrotask()
    expect(started.terminal.stderr()).toBe('')
  })
})

describe('Home', () => {
  it('its own menu screen goes: hexagram’s screen line alone, exit 1', async () => {
    const touched: string[] = []
    const started = startRun(homeRun(idlePorts(touched)))
    await screenAt(started, 0)
    started.going.go(0)

    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram'))
    expect(started.recording.screens).toHaveLength(1)
    expect(touched).toEqual([])
  })

  it('an item’s screen goes: the item’s screen line alone, Home ends exit 1, not drawn again', async () => {
    const started = startRun(homeRun(idlePorts([])))
    await open(started, 'explore')
    started.going.go(1)

    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram-playground'))
    await yieldMacrotask()
    expect(started.recording.screens).toHaveLength(2)
  })

  it('Record’s screen goes: the line names hexagram, Home ends exit 1, not drawn again', async () => {
    // The form reads the Clock for its Divined At.
    const clock = { now: () => xZhiX.divinedAt }
    const started = startRun(homeRun(idlePorts([], { clock })))
    await open(started, 'record')
    started.going.go(1)

    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram'))
    await yieldMacrotask()
    expect(started.recording.screens).toHaveLength(2)
  })

  it('a casting item’s screen goes while its keep is held, then a SIGINT: the kept line and the item’s screen line, Home ends exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const held = withKeepHeld(portsOver({ journalFolder }, []))
    const started = startRun(homeRun(held.ports))
    const viewer = await open(started, 'automatic')
    await castAndSkip(viewer)
    await held.started
    started.going.go(1)
    started.terminal.interrupt()
    await yieldMacrotask()
    expect(started.terminal.stderr()).toBe('')
    held.release()

    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(
      keptLine(journalFolder) + screenFailed('hexagram-random'),
    )
    expect(started.recording.screens).toHaveLength(2)
    await expectKept(journalFolder)
  })
})

describe('a Viewer that fails as it is drawn, caught by its own boundary', () => {
  const crash = new Error('an invented failure drawing the Viewer')

  // React reports the error the boundary catches on the console.
  beforeEach(() => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    return () => {
      quiet.mockRestore()
    }
  })

  it('hexagram-history’s first screen: the screen line alone, exit 1, not interrupted', async () => {
    const touched: string[] = []
    const run = commands.find((each) => each.command === 'hexagram-history')
    if (run === undefined) throw new Error('no hexagram-history')
    const started = startRun(run.run(idlePorts(touched)))
    crashViewer(await screenAt(started, 0), crash)

    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram-history'))
    expect(started.recording.screens).toHaveLength(1)
    expect(touched).toEqual(['Consultation Store'])
  })

  it('Home’s menu: hexagram’s screen line alone, exit 1', async () => {
    const touched: string[] = []
    const started = startRun(homeRun(idlePorts(touched)))
    crashViewer(await screenAt(started, 0), crash)

    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram'))
    expect(started.recording.screens).toHaveLength(1)
    expect(touched).toEqual([])
  })

  it('an item opened from Home: the item’s screen line alone, Home ends exit 1, not drawn again', async () => {
    const started = startRun(homeRun(idlePorts([])))
    crashViewer(await open(started, 'explore'), crash)

    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram-playground'))
    await yieldMacrotask()
    expect(started.recording.screens).toHaveLength(2)
  })

  it('Record opened from Home: the line names hexagram, Home ends exit 1, not drawn again', async () => {
    // The form reads the Clock for its Divined At.
    const clock = { now: () => xZhiX.divinedAt }
    const started = startRun(homeRun(idlePorts([], { clock })))
    crashViewer(await open(started, 'record'), crash)

    expect(await ended(started)).toBe(1)
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram'))
    await yieldMacrotask()
    expect(started.recording.screens).toHaveLength(2)
  })

  describe('while a write is held, stdin ending too', () => {
    // The boundary's report waits for the write to settle, so in either
    // order the run hears stdin's end first; the screen line still comes
    // last.
    const orders = [
      {
        order: 'the throw, then stdin ends',
        act: (viewer: MountedScreen, terminal: Terminal) => {
          crashViewer(viewer, crash)
          terminal.endStdin()
        },
      },
      {
        order: 'stdin ends, then the throw',
        act: (viewer: MountedScreen, terminal: Terminal) => {
          terminal.endStdin()
          crashViewer(viewer, crash)
        },
      },
    ]

    it.each(orders)(
      'Record from Home, its keep held; $order: the kept line, the stdin line, then hexagram’s screen line, exit 1',
      async ({ act }) => {
        const journalFolder = await temporaryJournal()
        const held = withKeepHeld(
          portsOver({ journalFolder, draws: idDraws }, []),
        )
        const started = startRun(recordRun(held.ports))
        const form = await recordFormAt(started, 0)
        await fillWeir(form)
        form.stdin.write(ENTER)
        await held.started
        act(form, started.terminal)
        await yieldMacrotask()
        expect(started.terminal.stderr()).toBe('')
        held.release()

        expect(await ended(started)).toEqual({
          exitCode: 1,
          interrupted: false,
        })
        expect(started.terminal.stderr()).toBe(
          keptLineOf(journalFolder, weirRecorded()) +
            line(stdinUnreadableLine('hexagram')) +
            screenFailed('hexagram'),
        )
        expect(await keptConsultations(journalFolder)).toStrictEqual([
          weirRecorded(),
        ])
      },
    )

    it.each(orders)(
      'hexagram-history, a Recorded Consultation’s keep held; $order: the kept line, the stdin line, then the screen line, exit 1',
      async ({ act }) => {
        const journalFolder = await temporaryJournal()
        const held = withKeepHeld(
          portsOver({ journalFolder, draws: idDraws }, []),
        )
        const started = startRun(historyRun(held.ports))
        const list = await screenAt(started, 0)
        list.stdin.write('r')
        await waitFor(() => expect(list.plain()).toContain(recordTitle))
        await yieldMacrotask()
        await fillWeir(list)
        list.stdin.write(ENTER)
        await held.started
        act(list, started.terminal)
        await yieldMacrotask()
        expect(started.terminal.stderr()).toBe('')
        held.release()

        expect(await ended(started)).toEqual({
          exitCode: 1,
          interrupted: false,
        })
        expect(started.terminal.stderr()).toBe(
          keptLineOf(journalFolder, weirRecorded()) +
            line(stdinUnreadableLine('hexagram-history')) +
            screenFailed('hexagram-history'),
        )
        expect(await keptConsultations(journalFolder)).toStrictEqual([
          weirRecorded(),
        ])
      },
    )

    it.each(orders)(
      'hexagram-history, a deletion held that succeeds; $order: the stdin line, then the screen line, exit 1, the file gone',
      async ({ act }) => {
        const journalFolder = await temporaryJournal()
        const ports = portsOver({ journalFolder }, [])
        await ports.consultationStore.keep(expectedConsultation())
        const held = withRemoveHeld(ports)
        const started = startRun(historyRun(held.ports))
        const list = await screenAt(started, 0)
        list.stdin.write(CTRL_D)
        await waitFor(() => {
          expect(list.plain()).toContain(deleteConsultationWording.title)
          expect(list.plain()).toContain(deleteConsultationWording.prompt)
        })
        await waitForReady(list.onConfirmationReady)
        list.stdin.write('y')
        await held.started
        act(list, started.terminal)
        await yieldMacrotask()
        expect(started.terminal.stderr()).toBe('')
        held.release()

        expect(await ended(started)).toEqual({
          exitCode: 1,
          interrupted: false,
        })
        expect(started.terminal.stderr()).toBe(
          line(stdinUnreadableLine('hexagram-history')) +
            screenFailed('hexagram-history'),
        )
        expect(await filesIn(journalFolder)).not.toContain(
          consultationFileName(expectedConsultation()),
        )
        expect(await keptConsultations(journalFolder)).toEqual([])
      },
    )

    it.each(orders)(
      'hexagram-random, its keep held; $order: the kept line, the stdin line, then the screen line, exit 1',
      async ({ act }) => {
        const journalFolder = await temporaryJournal()
        const held = withKeepHeld(portsOver({ journalFolder }, []))
        const started = startRun(randomRun(held.ports))
        const viewer = await screenAt(started, 0)
        await castAndSkip(viewer)
        await held.started
        act(viewer, started.terminal)
        await yieldMacrotask()
        expect(started.terminal.stderr()).toBe('')
        held.release()

        expect(await ended(started)).toEqual({
          exitCode: 1,
          interrupted: false,
        })
        expect(started.terminal.stderr()).toBe(
          keptLine(journalFolder) +
            line(stdinUnreadableLine('hexagram-random')) +
            screenFailed('hexagram-random'),
        )
        await expectKept(journalFolder)
      },
    )
  })

  describe('while a write is held, then a SIGINT', () => {
    it('Record, its keep held: ignored; the kept line, then hexagram’s screen line, exit 1, not interrupted', async () => {
      const journalFolder = await temporaryJournal()
      const held = withKeepHeld(
        portsOver({ journalFolder, draws: idDraws }, []),
      )
      const started = startRun(recordRun(held.ports))
      const form = await recordFormAt(started, 0)
      await fillWeir(form)
      form.stdin.write(ENTER)
      await held.started
      crashViewer(form, crash)
      started.terminal.interrupt()
      await yieldMacrotask()
      expect(started.terminal.stderr()).toBe('')
      held.release()

      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(
        keptLineOf(journalFolder, weirRecorded()) + screenFailed('hexagram'),
      )
      expect(await keptConsultations(journalFolder)).toStrictEqual([
        weirRecorded(),
      ])
    })

    it('hexagram-history, a Recorded Consultation’s keep held: ignored; the kept line, then the screen line, exit 1, not interrupted', async () => {
      const journalFolder = await temporaryJournal()
      const held = withKeepHeld(
        portsOver({ journalFolder, draws: idDraws }, []),
      )
      const started = startRun(historyRun(held.ports))
      const list = await screenAt(started, 0)
      list.stdin.write('r')
      await waitFor(() => expect(list.plain()).toContain(recordTitle))
      await yieldMacrotask()
      await fillWeir(list)
      list.stdin.write(ENTER)
      await held.started
      crashViewer(list, crash)
      started.terminal.interrupt()
      await yieldMacrotask()
      expect(started.terminal.stderr()).toBe('')
      held.release()

      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(
        keptLineOf(journalFolder, weirRecorded()) +
          screenFailed('hexagram-history'),
      )
      expect(await keptConsultations(journalFolder)).toStrictEqual([
        weirRecorded(),
      ])
    })

    it('hexagram-history, a deletion held that succeeds: ignored; the screen line alone, exit 1, not interrupted, the file gone', async () => {
      const journalFolder = await temporaryJournal()
      const ports = portsOver({ journalFolder }, [])
      await ports.consultationStore.keep(expectedConsultation())
      const held = withRemoveHeld(ports)
      const started = startRun(historyRun(held.ports))
      const list = await screenAt(started, 0)
      list.stdin.write(CTRL_D)
      await waitFor(() => {
        expect(list.plain()).toContain(deleteConsultationWording.title)
        expect(list.plain()).toContain(deleteConsultationWording.prompt)
      })
      await waitForReady(list.onConfirmationReady)
      list.stdin.write('y')
      await held.started
      crashViewer(list, crash)
      started.terminal.interrupt()
      await yieldMacrotask()
      expect(started.terminal.stderr()).toBe('')
      held.release()

      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(screenFailed('hexagram-history'))
      expect(await filesIn(journalFolder)).not.toContain(
        consultationFileName(expectedConsultation()),
      )
      expect(await keptConsultations(journalFolder)).toEqual([])
    })
  })

  describe('while the Readout is built, held', () => {
    it.each([
      {
        build: 'throws' as const,
        shown: 'throws an error no port gave',
      },
      { build: 'succeeds' as const, shown: 'succeeds' },
    ])(
      'Record, the screen failing as it is drawn; the build then $shown: hexagram’s screen line alone, exit 1, not interrupted, nothing kept',
      async ({ build }) => {
        const journalFolder = await temporaryJournal()
        const held = withBuildHeld(journalFolder, build)
        const started = startRun(recordRun(held.ports))
        const form = await recordFormAt(started, 0)
        await fillWeir(form)
        form.stdin.write(ENTER)
        await held.started
        crashViewer(form, crash)
        await yieldMacrotask()
        await releasedAndSettled(held)

        expect(await ended(started)).toEqual({
          exitCode: 1,
          interrupted: false,
        })
        expect(started.terminal.stderr()).toBe(screenFailed('hexagram'))
        expect(await filesIn(journalFolder)).toEqual([])
      },
    )

    it('hexagram-history’s Record, the screen failing as it is drawn; the build then throws an error that is no port’s failure: the screen line alone, exit 1, not interrupted, nothing kept', async () => {
      const journalFolder = await temporaryJournal()
      const held = withBuildHeld(journalFolder, 'throws')
      const started = startRun(historyRun(held.ports))
      const list = await screenAt(started, 0)
      list.stdin.write('r')
      await waitFor(() => expect(list.plain()).toContain(recordTitle))
      await yieldMacrotask()
      await fillWeir(list)
      list.stdin.write(ENTER)
      await held.started
      crashViewer(list, crash)
      await yieldMacrotask()
      await releasedAndSettled(held)

      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(screenFailed('hexagram-history'))
      expect(await filesIn(journalFolder)).toEqual([])
    })

    it('Record, its screen gone by itself; the build then succeeds: hexagram’s screen line alone, exit 1, not interrupted, nothing kept', async () => {
      const journalFolder = await temporaryJournal()
      const held = withBuildHeld(journalFolder, 'succeeds')
      const started = startRun(recordRun(held.ports))
      const form = await recordFormAt(started, 0)
      await fillWeir(form)
      form.stdin.write(ENTER)
      await held.started
      started.going.go(0)
      await yieldMacrotask()
      await releasedAndSettled(held)

      // A run that waits for a keep the gone screen never starts would
      // hang: bounded, so it fails with its reason instead.
      const outcome = await endedWithin5s(started)
      expect(outcome).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(screenFailed('hexagram'))
      expect(await filesIn(journalFolder)).toEqual([])
    })

    it.each([
      {
        command: 'hexagram',
        shown: 'Record',
        run: recordRun,
        formOf: (started: Started<FullScreenOutcome>) =>
          recordFormAt(started, 0),
      },
      {
        command: 'hexagram-history',
        shown: 'hexagram-history’s Record',
        run: historyRun,
        formOf: async (started: Started<FullScreenOutcome>) => {
          const list = await screenAt(started, 0)
          list.stdin.write('r')
          await waitFor(() => expect(list.plain()).toContain(recordTitle))
          await yieldMacrotask()
          return list
        },
      },
    ])(
      '$shown, its screen gone by itself; the build then throws an error no port gave: the screen line alone, exit 1, not interrupted, nothing kept',
      async ({ command, run, formOf }) => {
        const journalFolder = await temporaryJournal()
        const held = withBuildHeld(journalFolder, 'throws')
        const started = startRun(run(held.ports))
        const form = await formOf(started)
        await fillWeir(form)
        form.stdin.write(ENTER)
        await held.started
        started.going.go(0)
        await yieldMacrotask()
        // The stray keep, if any, starts after the run has ended: settled
        // here, before the Journal is read.
        await releasedAndSettled(held)

        // A run that waits for a keep it then refuses would hang: bounded,
        // so it fails with its reason instead.
        const outcome = await endedWithin5s(started)
        expect(outcome).toEqual({ exitCode: 1, interrupted: false })
        expect(started.terminal.stderr()).toBe(screenFailed(command))
        expect(await filesIn(journalFolder)).toEqual([])
      },
    )
  })
})

describe('a screen that goes while a keep is owed', () => {
  it('the screen goes while the keep runs: the keep completes, the kept line, then the screen line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const held = withKeepHeld(portsOver({ journalFolder }, []))
    const started = startRun(randomRun(held.ports))
    const viewer = await screenAt(started, 0)
    await castAndSkip(viewer)
    await held.started
    started.going.go(0)
    await yieldMacrotask()
    expect(started.terminal.stderr()).toBe('')
    held.release()

    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(
      keptLine(journalFolder) + screenFailed('hexagram-random'),
    )
    await expectKept(journalFolder)
  })

  it('stdin ends during the keep, then the screen goes before the run takes it down: the kept line, the stdin line, then the screen line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const held = withKeepHeld(portsOver({ journalFolder }, []))
    const started = startRun(randomRun(held.ports))
    const viewer = await screenAt(started, 0)
    await castAndSkip(viewer)
    await held.started
    started.terminal.endStdin()
    await yieldMacrotask()
    started.going.go(0)
    await yieldMacrotask()
    expect(started.terminal.stderr()).toBe('')
    held.release()

    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(
      keptLine(journalFolder) +
        line(stdinUnreadableLine('hexagram-random')) +
        screenFailed('hexagram-random'),
    )
    await expectKept(journalFolder)
  })

  it.each([
    { after: 'stdin ends', act: (terminal: Terminal) => terminal.endStdin() },
    { after: 'a SIGINT', act: (terminal: Terminal) => terminal.interrupt() },
  ])(
    'the screen goes during the keep, then $after: ignored; the kept line and the screen line, exit 1, not interrupted',
    async ({ act }) => {
      const journalFolder = await temporaryJournal()
      const held = withKeepHeld(portsOver({ journalFolder }, []))
      const started = startRun(randomRun(held.ports))
      const viewer = await screenAt(started, 0)
      await castAndSkip(viewer)
      await held.started
      started.going.go(0)
      act(started.terminal)
      await yieldMacrotask()
      expect(started.terminal.stderr()).toBe('')
      held.release()

      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(
        keptLine(journalFolder) + screenFailed('hexagram-random'),
      )
      await expectKept(journalFolder)
    },
  )

  it('the screen goes while the Readout is built, then a step throws an error that is no port’s failure, the keep it owes not yet started: the screen line alone, exit 1, the error not rethrown, nothing kept', async () => {
    const bug = new Error('an invented bug in building the Readout')
    const names = deferred()
    const keeps: Promise<unknown>[] = []
    const journalFolder = await temporaryJournal()
    const ports = portsOver(
      {
        journalFolder,
        scriptureCatalogue: {
          ...bundledScriptureCatalogue,
          trigramNames: async () => {
            await names.promise
            return throwingList(bug)
          },
        },
      },
      [],
    )
    const store = ports.consultationStore
    const started = startRun(
      randomRun({
        ...ports,
        consultationStore: {
          ...store,
          keep: (consultation) => {
            const keeping = store.keep(consultation)
            keeps.push(keeping)
            return keeping
          },
        },
      }),
    )
    const viewer = await screenAt(started, 0)
    await castAndSkip(viewer)
    await waitFor(() => expect(viewer.plain()).toContain(keepingLine))
    started.going.go(0)
    await yieldMacrotask()
    names.settle()
    await yieldMacrotask()
    // A stray keep, if any, settled before the Journal is read.
    await Promise.allSettled(keeps)

    expect(await endedWithin5s(started)).toEqual({
      exitCode: 1,
      interrupted: false,
    })
    expect(started.terminal.stderr()).toBe(screenFailed('hexagram-random'))
    expect(await filesIn(journalFolder)).toEqual([])
  })
})

describe('a screen that goes by itself while a Casting’s Readout is built, held', () => {
  const runOf = (command: string) => {
    const found = commands.find((each) => each.command === command)
    if (found === undefined) throw new Error(`no ${command}`)
    return found.run
  }

  const builds = [
    { build: 'succeeds' as const, shown: 'succeeds' },
    { build: 'throws' as const, shown: 'throws an error no port gave' },
  ]
  const castingsOf = (
    castings: readonly {
      readonly command: string
      readonly draws: readonly number[]
      readonly cast: (viewer: MountedScreen) => Promise<void>
    }[],
  ) =>
    castings.flatMap((casting) =>
      builds.map((each) => ({ ...casting, ...each })),
    )

  const title =
    '$command, the build then $shown: the screen line alone, exit 1, not interrupted, nothing rethrown, nothing kept'

  async function castThenGo({
    command,
    draws,
    cast,
    build,
  }: ReturnType<typeof castingsOf>[number]): Promise<void> {
    const journalFolder = await temporaryJournal()
    const held = withBuildHeld(journalFolder, build, draws)
    const started = startRun(runOf(command)(held.ports))
    await cast(await screenAt(started, 0))
    await held.started
    started.going.go(0)
    await yieldMacrotask()
    // A stray keep, if any, starts after the run has ended: settled
    // here, before the Journal is read.
    await releasedAndSettled(held)

    expect(await endedWithin5s(started)).toEqual({
      exitCode: 1,
      interrupted: false,
    })
    expect(started.terminal.stderr()).toBe(screenFailed(command))
    expect(await filesIn(journalFolder)).toEqual([])
  }

  it.each(
    castingsOf([
      { command: 'hexagram-random', draws: allDraws, cast: castAndSkip },
      { command: 'hexagram-interactive', draws: idDraws, cast: divideXZhiX },
    ]),
  )(title, { timeout: 30_000 }, castThenGo)

  // Eighteen Rounds transcribed count by count take longest.
  it.each(
    castingsOf([
      { command: 'hexagram-manual', draws: idDraws, cast: transcribeXZhiX },
    ]),
  )(title, { timeout: 60_000 }, castThenGo)

  it(
    'Home’s hexagram-random item, the build then succeeds: the item’s screen line alone, Home ends exit 1, not drawn again, nothing kept',
    { timeout: 30_000 },
    async () => {
      const journalFolder = await temporaryJournal()
      const held = withBuildHeld(journalFolder, 'succeeds', allDraws)
      const started = startRun(homeRun(held.ports))
      const viewer = await open(started, 'automatic')
      await castAndSkip(viewer)
      await held.started
      started.going.go(1)
      await yieldMacrotask()
      // A stray keep, if any, starts after the run has ended: settled
      // here, before the Journal is read.
      await releasedAndSettled(held)

      expect(await endedWithin5s(started)).toBe(1)
      expect(started.terminal.stderr()).toBe(screenFailed('hexagram-random'))
      expect(started.recording.screens).toHaveLength(2)
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )
})

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
)
const repositoryRoot = path.resolve(packageRoot, '..', '..')
const screenFails = path.join(
  packageRoot,
  'tests',
  'support',
  'screen-fails-from-the-root.ts',
)

interface Ended {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
}

/**
 * Runs the harness from the repository root as a root script runs a bin,
 * with tsx as a loader and the `source` condition; stdin stays open, as a
 * terminal's does.
 */
function fromTheRoot(how: string): Promise<Ended> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env }
  delete childEnv.NO_COLOR
  delete childEnv.FORCE_COLOR
  delete childEnv.CI
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--conditions=source', screenFails, how],
      {
        cwd: repositoryRoot,
        env: childEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 25_000,
      },
    )
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => {
      resolve({ stdout, stderr, code })
    })
  })
}

const showCursor = '\u001B[?25h'

describe('from the root, through Ink’s real mount', () => {
  it.each([
    { how: 'first', shown: 'a throw outside the Viewer as it is first drawn' },
    { how: 'later', shown: 'a throw outside the Viewer once it is drawn' },
    { how: 'exit', shown: 'Ink’s own exit, with no error' },
    {
      how: 'inside',
      shown: 'a throw inside the Viewer that its own boundary catches',
    },
  ])(
    '$shown: the screen line alone on stderr, exit 1, no port touched, the process exits 0, never 13',
    { timeout: 30_000 },
    async ({ how }) => {
      const exited = await fromTheRoot(how)
      // Ink shows the cursor again on stderr too as the process exits.
      expect(exited.stderr.replaceAll(showCursor, '')).toBe(
        screenFailed('hexagram-playground'),
      )
      expect(exited.stdout.endsWith('\nexit 1\n[]\n')).toBe(true)
      expect(exited.code).toBe(0)
    },
  )
})
