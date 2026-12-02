import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { consultationFileName } from '@hexagram/store-markdown/markdown-consultation-store'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import * as interactiveCommand from '#src/commands/hexagram-interactive.js'
import {
  interactiveFullScreenRun,
  type InteractiveFullScreenOptions,
} from '#src/commands/interactive-full-screen.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  consultationKeptLine,
  portFailureLine,
  stdinUnreadableLine,
  stdoutUnwritableLine,
  welcomeText,
} from '#src/commands/plain-casting-wording.js'
import { paletteFor } from '#src/readout/palette.js'
import {
  abandonCasting,
  discardConsultation,
  keepFailedLine,
  keepingLine,
  keyHints,
  leaveQuery,
  progressLine,
  sweepingSliderTitle,
  typedPickHeading,
  virtualKeyHints,
  virtualViewerTitle,
} from '#src/viewer/viewer-wording.js'

import {
  allMoving,
  allMovingPicks,
  expectedConsultation,
} from '../support/all-moving-cast.js'
import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
  type WitnessOverrides,
} from '../support/full-screen-mount.js'
import {
  confirmationShown,
  crashViewer,
  deferred,
  expectWrittenBelowTheScreen,
  fullScreenTerminal,
  withKeepHeld,
  type Terminal,
} from '../support/full-screen-terminal.js'
import { colourParameters, plainFrame } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_C, ENTER, ESCAPE, SPACE } from '../support/keystrokes.js'
import {
  brokenPipe,
  filesIn,
  idDraws,
  keptIn,
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
  throwingList,
  unwritableJournal as unwritableJournalIn,
  type PortOptions,
} from '../support/plain-casting-ports.js'
import { inkSectionsFixture } from '../support/readout-cases.js'

// `hexagram-interactive` full-screen (CLI manual, sections 6.1, 6.3 and
// 6.4): `interactiveFullScreenRun` driven in process, its Viewer mounted
// on a recording terminal drawn by ink-testing-library, never the
// process's own. The ports are the real Markdown Store over a Journal in a
// fresh folder under the system's temporary directory, never the
// repository's own Journal; the bundled Catalogue; and a Clock and a
// Random Source scripted to give the Readout fixtures' all-moving case,
// which is Virtual. The run is given typed input, as `--numeric-input`
// gives it, and the user types that case's eighteen Picks, so the same
// Consultation is built and kept as plain mode keeps. Every key waits for
// a witness (ADR-0012); every Query is invented. Each row checks how the
// run ends: what it writes to stderr once the Viewer is taken down, its
// exit code, what the Journal holds, and that every listener it added is
// gone.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const line = (text: string): string => `${text}\n`

const allMovingSections = inkSectionsFixture('ink-cast-all-moving.json')

/** The Standing Hexagram tab's title, from the approved Ink fixture. */
const standingTitle =
  plainFrame(allMovingSections.standing).split('\n')[0] ?? 'no title'

afterEach(removeTemporaryJournals)

const temporaryJournal = () => temporaryJournalIn('interactive-full-screen-')
const unwritableJournal = () => unwritableJournalIn('interactive-full-screen-')

/**
 * The run's ports over the real Markdown Store: a Clock that reads the
 * all-moving case's Divined At and a Random Source that gives the
 * Consultation Id's draws, unless the options name others. Every use is
 * recorded in `touched`.
 */
function portsOver(options: PortOptions, touched: string[]): CommandPorts {
  return recordingPorts(
    options,
    { moment: allMoving.divinedAt, draws: idDraws },
    touched,
  )
}

const typedPace: InteractiveFullScreenOptions['pace'] = { sliderSweepMs: 1800 }

const mounts: RecordingMount[] = []

afterEach(() => {
  for (const each of mounts.splice(0)) each.cleanUp()
})

