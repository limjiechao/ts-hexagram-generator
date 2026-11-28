import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { setImmediate } from 'node:timers'

import type { ConsultationStore } from '@hexagram/application/consultation-store'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { isConsultationId } from '@hexagram/consultation-journal/consultation-id'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { CompleteCasting, PartialCasting } from '@hexagram/oracle/casting'
import { divide, emptyCasting, nextRound } from '@hexagram/oracle/division'
import type { Remainder } from '@hexagram/oracle/remainder'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { consultationFileName } from '@hexagram/store-markdown/markdown-consultation-store'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  consultationKeptLine,
  portFailureLine,
  stdinUnreadableLine,
  stdoutUnwritableLine,
} from '#src/commands/plain-casting-wording.js'
import {
  randomFullScreenRun,
  type RandomFullScreenOptions,
} from '#src/commands/random-full-screen.js'
import { paletteFor } from '#src/readout/palette.js'
import {
  abandonCasting,
  blankQueryLine,
  discardConsultation,
  keepFailedLine,
  keyHints,
  leaveQuery,
  progressLine,
  sliderTitle,
  typedRevealHeading,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
  colourParameters,
  fitsTerminal,
  plainFrame,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_C, ENTER, ESCAPE, SPACE } from '../support/keystrokes.js'
import { noFullScreen } from '../support/no-full-screen.js'
import {
  brokenPipe,
  filesIn,
  idDraws,
  idRandomPart,
  keptIn,
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
  throwingList,
  timeCharacters,
  unwritableJournal as unwritableJournalIn,
  type PortOptions,
} from '../support/plain-casting-ports.js'
import { inkSectionsFixture, readoutCases } from '../support/readout-cases.js'

// `hexagram-random` full-screen (CLI manual, sections 6.1 and 6.3):
// `randomFullScreenRun` driven in process, its Viewer mounted on a
// recording terminal drawn by ink-testing-library, never the process's
// own. The ports are the real Markdown Store over a Journal in a fresh
// folder under the system's temporary directory, never the repository's
// own Journal; the bundled Catalogue; and a Clock and a Random Source
// scripted to give the Readout fixtures' X之X case, cast by Automatic
// Division. Every key waits for a witness (ADR-0012); every Query is
// invented. Each row checks how the run ends: what it writes to stderr
// once the Viewer is taken down, its exit code, what the Journal holds,
// and that every listener it added is gone.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const line = (text: string): string => `${text}\n`

const castCase = readoutCases.find((each) => each.name === 'cast-x-zhi-x')
if (castCase?.consultation.origin !== 'cast') throw new Error('no cast case')
/** X之X, cast by Automatic Division, the one such case among the fixtures. */
const xZhiX = castCase.consultation
const xZhiXSections = inkSectionsFixture('ink-cast-x-zhi-x.json')

// The draws and the Consultation below repeat `random-plain.test.ts`'s:
// both runs cast through use case 1's steps from the Empty Casting
// (ADR-0038), so they draw alike.

const remainders: readonly Remainder[] = [1, 2, 3, 4]

/**
 * The draws by which the Remainder-Group policy makes this Casting's Picks
 * (ADR-0023): for each Round, the draw of the Pick's Remainder Group, then
 * its place within the group.
 */
function pickDraws(casting: CompleteCasting): number[] {
  const draws: number[] = []
  let partial: PartialCasting = emptyCasting
  for (const pick of casting.rounds.flat().map((round) => round.pick)) {
    const next = nextRound(partial)
    if (next.outcome !== 'next') throw new Error('the Casting did not replay')
    const at = remainders.findIndex((remainder) =>
      next.round.remainderGroups[remainder].includes(pick),
    )
    const remainder = remainders[at]
    if (remainder === undefined) throw new Error(`no group holds ${pick}`)
    draws.push(at, next.round.remainderGroups[remainder].indexOf(pick))
    const result = divide(partial, pick)
    if (result.outcome !== 'divided') throw new Error(`refused Pick ${pick}`)
    if (result.casting.state === 'partial') partial = result.casting
  }
  return draws
}

/** Every draw a run makes: the eighteen Picks, then the Id's sixteen. */
const allDraws = [...pickDraws(xZhiX.casting), ...idDraws]