interface Started {
  readonly terminal: Terminal
  readonly viewer: MountedScreen
  /**
   * Waits for the run to settle, then checks it let go of the terminal:
   * every listener it added removed, no stream error left unheard, the
   * Viewer taken down, and every stderr line written after that.
   */
  readonly ended: () => Promise<
    PromiseSettledResult<FullScreenOutcome | ExitCode>
  >
  /**
   * As `ended`, for a run that must resolve: how the full-screen run
   * ended, or the entry point's exit code.
   */
  readonly exitCode: () => Promise<FullScreenOutcome | ExitCode>
}

/**
 * Starts `interactiveFullScreenRun` over the ports, with typed input
 * unless the mode is `full-screen`, and waits for its Viewer's key
 * handler.
 */
async function start(options: {
  readonly ports: CommandPorts
  readonly mode?: InteractiveFullScreenOptions['mode']
  readonly env?: CommandIo['env']
  /** `hexagram-interactive`'s own entry point with these arguments, instead. */
  readonly argv?: readonly string[]
  readonly witnesses?: WitnessOverrides
}): Promise<Started> {
  const log: string[] = []
  const screen = recordingMount(
    { columns: 220, rows: 40 },
    log,
    options.witnesses,
  )
  const terminal = fullScreenTerminal(options.env ?? {}, screen, log)
  mounts.push(screen)
  const settled = Promise.allSettled([
    // Called on a later microtask, so a run that throws as it is called
    // settles as a rejection too.
    Promise.resolve().then(
      (): Promise<FullScreenOutcome | ExitCode> =>
        options.argv === undefined
          ? interactiveFullScreenRun(
              terminal.io,
              options.ports,
              defaultReadingPreference,
              {
                mode: options.mode ?? 'full-screen, typed input',
                wrapWidth: 120,
                pace: typedPace,
              },
            )
          : interactiveCommand.run(options.argv, terminal.io, options.ports),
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
    expectWrittenBelowTheScreen(terminal)
    return outcome
  }
  return {
    terminal,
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

/** Types the all-moving case's Query, enters it, and waits for Round 1. */
async function begin(viewer: MountedScreen): Promise<void> {
  await typeQuery(viewer, allMoving.query)
  viewer.stdin.write(ENTER)
  await roundsReady(viewer, 1)
}

/** Waits until `count` Round boxes have had their key handler bound. */
async function roundsReady(
  viewer: MountedScreen,
  count: number,
): Promise<void> {
  await waitFor(() =>
    expect(viewer.onRoundReady.mock.calls.length).toBeGreaterThanOrEqual(count),
  )
}

/**
 * Types the all-moving case's Picks from the Round at `from` (0 to 17) up
 * to, not including, the Round at `to`, each as one chunk of digits, then
 * Enter, waiting for each Round's box first.
 */
async function typePicks(
  viewer: MountedScreen,
  from: number,
  to: number,
): Promise<void> {
  for (let index = from; index < to; index += 1) {
    await roundsReady(viewer, index + 1)
    viewer.stdin.write(String(allMovingPicks[index]))
    await yieldMacrotask()
    viewer.stdin.write(ENTER)
  }
}

/** The Query, then all eighteen Picks typed. */
async function divideAll(viewer: MountedScreen): Promise<void> {
  await begin(viewer)
  await typePicks(viewer, 0, 18)
}

/** The file the Store keeps the all-moving case in, in this Journal folder. */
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

/** The kept line on stderr, coloured unless `NO_COLOR` (ADR-0010). */
const keptLine = (journalFolder: string, colour = true): string =>
  line(consultationKeptLine(keptFile(journalFolder), paletteFor(colour)))

const command = 'hexagram-interactive'
const randomFailed = line(portFailureLine(command, 'the Random Source failed'))
const clockFailed = line(portFailureLine(command, 'the Clock cannot be read'))
const catalogueFailed = line(
  portFailureLine(command, 'the Scripture Catalogue cannot be read'),
)
const journalFailed = line(journalFailureLine(command, 'written'))
const stdinLine = line(stdinUnreadableLine(command))
const stdoutLine = line(stdoutUnwritableLine(command))
const screenFailed = line(`${command}: the screen failed`)

/**
 * What a fresh Store reads back: the all-moving case alone, Division
 * Method Virtual, under `consultationFileName`'s name.
 */
async function expectKept(journalFolder: string): Promise<void> {
  expect(await filesIn(journalFolder)).toEqual([
    consultationFileName(expectedConsultation()),
  ])
  const kept = await keptIn(journalFolder)
  expect(kept).toStrictEqual({
    consultations: [expectedConsultation()],
    unreadable: [],
  })
  const [first] = kept.consultations
  expect(first?.origin === 'cast' && first.divisionMethod).toBe('virtual')
}

/** The unwritable Journal's grandparent holds only the file in its way. */
async function expectNothingKeptIn(journalFolder: string): Promise<void> {
  expect(await filesIn(path.dirname(path.dirname(journalFolder)))).toEqual([
    'a-file',
  ])
}

/**
 * Makes an unwritable Journal writable: the file standing where its parent
 * folder should be becomes that folder.
 */
async function makeWritable(journalFolder: string): Promise<void> {
  const parent = path.dirname(journalFolder)
  await rm(parent)
  await mkdir(parent)
}

/** A Catalogue whose Passage texts cannot be read. */
const failingCatalogue = {
  ...bundledScriptureCatalogue,
  passageTexts: () => Promise.reject(new Error('the Catalogue failed')),
}

/**
 * The bundled Catalogue with its Passage texts held until `release` is
 * called, so the Readout stays being built while a row acts.
 */
function passagesHeld() {
  const held = deferred()
  return {
    scriptureCatalogue: {
      ...bundledScriptureCatalogue,
      passageTexts: async (
        ...args: Parameters<typeof bundledScriptureCatalogue.passageTexts>
      ) => {
        await held.promise
        return bundledScriptureCatalogue.passageTexts(...args)
      },
    },
    release: held.settle,
  }
}

/** Each stream's ending a row can choose, with the line it ends with. */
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

const slow = { timeout: 30_000 }

/** A whole number of 309 digits, past the largest a double can hold. */
const beyondAnyDouble = '9'.repeat(309)

describe('the Viewer as it opens', () => {
  it('titled for Virtual Division, with no welcome text; nothing written and no port touched while it waits', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    const plain = run.viewer.plain()
    expect(plain).toContain(virtualViewerTitle)
    for (const welcomeLine of welcomeText(paletteFor(false)).split('\n'))
      if (welcomeLine.trim() !== '') expect(plain).not.toContain(welcomeLine)
    await yieldMacrotask()
    expect(run.terminal.stderr()).toBe('')
    expect(run.terminal.stdout()).toBe('')
    expect(touched).toEqual([])

    run.viewer.stdin.write(ESCAPE)
    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    expect(run.terminal.stderr()).toBe('')
  })
})

describe('quitting at the Query box', () => {
  it.each([
    { key: 'Escape', bytes: ESCAPE, interrupted: false },
    { key: 'Ctrl+C', bytes: CTRL_C, interrupted: true },
  ])(
    'empty, on $key: nothing written, exit 0, no port touched',
    async ({ bytes, interrupted }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      run.viewer.stdin.write(bytes)

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted })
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

    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: true })
    expect(run.terminal.stderr()).toBe('')
    expect(touched).toEqual([])
  })

  it('a typed Query asks first (leaveQuery); Y quits: nothing written, exit 0, nothing begun', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await typeQuery(
      run.viewer,
      'Will the invented lighthouse at Brackwater be relit?',
    )
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, leaveQuery)
    run.viewer.stdin.write('y')

    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    expect(run.terminal.stderr()).toBe('')
    expect(run.terminal.stdout()).toBe('')
    expect(run.viewer.onRoundReady).not.toHaveBeenCalled()
    expect(touched).toEqual([])
    expect(await filesIn(journalFolder)).toEqual([])
  })

  it('a typed Query asks first; N goes back to the Query as typed, and the run goes on', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await typeQuery(run.viewer, 'Will the invented lighthouse be relit?')
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, leaveQuery)
    run.viewer.stdin.write('n')
    await waitFor(() =>
      expect(run.viewer.plain()).not.toContain(leaveQuery.title),
    )
    expect(run.viewer.plain()).toContain(
      'Will the invented lighthouse be relit?',
    )
    expect(run.viewer.unmounted()).toBe(false)

    await yieldMacrotask()
    run.viewer.stdin.write(ESCAPE)
    await waitFor(() => expect(run.viewer.plain()).toContain(leaveQuery.title))
    await waitFor(() =>
      expect(run.viewer.onConfirmationReady).toHaveBeenCalledTimes(2),
    )
    run.viewer.stdin.write('y')
    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    expect(run.terminal.stderr()).toBe('')
    expect(touched).toEqual([])
  })
})