/** The Cast Consultation a run keeps of X之X's Query, by Automatic Division. */
function expectedConsultation(): CastConsultation {
  if (!isQuery(xZhiX.query)) throw new Error('a blank Query')
  const id = `${timeCharacters(xZhiX.divinedAt.epochMilliseconds)}${idRandomPart}`
  if (!isConsultationId(id)) throw new Error(`${id} is no ULID`)
  return { ...xZhiX, id, divisionMethod: 'automatic' }
}

afterEach(removeTemporaryJournals)

const temporaryJournal = () => temporaryJournalIn('random-full-screen-')
const unwritableJournal = () => unwritableJournalIn('random-full-screen-')

/**
 * The run's ports over the real Markdown Store: a Clock that reads X之X's
 * Divined At and a Random Source that gives `allDraws`, unless the options
 * name others. Every use is recorded in `touched`.
 */
function portsOver(options: PortOptions, touched: string[]): CommandPorts {
  return recordingPorts(
    options,
    { moment: xZhiX.divinedAt, draws: allDraws },
    touched,
  )
}

/** A step the test settles when it chooses. */
function deferred() {
  let settle: () => void = () => {}
  const promise = new Promise<void>((resolve) => {
    settle = resolve
  })
  return { promise, settle }
}

/**
 * The ports with the Store's keep held: `started` settles as a keep
 * begins, and the keep goes on to the real Store once `release` is called.
 */
function withKeepHeld(ports: CommandPorts) {
  const started = deferred()
  const released = deferred()
  const store = ports.consultationStore
  const keep: ConsultationStore['keep'] = async (consultation) => {
    started.settle()
    await released.promise
    return store.keep(consultation)
  }
  return {
    ports: { ...ports, consultationStore: { ...store, keep } },
    started: started.promise,
    release: released.settle,
  }
}

/** A listener of any event, called with its event's own arguments. */
type Listener = (value: never) => void

/** Calls each listener with `args`; false when none was listening. */
function emit(listeners: ReadonlySet<Listener>, args: readonly unknown[]) {
  // Counted before they are called, since a listener may remove itself.
  const heard = listeners.size > 0
  for (const listener of Array.from(listeners))
    Reflect.apply(listener, undefined, args)
  return heard
}

/**
 * A TTY whose streams the test drives: stdin can end or fail, stdout and
 * stderr can fail, and a SIGINT can come from outside the terminal's keys.
 * What is written to stderr goes into `log` too, after any `unmounted` the
 * recording mount writes there, so the order of the two can be checked.
 * Its own `mountFullScreen` throws: the run is given its mount directly.
 */
function fullScreenTerminal(env: CommandIo['env']) {
  const stdout: string[] = []
  const stderr: string[] = []
  const log: string[] = []
  const stdinEvents = {
    data: new Set<Listener>(),
    end: new Set<Listener>(),
    error: new Set<Listener>(),
  }
  const stdoutEvents = {
    resize: new Set<Listener>(),
    error: new Set<Listener>(),
  }
  const stderrEvents = {
    resize: new Set<Listener>(),
    error: new Set<Listener>(),
  }
  const interrupts = new Set<() => void>()
  let unheardErrors = 0
  const output = (
    chunks: string[],
    events: typeof stdoutEvents,
    written?: (chunk: string) => void,
  ) => ({
    isTTY: true,
    columns: 220,
    rows: 40,
    write: (chunk: string, callback?: (error?: Error | null) => void) => {
      chunks.push(chunk)
      written?.(chunk)
      if (callback !== undefined)
        setImmediate(() => {
          callback()
        })
      return true
    },
    on: (event: 'resize' | 'error', listener: Listener) => {
      events[event].add(listener)
    },
    off: (event: 'resize' | 'error', listener: Listener) => {
      events[event].delete(listener)
    },
  })
  const io: CommandIo = {
    stdin: {
      isTTY: true,
      setRawMode: () => {},
      on: (event: 'data' | 'end' | 'error', listener: Listener) => {
        stdinEvents[event].add(listener)
      },
      off: (event: 'data' | 'end' | 'error', listener: Listener) => {
        stdinEvents[event].delete(listener)
      },
      pause: () => {},
    },
    signals: {
      on: (_event: 'SIGINT', listener: () => void) => {
        interrupts.add(listener)
      },
      off: (_event: 'SIGINT', listener: () => void) => {
        interrupts.delete(listener)
      },
    },
    stdout: output(stdout, stdoutEvents),
    stderr: output(stderr, stderrEvents, (chunk) => {
      log.push(`stderr: ${chunk}`)
    }),
    isTTY: true,
    rows: 40,
    columns: 220,
    env,
    mountFullScreen: noFullScreen,
  }
  const fail = (listeners: ReadonlySet<Listener>, error: Error): void => {
    if (!emit(listeners, [error])) unheardErrors += 1
  }
  return {
    io,
    log,
    stdout: () => stdout.join(''),
    stderr: () => stderr.join(''),
    endStdin: () => {
      emit(stdinEvents.end, [])
    },
    failStdin: (error: Error) => {
      fail(stdinEvents.error, error)
    },
    failStdout: (error: Error) => {
      fail(stdoutEvents.error, error)
    },
    failStderr: (error: Error) => {
      fail(stderrEvents.error, error)
    },
    interrupt: () => {
      for (const listener of Array.from(interrupts)) listener()
    },
    unheardErrors: () => unheardErrors,
    listening: () => ({
      stdinData: stdinEvents.data.size,
      stdinEnd: stdinEvents.end.size,
      stdinError: stdinEvents.error.size,
      stdoutError: stdoutEvents.error.size,
      stdoutResize: stdoutEvents.resize.size,
      stderrError: stderrEvents.error.size,
      stderrResize: stderrEvents.resize.size,
      interrupt: interrupts.size,
    }),
  }
}