describe('a whole Casting divided with typed Picks, then kept', () => {
  it.each([
    {
      shown: 'the typed-input mode, no NO_COLOR or CI',
      env: {},
      colour: true,
    },
    { shown: 'NO_COLOR', env: { NO_COLOR: '1' }, colour: false },
    { shown: 'CI', env: { CI: 'true' }, colour: true },
  ])(
    '$shown: eighteen Picks, the Readout with the tabs unlocked, kept as Virtual; on quit the kept line below the screen, exit 0',
    slow,
    async ({ env, colour }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver({ journalFolder }, []),
        env,
      })
      await begin(run.viewer)
      expect(run.viewer.plain()).toContain(typedPickHeading(1, 1))
      expect(run.viewer.plain()).toContain(virtualKeyHints.typed)
      expect(run.viewer.plain()).toContain(progressLine(0))
      await typePicks(run.viewer, 0, 18)
      await keptShown(run.viewer, journalFolder)
      expect(run.viewer.plain()).toContain(keyHints.readout)
      expect(run.viewer.plain()).toContain('Division Method: Virtual')
      if (colour) expect(colourParameters(run.viewer.frame())).not.toEqual([])
      else expect(colourParameters(run.viewer.frame())).toEqual([])
      await expectKept(journalFolder)

      // Ink binds the newly drawn stage's keys in a passive effect.
      await yieldMacrotask()
      run.viewer.stdin.write('3')
      await waitFor(() => expect(run.viewer.plain()).toContain(standingTitle))
      run.viewer.stdin.write(ESCAPE)

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder, colour))
      expect(run.terminal.stdout()).toBe('')
      await expectKept(journalFolder)
    },
  )

  it(
    'touches no port while the user divides; the Clock once and the Id’s draws at the eighteenth Pick',
    slow,
    async () => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await begin(run.viewer)
      await typePicks(run.viewer, 0, 17)
      await roundsReady(run.viewer, 18)
      await waitFor(() =>
        expect(run.viewer.plain()).toContain(progressLine(17)),
      )
      expect(touched).toEqual([])

      await typePicks(run.viewer, 17, 18)
      await keptShown(run.viewer, journalFolder)
      expect(touched.filter((port) => port === 'Clock')).toEqual(['Clock'])
      expect(touched.filter((port) => port === 'Random Source')).toHaveLength(
        idDraws.length,
      )
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)
      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(touched.filter((port) => port === 'Clock')).toEqual(['Clock'])
    },
  )

  it.each([
    { shown: '--numeric-input', argv: ['--numeric-input'], env: {} },
    {
      shown: '--numeric-input --wrap-width 100',
      argv: ['--numeric-input', '--wrap-width', '100'],
      env: {},
    },
    { shown: 'NO_COLOR, no option', argv: [], env: { NO_COLOR: '1' } },
  ])(
    'through the entry point with $shown: typed input, the whole Casting kept, exit 0',
    slow,
    async ({ argv, env }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver({ journalFolder }, []),
        argv,
        env,
      })
      await divideAll(run.viewer)
      await keptShown(run.viewer, journalFolder)
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)

      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe(
        keptLine(journalFolder, env.NO_COLOR === undefined),
      )
      await expectKept(journalFolder)
    },
  )
})