type Terminal = ReturnType<typeof fullScreenTerminal>

/** The pace a row plays back at, with typed input or the slider. */
const typedPace = (castRevealMs: number): RandomFullScreenOptions['pace'] => ({
  sliderSweepMs: 1800,
  castBounceMs: 1500,
  castRevealMs,
})

/** A slider that steps every 30 ms and settles as soon as it may. */
const quickSliderPace: RandomFullScreenOptions['pace'] = {
  sliderSweepMs: 1,
  castBounceMs: 1,
  castRevealMs: 700,
}

const mounts: RecordingMount[] = []

afterEach(() => {
  for (const each of mounts.splice(0)) each.cleanUp()
})

interface Started {
  readonly terminal: Terminal
  readonly screen: RecordingMount
  readonly viewer: MountedScreen
  /**
   * Waits for the run to settle, then checks it let go of the terminal:
   * every listener it added removed, no stream error left unheard, and
   * the Viewer taken down.
   */
  readonly ended: () => Promise<PromiseSettledResult<ExitCode>>
  /** As `ended`, for a run that must resolve: its exit code. */
  readonly exitCode: () => Promise<ExitCode>
}

/**
 * Starts `randomFullScreenRun` over the ports, with typed input unless the
 * mode is `full-screen`, and waits for its Viewer's key handler.
 */
async function start(options: {
  readonly ports: CommandPorts
  readonly mode?: RandomFullScreenOptions['mode']
  readonly env?: CommandIo['env']
  readonly pace?: RandomFullScreenOptions['pace']
}): Promise<Started> {
  const terminal = fullScreenTerminal(options.env ?? {})
  const screen = recordingMount({ columns: 220, rows: 40 }, terminal.log)
  mounts.push(screen)
  const settled = Promise.allSettled([
    // Called on a later microtask, so a run that throws as it is called
    // settles as a rejection too.
    Promise.resolve().then(() =>
      randomFullScreenRun(
        terminal.io,
        screen.mount,
        options.ports,
        defaultReadingPreference,
        {
          mode: options.mode ?? 'full-screen, typed input',
          wrapWidth: 120,
          pace: options.pace ?? typedPace(100_000),
        },
      ),
    ),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  const viewer = await Promise.race([
    screen.mounted(),
    settled.then((outcome) => {
      throw new Error(
        outcome.status === 'rejected'
          ? `the run ended before mounting a Viewer: ${String(outcome.reason)}`
          : `the run ended with ${String(outcome.value)} before mounting a Viewer`,
      )
    }),
  ])
  await waitForReady(viewer.onReady)
  const ended = async () => {
    const outcome = await settled
    expect(terminal.listening()).toEqual({
      stdinData: 0,
      stdinEnd: 0,
      stdinError: 0,
      stdoutError: 0,
      stdoutResize: 0,
      stderrError: 0,
      stderrResize: 0,
      interrupt: 0,
    })
    expect(terminal.unheardErrors()).toBe(0)
    expect(screen.screens.every((each) => each.unmounted())).toBe(true)
    return outcome
  }
  return {
    terminal,
    screen,
    viewer,
    ended,
    exitCode: async () => {
      const outcome = await ended()
      if (outcome.status === 'rejected') throw outcome.reason
      return outcome.value
    },
  }
}

/** Types the Query as one chunk and waits to see it in the Query box. */
async function typeQuery(viewer: MountedScreen, query: string): Promise<void> {
  viewer.stdin.write(query)
  await waitFor(() => expect(viewer.plain()).toContain(query))
}

/** Types X之X's Query and presses Enter, which casts. */
async function cast(viewer: MountedScreen): Promise<void> {
  await typeQuery(viewer, xZhiX.query)
  viewer.stdin.write(ENTER)
}

/** Casts, then skips the playback at its first Round with `Space`. */
async function castAndSkip(viewer: MountedScreen): Promise<void> {
  await cast(viewer)
  await waitForReady(viewer.onRoundReady)
  viewer.stdin.write(SPACE)
}

/** Waits for a confirmation's wording and for its key handler's witness. */
async function confirmationShown(
  viewer: MountedScreen,
  wording: ConfirmationWording,
): Promise<void> {
  await waitFor(() => {
    expect(viewer.plain()).toContain(wording.title)
    for (const row of wording.body) expect(viewer.plain()).toContain(row)
    expect(viewer.plain()).toContain(wording.prompt)
  })
  await waitForReady(viewer.onConfirmationReady)
}

/** The file the Store keeps X之X in, in this Journal folder. */
const keptFile = (journalFolder: string): string =>
  path.join(journalFolder, consultationFileName(expectedConsultation()))

/** Waits for the footer naming the file the Consultation was kept in. */
async function keptShown(
  viewer: MountedScreen,
  journalFolder: string,
): Promise<void> {
  await waitFor(() =>
    expect(viewer.plain()).toContain(
      consultationKeptLine(keptFile(journalFolder), paletteFor(false)),
    ),
  )
}

/** The kept line on stderr, coloured unless `NO_COLOR` (ADR-0044). */
const keptLine = (journalFolder: string, colour = true): string =>
  line(consultationKeptLine(keptFile(journalFolder), paletteFor(colour)))

const randomFailed = line(
  portFailureLine('hexagram-random', 'the Random Source failed'),
)
const clockFailed = line(
  portFailureLine('hexagram-random', 'the Clock cannot be read'),
)
const catalogueFailed = line(
  portFailureLine('hexagram-random', 'the Scripture Catalogue cannot be read'),
)
const journalFailed = line(journalFailureLine('hexagram-random', 'written'))
const stdinLine = line(stdinUnreadableLine('hexagram-random'))
const stdoutLine = line(stdoutUnwritableLine('hexagram-random'))

/** Each stderr line in `log` comes after the Viewer is taken down. */
function expectWrittenBelowTheScreen(terminal: Terminal): void {
  const unmounted = terminal.log.indexOf('unmounted')
  expect(unmounted).toBeGreaterThanOrEqual(0)
  for (const [at, entry] of terminal.log.entries())
    if (entry.startsWith('stderr: ')) expect(at).toBeGreaterThan(unmounted)
}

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

/** The Standing Hexagram tab's title, from the approved Ink fixture. */
const standingTitle =
  plainFrame(xZhiXSections.standing).split('\n')[0] ?? 'no title'

describe('quitting at the Query box', () => {
  it.each([
    {
      key: 'Escape',
      press: (viewer: MountedScreen) => viewer.stdin.write(ESCAPE),
    },
    {
      key: 'Ctrl+C',
      press: (viewer: MountedScreen) => viewer.stdin.write(CTRL_C),
    },
  ])(
    'empty, on $key: nothing written, exit 0, no port touched',
    async ({ press }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      press(run.viewer)

      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe('')
      expect(run.terminal.stdout()).toBe('')
      expect(touched).toEqual([])
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it('empty, on a SIGINT from outside the terminal: nothing written, exit 0', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    run.terminal.interrupt()

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe('')
    expect(touched).toEqual([])
  })

  it('a typed Query asks first (leaveQuery); Y quits: nothing written, exit 0, nothing cast', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await typeQuery(run.viewer, 'Will the invented ferry at Westmill run?')
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, leaveQuery)
    run.viewer.stdin.write('y')

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe('')
    expect(run.terminal.stdout()).toBe('')
    expect(touched).toEqual([])
    expect(await filesIn(journalFolder)).toEqual([])
  })

  it('a typed Query asks first; N goes back to the Query as typed, and the run goes on', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await typeQuery(run.viewer, 'Will the invented ferry run?')
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, leaveQuery)
    run.viewer.stdin.write('n')
    await waitFor(() =>
      expect(run.viewer.plain()).not.toContain(leaveQuery.title),
    )
    expect(run.viewer.plain()).toContain('Will the invented ferry run?')
    expect(run.viewer.unmounted()).toBe(false)

    await yieldMacrotask()
    run.viewer.stdin.write(ESCAPE)
    await waitFor(() => expect(run.viewer.plain()).toContain(leaveQuery.title))
    await waitFor(() =>
      expect(run.viewer.onConfirmationReady).toHaveBeenCalledTimes(2),
    )
    run.viewer.stdin.write('y')
    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe('')
    expect(touched).toEqual([])
  })

  it('a blank Query is refused with the blank-Query line, touching no port', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    run.viewer.stdin.write(ENTER)
    await waitFor(() => expect(run.viewer.plain()).toContain(blankQueryLine))
    expect(touched).toEqual([])

    run.viewer.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe('')
  })
})