describe('the slider, when the mode is full-screen', () => {
  it('sweeps the first Round with its key hints, no typed Pick box; Escape asks to abandon, Y quits keeping nothing, exit 0', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({
      ports: portsOver({ journalFolder }, touched),
      mode: 'full-screen',
    })
    await begin(run.viewer)
    await waitFor(() =>
      expect(run.viewer.plain()).toContain(sweepingSliderTitle(1, 1)),
    )
    expect(run.viewer.plain()).toContain(virtualKeyHints.slider)
    expect(run.viewer.plain()).not.toContain(virtualKeyHints.typed)
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, abandonCasting)
    run.viewer.stdin.write('y')

    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    expect(run.terminal.stderr()).toBe('')
    expect(touched).toEqual([])
    expect(await filesIn(journalFolder)).toEqual([])
  })

  it(
    'through the entry point with --slider-sweep-ms of 309 digits: the slider drawn, nothing on stderr; Escape then Y exits 0',
    { timeout: 15_000 },
    async () => {
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver({ journalFolder }, []),
        argv: ['--slider-sweep-ms', beyondAnyDouble],
      })
      await begin(run.viewer)
      await waitFor(() =>
        expect(run.viewer.plain()).toContain(sweepingSliderTitle(1, 1)),
      )
      expect(run.terminal.stderr()).toBe('')
      run.viewer.stdin.write(ESCAPE)
      await confirmationShown(run.viewer, abandonCasting)
      run.viewer.stdin.write('y')

      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe('')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )
})