describe('the Casting played back in full, then kept', () => {
  it('with the slider: Round by Round, then the tabs unlock on the Readout, the file named; on quit the kept line below the screen, exit 0', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({
      ports: portsOver({ journalFolder }, touched),
      mode: 'full-screen',
      pace: quickSliderPace,
    })
    await cast(run.viewer)
    await waitFor(() => expect(run.viewer.plain()).toContain(sliderTitle(1, 1)))
    expect(run.viewer.plain()).not.toContain(typedRevealHeading)
    // The slider settles on Line 1's first Pick before the next Round.
    await waitFor(() => expect(run.viewer.plain()).toContain(progressLine(1)), {
      timeoutMs: 15_000,
    })
    await waitFor(() =>
      expect(run.viewer.onRoundReady).toHaveBeenCalledTimes(2),
    )
    // The rest of the eighteen Rounds is skipped, as their pace is the
    // slider's alone.
    run.viewer.stdin.write(SPACE)
    await keptShown(run.viewer, journalFolder)
    expect(run.viewer.plain()).toContain(keyHints.readout)
    await expectKept(journalFolder)

    run.viewer.stdin.write('3')
    await waitFor(() => expect(run.viewer.plain()).toContain(standingTitle))
    run.viewer.stdin.write(ESCAPE)

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
    expect(run.terminal.stdout()).toBe('')
    expectWrittenBelowTheScreen(run.terminal)
    await expectKept(journalFolder)
  })

  it.each([
    { shown: '--numeric-input', env: {}, colour: true },
    { shown: 'NO_COLOR', env: { NO_COLOR: '1' }, colour: false },
    { shown: 'CI', env: { CI: 'true' }, colour: true },
  ])(
    'with typed input ($shown): all eighteen Rounds, then kept; on quit the kept line below the screen, exit 0',
    async ({ env, colour }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({
        ports: portsOver({ journalFolder }, touched),
        env,
        pace: typedPace(1),
      })
      await cast(run.viewer)
      await keptShown(run.viewer, journalFolder)
      expect(run.viewer.onRoundReady).toHaveBeenCalledTimes(18)
      if (colour) expect(colourParameters(run.viewer.frame())).not.toEqual([])
      else expect(colourParameters(run.viewer.frame())).toEqual([])
      run.viewer.stdin.write(ESCAPE)

      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder, colour))
      expect(run.terminal.stdout()).toBe('')
      expectWrittenBelowTheScreen(run.terminal)
      await expectKept(journalFolder)
    },
  )

  it('draws and reads the Clock once, at the Query’s Enter, never before', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await typeQuery(run.viewer, xZhiX.query)
    expect(touched).toEqual([])
    run.viewer.stdin.write(ENTER)
    await waitForReady(run.viewer.onRoundReady)
    expect(touched.filter((port) => port === 'Clock')).toEqual(['Clock'])
    expect(touched.filter((port) => port === 'Random Source')).toHaveLength(
      allDraws.length,
    )

    run.viewer.stdin.write(SPACE)
    await keptShown(run.viewer, journalFolder)
    run.viewer.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
    expect(touched.filter((port) => port === 'Clock')).toEqual(['Clock'])
  })

  it('Space skips the rest of the playback; the same Consultation is kept', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({ ports: portsOver({ journalFolder }, []) })
    await cast(run.viewer)
    await waitFor(() =>
      expect(run.viewer.plain()).toContain(typedRevealHeading),
    )
    await waitForReady(run.viewer.onRoundReady)
    run.viewer.stdin.write(SPACE)
    await keptShown(run.viewer, journalFolder)
    expect(run.viewer.onRoundReady).toHaveBeenCalledTimes(1)
    run.viewer.stdin.write(ESCAPE)

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
    await expectKept(journalFolder)
  })
})