describe('abandoning the Casting while the user divides', () => {
  it.each([
    {
      key: 'Escape',
      act: (run: Started) => run.viewer.stdin.write(ESCAPE),
      interrupted: false,
    },
    {
      key: 'Ctrl+C',
      act: (run: Started) => run.viewer.stdin.write(CTRL_C),
      interrupted: true,
    },
    {
      key: 'a SIGINT',
      act: (run: Started) => run.terminal.interrupt(),
      interrupted: true,
    },
  ])(
    '$key after five Picks asks to abandon; Y quits: nothing kept, nothing written, no port touched, exit 0',
    slow,
    async ({ act, interrupted }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await begin(run.viewer)
      await typePicks(run.viewer, 0, 5)
      await roundsReady(run.viewer, 6)
      act(run)
      await confirmationShown(run.viewer, abandonCasting)
      run.viewer.stdin.write('y')

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted })
      expect(run.terminal.stderr()).toBe('')
      expect(run.terminal.stdout()).toBe('')
      expect(touched).toEqual([])
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it(
    'N goes on dividing from the same Round, and the Casting is then kept',
    slow,
    async () => {
      const journalFolder = await temporaryJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []) })
      await begin(run.viewer)
      await typePicks(run.viewer, 0, 5)
      await roundsReady(run.viewer, 6)
      run.viewer.stdin.write(ESCAPE)
      await confirmationShown(run.viewer, abandonCasting)
      run.viewer.stdin.write('n')
      await waitFor(() =>
        expect(run.viewer.plain()).not.toContain(abandonCasting.title),
      )
      expect(run.viewer.plain()).toContain(progressLine(5))
      await yieldMacrotask()
      // The sixth Round's box may be bound again once the confirmation
      // closes, so each Round is awaited by the progress line instead of
      // by counting its witness.
      for (let index = 5; index < 18; index += 1) {
        run.viewer.stdin.write(String(allMovingPicks[index]))
        await yieldMacrotask()
        run.viewer.stdin.write(ENTER)
        if (index < 17)
          await waitFor(() =>
            expect(run.viewer.plain()).toContain(progressLine(index + 1)),
          )
        await yieldMacrotask()
      }
      await keptShown(run.viewer, journalFolder)
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
      await expectKept(journalFolder)
    },
  )
})