describe('quitting while the Casting plays back', () => {
  it.each([
    { key: 'Escape', bytes: ESCAPE },
    { key: 'Ctrl+C', bytes: CTRL_C },
  ])(
    '$key asks to abandon it; Y quits: nothing kept, nothing written, exit 0',
    async ({ bytes }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await cast(run.viewer)
      await waitForReady(run.viewer.onRoundReady)
      run.viewer.stdin.write(bytes)
      await confirmationShown(run.viewer, abandonCasting)
      run.viewer.stdin.write('y')

      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe('')
      expect(run.terminal.stdout()).toBe('')
      expect(touched).not.toContain('Consultation Store')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it('N goes on with the playback, which is then kept', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({ ports: portsOver({ journalFolder }, []) })
    await cast(run.viewer)
    await waitForReady(run.viewer.onRoundReady)
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, abandonCasting)
    run.viewer.stdin.write('n')
    await waitFor(() =>
      expect(run.viewer.plain()).not.toContain(abandonCasting.title),
    )
    await yieldMacrotask()
    run.viewer.stdin.write(SPACE)
    await keptShown(run.viewer, journalFolder)
    run.viewer.stdin.write(ESCAPE)

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
    await expectKept(journalFolder)
  })
})

describe('a port that fails', () => {
  it.each([
    {
      shown: 'the Random Source fails in a Division',
      options: { draws: allDraws.slice(0, 5) },
      expected: randomFailed,
    },
    {
      shown: 'the Random Source fails while the Consultation Id is built',
      options: { draws: allDraws.slice(0, -1) },
      expected: randomFailed,
    },
    {
      shown: 'the Clock fails',
      options: {
        clock: (): never => {
          throw new Error('the invented clock stopped')
        },
      },
      expected: clockFailed,
    },
  ])(
    '$shown at the Query’s Enter: its line below the screen, exit 1, nothing kept',
    async ({ options, expected }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({
        ports: portsOver({ journalFolder, ...options }, touched),
      })
      await cast(run.viewer)

      expect(await run.exitCode()).toBe(1)
      expect(run.terminal.stderr()).toBe(expected)
      expect(run.terminal.stdout()).toBe('')
      expectWrittenBelowTheScreen(run.terminal)
      expect(touched).not.toContain('Consultation Store')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it('the Catalogue fails for the Readout: still kept; the Catalogue line, then the kept line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({
      ports: portsOver(
        {
          journalFolder,
          scriptureCatalogue: {
            ...bundledScriptureCatalogue,
            passageTexts: () =>
              Promise.reject(new Error('the Catalogue failed')),
          },
        },
        [],
      ),
    })
    await castAndSkip(run.viewer)

    expect(await run.exitCode()).toBe(1)
    expect(run.terminal.stderr()).toBe(
      catalogueFailed + keptLine(journalFolder),
    )
    expect(run.terminal.stdout()).toBe('')
    expectWrittenBelowTheScreen(run.terminal)
    await expectKept(journalFolder)
  })

  it('the Catalogue fails, then the keep: the Catalogue line, then the Journal line, exit 1', async () => {
    const journalFolder = await unwritableJournal()
    const run = await start({
      ports: portsOver(
        {
          journalFolder,
          scriptureCatalogue: {
            ...bundledScriptureCatalogue,
            passageTexts: () =>
              Promise.reject(new Error('the Catalogue failed')),
          },
        },
        [],
      ),
    })
    await castAndSkip(run.viewer)

    expect(await run.exitCode()).toBe(1)
    expect(run.terminal.stderr()).toBe(catalogueFailed + journalFailed)
    expectWrittenBelowTheScreen(run.terminal)
  })
})

/**
 * Makes an unwritable Journal writable: the file standing where its parent
 * folder should be becomes that folder.
 */
async function makeWritable(journalFolder: string): Promise<void> {
  const parent = path.dirname(journalFolder)
  await rm(parent)
  await mkdir(parent)
}

describe('a keep that fails', () => {
  it('shows the Readout with the failure; r retries, then kept; on quit the kept line, exit 0', async () => {
    const journalFolder = await unwritableJournal()
    const run = await start({ ports: portsOver({ journalFolder }, []) })
    await castAndSkip(run.viewer)
    await waitFor(() => expect(run.viewer.plain()).toContain(keepFailedLine))
    expect(run.viewer.plain()).toContain(keyHints.keepFailed)
    run.viewer.stdin.write('3')
    await waitFor(() => expect(run.viewer.plain()).toContain(standingTitle))

    await makeWritable(journalFolder)
    run.viewer.stdin.write('r')
    await keptShown(run.viewer, journalFolder)
    run.viewer.stdin.write(ESCAPE)

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
    expectWrittenBelowTheScreen(run.terminal)
    await expectKept(journalFolder)
  })

  it('Escape asks to discard it; Y quits: nothing kept, nothing written, exit 0', async () => {
    const journalFolder = await unwritableJournal()
    const run = await start({ ports: portsOver({ journalFolder }, []) })
    await castAndSkip(run.viewer)
    await waitFor(() => expect(run.viewer.plain()).toContain(keepFailedLine))
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, discardConsultation)
    run.viewer.stdin.write('y')

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe('')
    expect(run.terminal.stdout()).toBe('')
    expect(await filesIn(path.dirname(path.dirname(journalFolder)))).toEqual([
      'a-file',
    ])
  })

  it('Escape asks to discard it; N goes back to the failure, and r still retries', async () => {
    const journalFolder = await unwritableJournal()
    const run = await start({ ports: portsOver({ journalFolder }, []) })
    await castAndSkip(run.viewer)
    await waitFor(() => expect(run.viewer.plain()).toContain(keepFailedLine))
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, discardConsultation)
    run.viewer.stdin.write('n')
    await waitFor(() => {
      expect(run.viewer.plain()).not.toContain(discardConsultation.title)
      expect(run.viewer.plain()).toContain(keepFailedLine)
    })

    await makeWritable(journalFolder)
    await yieldMacrotask()
    run.viewer.stdin.write('r')
    await keptShown(run.viewer, journalFolder)
    run.viewer.stdin.write(ESCAPE)
    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
  })
})