describe('the Cast Consultation cannot be built at the eighteenth Pick', () => {
  it.each([
    {
      shown: 'the Random Source fails while the Consultation Id is built',
      options: { draws: idDraws.slice(0, -1) },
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
    {
      shown: 'the Clock reads a Moment a Consultation Id cannot hold',
      options: {
        clock: () => ({
          precision: 'moment' as const,
          epochMilliseconds: 2 ** 48,
          offset: allMoving.divinedAt.offset,
        }),
      },
      expected: clockFailed,
    },
  ])(
    '$shown: its line below the screen, exit 1, nothing kept, no retry',
    slow,
    async ({ options, expected }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({
        ports: portsOver({ journalFolder, ...options }, touched),
      })
      await divideAll(run.viewer)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(run.terminal.stdout()).toBe('')
      // Built once, never retried.
      expect(
        touched.filter((port) => port === 'Clock').length,
      ).toBeLessThanOrEqual(1)
      expect(touched).not.toContain('Consultation Store')
      expect(touched).not.toContain('Scripture Catalogue')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )
})

describe('the Catalogue fails while the Readout is built', () => {
  it(
    'still kept; the Catalogue line, then the kept line, exit 1',
    slow,
    async () => {
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver(
          { journalFolder, scriptureCatalogue: failingCatalogue },
          [],
        ),
      })
      await divideAll(run.viewer)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(
        catalogueFailed + keptLine(journalFolder),
      )
      expect(run.terminal.stdout()).toBe('')
      await expectKept(journalFolder)
    },
  )

  it(
    'and then the keep: the Catalogue line, then the Journal line, exit 1',
    slow,
    async () => {
      const journalFolder = await unwritableJournal()
      const run = await start({
        ports: portsOver(
          { journalFolder, scriptureCatalogue: failingCatalogue },
          [],
        ),
      })
      await divideAll(run.viewer)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(catalogueFailed + journalFailed)
      await expectNothingKeptIn(journalFolder)
    },
  )
})

describe('a keep that fails', () => {
  it(
    'shows the Readout with the failure; r retries, then kept; on quit the kept line, exit 0',
    slow,
    async () => {
      const journalFolder = await unwritableJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []) })
      await divideAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepFailedLine))
      expect(run.viewer.plain()).toContain(keyHints.keepFailed)

      await makeWritable(journalFolder)
      await yieldMacrotask()
      run.viewer.stdin.write('r')
      await keptShown(run.viewer, journalFolder)
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
      await expectKept(journalFolder)
    },
  )

  it(
    'Escape asks to discard it; Y quits: nothing kept, nothing written, exit 0',
    slow,
    async () => {
      const journalFolder = await unwritableJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []) })
      await divideAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepFailedLine))
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)
      await confirmationShown(run.viewer, discardConsultation)
      run.viewer.stdin.write('y')

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(run.terminal.stderr()).toBe('')
      expect(run.terminal.stdout()).toBe('')
      await expectNothingKeptIn(journalFolder)
    },
  )
})