describe('a stream that ends or fails', () => {
  it.each([
    { shown: 'stdin ends', act: (terminal: Terminal) => terminal.endStdin() },
    {
      shown: 'stdin cannot be read',
      act: (terminal: Terminal) =>
        terminal.failStdin(new Error('EIO: i/o error, read')),
    },
  ])(
    '$shown at the Query box: the stdin line below the screen, exit 1, no port touched',
    async ({ act }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      act(run.terminal)

      expect(await run.exitCode()).toBe(1)
      expect(run.terminal.stderr()).toBe(stdinLine)
      expect(run.terminal.stdout()).toBe('')
      expectWrittenBelowTheScreen(run.terminal)
      expect(touched).toEqual([])
    },
  )

  it('stdin ends while the Casting plays back: the stdin line, exit 1, nothing kept', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await cast(run.viewer)
    await waitForReady(run.viewer.onRoundReady)
    run.terminal.endStdin()

    expect(await run.exitCode()).toBe(1)
    expect(run.terminal.stderr()).toBe(stdinLine)
    expectWrittenBelowTheScreen(run.terminal)
    expect(touched).not.toContain('Consultation Store')
    expect(await filesIn(journalFolder)).toEqual([])
  })

  it.each([
    {
      shown: 'stdin ends',
      act: (terminal: Terminal) => terminal.endStdin(),
      expected: stdinLine,
    },
    {
      shown: 'stdin cannot be read',
      act: (terminal: Terminal) =>
        terminal.failStdin(new Error('EIO: i/o error, read')),
      expected: stdinLine,
    },
    {
      shown: 'stdout cannot be written',
      act: (terminal: Terminal) => terminal.failStdout(brokenPipe()),
      expected: stdoutLine,
    },
  ])(
    '$shown while the keep runs: the keep completes, then the kept line and its line, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const held = withKeepHeld(portsOver({ journalFolder }, []))
      const run = await start({ ports: held.ports })
      await castAndSkip(run.viewer)
      await held.started
      act(run.terminal)
      await yieldMacrotask()
      expect(run.terminal.stderr()).toBe('')
      held.release()

      expect(await run.exitCode()).toBe(1)
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder) + expected)
      expectWrittenBelowTheScreen(run.terminal)
      await expectKept(journalFolder)
    },
  )

  it('stdout cannot be written while the Casting plays back: the stdout line, exit 1, nothing kept', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await cast(run.viewer)
    await waitForReady(run.viewer.onRoundReady)
    run.terminal.failStdout(brokenPipe())

    expect(await run.exitCode()).toBe(1)
    expect(run.terminal.stderr()).toBe(stdoutLine)
    expectWrittenBelowTheScreen(run.terminal)
    expect(touched).not.toContain('Consultation Store')
    expect(await filesIn(journalFolder)).toEqual([])
  })

  it('stderr cannot be written: heard and ignored; kept, and the kept line still written, exit 0', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({ ports: portsOver({ journalFolder }, []) })
    await cast(run.viewer)
    await waitForReady(run.viewer.onRoundReady)
    run.terminal.failStderr(brokenPipe())
    await yieldMacrotask()
    expect(run.viewer.unmounted()).toBe(false)
    run.viewer.stdin.write(SPACE)
    await keptShown(run.viewer, journalFolder)
    run.viewer.stdin.write(ESCAPE)

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
    await expectKept(journalFolder)
  })
})

describe('an error that is no port’s failure', () => {
  it('while the Readout is built: thrown once the Viewer is taken down, no line written', async () => {
    const bug = new Error('an invented bug in building the Readout')
    const journalFolder = await temporaryJournal()
    const run = await start({
      ports: portsOver(
        {
          journalFolder,
          scriptureCatalogue: {
            ...bundledScriptureCatalogue,
            trigramNames: () => Promise.resolve(throwingList(bug)),
          },
        },
        [],
      ),
    })
    await castAndSkip(run.viewer)

    const outcome = await run.ended()
    expect(outcome.status === 'rejected' && outcome.reason).toBe(bug)
    expect(run.terminal.log).toContain('unmounted')
    expect(run.terminal.stderr()).toBe('')
    expect(run.terminal.stdout()).toBe('')
  })
})

describe('a resize while the Casting plays back', () => {
  it('redraws within the new size and ends nothing: the playback goes on and is kept, exit 0', async () => {
    const journalFolder = await temporaryJournal()
    const run = await start({
      ports: portsOver({ journalFolder }, []),
      pace: typedPace(40),
    })
    await cast(run.viewer)
    await waitForReady(run.viewer.onRoundReady)
    run.viewer.resizeTo(100, 30)
    await waitFor(() => {
      expect(fitsTerminal(run.viewer.frame(), 100, 30)).toBe(true)
      expect(run.viewer.plain()).toContain(typedRevealHeading)
    })
    expect(run.viewer.unmounted()).toBe(false)
    run.viewer.resizeTo(220, 40)
    await keptShown(run.viewer, journalFolder)
    expect(run.viewer.onRoundReady).toHaveBeenCalledTimes(18)
    run.viewer.stdin.write(ESCAPE)

    expect(await run.exitCode()).toBe(0)
    expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
    await expectKept(journalFolder)
  })
})