describe('a stream that ends or fails', () => {
  it.each(streamEndings)(
    '$stream at the Query box: its line below the screen, exit 1, no port touched',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(run.terminal.stdout()).toBe('')
      expect(touched).toEqual([])
    },
  )

  it.each(streamEndings)(
    '$stream while the user divides: its line alone, exit 1, nothing kept, no port touched',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await begin(run.viewer)
      await typePicks(run.viewer, 0, 7)
      await roundsReady(run.viewer, 8)
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(run.terminal.stdout()).toBe('')
      expect(touched).toEqual([])
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it.each(streamEndings)(
    '$stream while the abandon confirmation is open: its line alone, exit 1, nothing kept',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await begin(run.viewer)
      await typePicks(run.viewer, 0, 3)
      await roundsReady(run.viewer, 4)
      run.viewer.stdin.write(ESCAPE)
      await confirmationShown(run.viewer, abandonCasting)
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(touched).toEqual([])
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it.each(streamEndings)(
    '$stream while the keep runs: the keep completes, then the kept line and its line, exit 1',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const held = withKeepHeld(portsOver({ journalFolder }, []))
      const run = await start({ ports: held.ports })
      await divideAll(run.viewer)
      await held.started
      act(run.terminal)
      await yieldMacrotask()
      expect(run.terminal.stderr()).toBe('')
      held.release()

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder) + expected)
      await expectKept(journalFolder)
    },
  )

  it.each(
    streamEndings.filter((each) => each.stream !== 'stdin cannot be read'),
  )(
    '$stream while the Readout is built: the keep it owes completes; the kept line, then its line, exit 1',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const catalogue = passagesHeld()
      const run = await start({
        ports: portsOver(
          { journalFolder, scriptureCatalogue: catalogue.scriptureCatalogue },
          [],
        ),
      })
      await divideAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepingLine))
      act(run.terminal)
      await yieldMacrotask()
      expect(run.terminal.stderr()).toBe('')
      catalogue.release()

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder) + expected)
      await expectKept(journalFolder)
    },
  )

  it.each(
    streamEndings.filter((each) => each.stream !== 'stdin cannot be read'),
  )(
    '$stream once kept and the tabs unlocked: the kept line, then its line, exit 1',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []) })
      await divideAll(run.viewer)
      await keptShown(run.viewer, journalFolder)
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder) + expected)
      expect(run.terminal.stdout()).toBe('')
      await expectKept(journalFolder)
    },
  )

  it.each(streamEndings)(
    '$stream at the failed keep: the Journal line, then its line, exit 1, nothing kept',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await unwritableJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []) })
      await divideAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepFailedLine))
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(journalFailed + expected)
      await expectNothingKeptIn(journalFolder)
    },
  )

  it.each(
    streamEndings.filter((each) => each.stream !== 'stdin cannot be read'),
  )(
    'the Catalogue failed, then $stream during the keep: the Catalogue line, the kept line, then its line, exit 1',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const held = withKeepHeld(
        portsOver({ journalFolder, scriptureCatalogue: failingCatalogue }, []),
      )
      const run = await start({ ports: held.ports })
      await divideAll(run.viewer)
      await held.started
      act(run.terminal)
      await yieldMacrotask()
      held.release()

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(
        catalogueFailed + keptLine(journalFolder) + expected,
      )
      await expectKept(journalFolder)
    },
  )

  // Pinned as built while the owner rules whether the Consultation built
  // at the eighteenth Pick should be kept. Only the slider shows a Pick;
  // with typed input the Readout follows the build at once.
  it(
    'stdin ends while the eighteenth Pick is shown, after the build: the stdin line alone, exit 1, nothing kept',
    { timeout: 60_000 },
    async () => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({
        ports: portsOver({ journalFolder }, touched),
        mode: 'full-screen',
      })
      await begin(run.viewer)
      for (let round = 1; round <= 18; round += 1) {
        await roundsReady(run.viewer, round)
        run.viewer.stdin.write(SPACE)
      }
      await waitFor(() => expect(touched).toContain('Clock'))
      expect(touched).not.toContain('Scripture Catalogue')
      run.terminal.endStdin()

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(stdinLine)
      expect(run.terminal.stdout()).toBe('')
      expect(touched).not.toContain('Consultation Store')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it(
    'stderr cannot be written: heard and ignored; kept, and the kept line still written, exit 0',
    slow,
    async () => {
      const journalFolder = await temporaryJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []) })
      await begin(run.viewer)
      run.terminal.failStderr(brokenPipe())
      await yieldMacrotask()
      expect(run.viewer.unmounted()).toBe(false)
      await typePicks(run.viewer, 0, 18)
      await keptShown(run.viewer, journalFolder)
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
      await expectKept(journalFolder)
    },
  )
})

describe('an error that is no port’s failure', () => {
  it(
    'while the Readout is built: still kept; the kept line below the screen, then the error thrown',
    slow,
    async () => {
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
      await divideAll(run.viewer)

      const outcome = await run.ended()
      expect(outcome.status === 'rejected' && outcome.reason).toBe(bug)
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
      expect(run.terminal.stdout()).toBe('')
      await expectKept(journalFolder)
    },
  )

  it(
    'stdin ends while the Readout is built, then the error: kept, the kept line and the stdin line, then the error thrown',
    slow,
    async () => {
      const bug = new Error('an invented bug in building the Readout')
      const held = deferred()
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver(
          {
            journalFolder,
            scriptureCatalogue: {
              ...bundledScriptureCatalogue,
              trigramNames: async () => {
                await held.promise
                return throwingList(bug)
              },
            },
          },
          [],
        ),
      })
      await divideAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepingLine))
      run.terminal.endStdin()
      await yieldMacrotask()
      held.settle()

      const outcome = await run.ended()
      expect(outcome.status === 'rejected' && outcome.reason).toBe(bug)
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder) + stdinLine)
      await expectKept(journalFolder)
    },
  )
})

describe('a Viewer that fails as it is drawn', () => {
  it(
    'while the user divides: taken down, every listener released, the screen line alone, exit 1, nothing kept',
    slow,
    async () => {
      const crash = new Error('an invented failure drawing a Round')
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      let rounds = 0
      const run = await start({
        ports: portsOver({ journalFolder }, touched),
        witnesses: {
          onRoundReady: () => {
            rounds += 1
            if (rounds === 3) throw crash
          },
        },
      })
      await begin(run.viewer)
      await typePicks(run.viewer, 0, 2)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(screenFailed)
      expect(run.terminal.stdout()).toBe('')
      expect(touched).toEqual([])
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it(
    'stdin ends while the keep runs, then the Viewer fails: the keep completes, the kept line and the stdin line, then the screen line, exit 1',
    slow,
    async () => {
      const crash = new Error('an invented failure drawing the Viewer')
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const journalFolder = await temporaryJournal()
        const held = withKeepHeld(portsOver({ journalFolder }, []))
        const run = await start({ ports: held.ports })
        await divideAll(run.viewer)
        await held.started
        run.terminal.endStdin()
        await yieldMacrotask()
        crashViewer(run.viewer, crash)
        await yieldMacrotask()
        expect(run.terminal.stderr()).toBe('')
        held.release()

        expect(await run.exitCode()).toEqual({
          exitCode: 1,
          interrupted: false,
        })
        expect(run.terminal.stderr()).toBe(
          keptLine(journalFolder) + stdinLine + screenFailed,
        )
        await expectKept(journalFolder)
      } finally {
        quiet.mockRestore()
      }
    },
  )

  it(
    'with no stream ending, a step’s error and then the Viewer’s failure: kept, the kept line, then the step’s error, met first, thrown',
    slow,
    async () => {
      const bug = new Error('an invented bug in building the Readout')
      const crash = new Error('an invented failure drawing the Viewer')
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const journalFolder = await temporaryJournal()
        const held = withKeepHeld(
          portsOver(
            {
              journalFolder,
              scriptureCatalogue: {
                ...bundledScriptureCatalogue,
                trigramNames: () => Promise.resolve(throwingList(bug)),
              },
            },
            [],
          ),
        )
        const run = await start({ ports: held.ports })
        await divideAll(run.viewer)
        // The step's error is met; the keep it owes begins, held.
        await held.started
        crashViewer(run.viewer, crash)
        await yieldMacrotask()
        expect(run.terminal.stderr()).toBe('')
        held.release()

        const outcome = await run.ended()
        expect(outcome.status === 'rejected' && outcome.reason).toBe(bug)
        expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
        await expectKept(journalFolder)
      } finally {
        quiet.mockRestore()
      }
    },
  )
})
