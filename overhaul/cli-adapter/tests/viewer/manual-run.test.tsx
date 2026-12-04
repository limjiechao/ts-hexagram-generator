import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { consultationFileName } from '@hexagram/store-markdown/markdown-consultation-store'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import * as manualCommand from '#src/commands/hexagram-manual.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  manualFullScreenRun,
  type ManualFullScreenOptions,
} from '#src/commands/manual-full-screen.js'
import {
  consultationKeptLine,
  portFailureLine,
  stdinUnreadableLine,
  stdoutUnwritableLine,
} from '#src/commands/plain-casting-wording.js'
import { paletteFor } from '#src/readout/palette.js'
import {
  abandonCasting,
  discardConsultation,
  keepFailedLine,
  keepingLine,
  keyHints,
  leaveQuery,
  physicalKeyHints,
  physicalViewerTitle,
  progressLine,
  roundResolvedLines,
  stripText,
  transcriptionTitle,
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
import { CTRL_C, ENTER, ESCAPE, TAB } from '../support/keystrokes.js'
import { countsFor, type TypedCounts } from '../support/physical-casting.js'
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
import { awaitingAfter } from '../support/virtual-casting.js'

// `hexagram-manual` (CLI manual, sections 6.1 and 6.5):
// `manualFullScreenRun`, and the command's own entry point, driven in
// process, the Viewer mounted on a recording terminal drawn by
// ink-testing-library, never the process's own. The ports are the real
// Markdown Store over a Journal in a fresh folder under the system's
// temporary directory, never the repository's own Journal; the bundled
// Catalogue; and a Clock and a Random Source scripted to give the Readout
// fixtures' all-moving case. The user transcribes the counts that case's
// eighteen Picks leave on the heaps, so the same Casting is built, kept
// with Division Method Physical. Every key waits for a witness (ADR-0012);
// every Query is invented; no bin is run. Each row checks how the run
// ends: what it writes to stderr once the Viewer is taken down, its exit
// code, what the Journal holds, and that every listener it added is gone.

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

const temporaryJournal = () => temporaryJournalIn('manual-full-screen-')
const unwritableJournal = () => unwritableJournalIn('manual-full-screen-')

function portsOver(options: PortOptions, touched: string[]): CommandPorts {
  return recordingPorts(
    options,
    { moment: allMoving.divinedAt, draws: idDraws },
    touched,
  )
}

/** The all-moving case as this run keeps it: Division Method Physical. */
const expectedPhysical = (): CastConsultation => ({
  ...expectedConsultation(),
  divisionMethod: 'physical',
})

/** The counts the all-moving case's Round at `index` (0 to 17) leaves. */
const countsAt = (index: number): TypedCounts =>
  countsFor(
    awaitingAfter(allMovingPicks.slice(0, index)).round.stalks,
    allMovingPicks[index] ?? 0,
  )

const linePositions = [1, 2, 3, 4, 5, 6] as const
const roundNumbers = [1, 2, 3] as const

const mounts: RecordingMount[] = []

afterEach(() => {
  for (const each of mounts.splice(0)) each.cleanUp()
})

interface Started {
  readonly terminal: Terminal
  readonly viewer: MountedScreen
  readonly ended: () => Promise<
    PromiseSettledResult<FullScreenOutcome | ExitCode>
  >
  /** How the full-screen run ended, or the entry point's exit code. */
  readonly exitCode: () => Promise<FullScreenOutcome | ExitCode>
}

/**
 * Starts `manualFullScreenRun` over the ports, each resolved Round shown
 * for no time unless a row says, or `hexagram-manual`'s entry point with
 * `argv`, and waits for its Viewer's key handler.
 */
async function start(options: {
  readonly ports: CommandPorts
  readonly env?: CommandIo['env']
  readonly revealMs?: number
  readonly argv?: readonly string[]
  readonly witnesses?: WitnessOverrides
}): Promise<Started> {
  const log: string[] = []
  const screen = recordingMount(
    { columns: 220, rows: 40 },
    log,
    options.witnesses,
  )
  const env = options.env ?? {}
  const terminal = fullScreenTerminal(env, screen, log)
  mounts.push(screen)
  const mode: ManualFullScreenOptions['mode'] =
    env.NO_COLOR === undefined
      ? 'full-screen'
      : 'full-screen, no colour, typed input'
  const settled = Promise.allSettled([
    Promise.resolve().then(
      (): Promise<FullScreenOutcome | ExitCode> =>
        options.argv === undefined
          ? manualFullScreenRun(
              terminal.io,
              options.ports,
              defaultReadingPreference,
              {
                mode,
                wrapWidth: 120,
                pace: { revealMs: options.revealMs ?? 0 },
              },
            )
          : manualCommand.run(options.argv, terminal.io, options.ports),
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
          : `the run ended with ${String(outcome.value)} before mounting a Viewer: ${terminal.stderr()}`,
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

async function typeQuery(viewer: MountedScreen, query: string): Promise<void> {
  viewer.stdin.write(query)
  await waitFor(() => expect(viewer.plain()).toContain(query))
}

/** Waits for the form of the Round at `index` (0 to 17), nothing typed. */
async function roundAwaited(
  viewer: MountedScreen,
  index: number,
): Promise<void> {
  const lineAt = linePositions[Math.floor(index / 3)] ?? 6
  const roundAt = roundNumbers[index % 3] ?? 3
  await waitFor(() => {
    expect(viewer.plain()).toContain(transcriptionTitle(lineAt, roundAt))
    expect(viewer.plain()).toContain(stripText({ strip: 'complete' }))
  })
  // Ink binds the newly drawn form's keys in a passive effect.
  await yieldMacrotask()
}

/** Types the all-moving case's Query, enters it, and waits for Round 1. */
async function begin(viewer: MountedScreen): Promise<void> {
  await typeQuery(viewer, allMoving.query)
  viewer.stdin.write(ENTER)
  await roundAwaited(viewer, 0)
}

/** Types a Round's four counts, Tab between them, each as one chunk. */
async function typeCounts(
  viewer: MountedScreen,
  counts: TypedCounts,
): Promise<void> {
  const typed = [
    counts.pilesLeft,
    counts.remainderLeft,
    counts.pilesRight,
    counts.remainderRight,
  ]
  for (const [index, count] of typed.entries()) {
    if (index > 0) {
      viewer.stdin.write(TAB)
      await yieldMacrotask()
    }
    viewer.stdin.write(count)
    await yieldMacrotask()
  }
}

/**
 * Transcribes the all-moving case's Rounds from `from` (0 to 17) up to,
 * not including, `to`, each committed once its strip passes.
 */
async function transcribe(
  viewer: MountedScreen,
  from: number,
  to: number,
): Promise<void> {
  for (let index = from; index < to; index += 1) {
    await roundAwaited(viewer, index)
    await typeCounts(viewer, countsAt(index))
    await waitFor(() =>
      expect(viewer.plain()).toContain(stripText({ strip: 'passes' })),
    )
    viewer.stdin.write(ENTER)
  }
}

async function transcribeAll(viewer: MountedScreen): Promise<void> {
  await begin(viewer)
  await transcribe(viewer, 0, 18)
}

const keptFile = (journalFolder: string): string =>
  path.join(journalFolder, consultationFileName(expectedPhysical()))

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

const keptLine = (journalFolder: string, colour = true): string =>
  line(consultationKeptLine(keptFile(journalFolder), paletteFor(colour)))

const command = 'hexagram-manual'
const randomFailed = line(portFailureLine(command, 'the Random Source failed'))
const clockFailed = line(portFailureLine(command, 'the Clock cannot be read'))
const catalogueFailed = line(
  portFailureLine(command, 'the Scripture Catalogue cannot be read'),
)
const journalFailed = line(journalFailureLine(command, 'written'))
const stdinLine = line(stdinUnreadableLine(command))
const stdoutLine = line(stdoutUnwritableLine(command))
const screenFailed = line(`${command}: the screen failed`)

/** A fresh Store reads back the all-moving case alone, Division Method Physical. */
async function expectKept(journalFolder: string): Promise<void> {
  expect(await filesIn(journalFolder)).toEqual([
    consultationFileName(expectedPhysical()),
  ])
  const kept = await keptIn(journalFolder)
  expect(kept).toStrictEqual({
    consultations: [expectedPhysical()],
    unreadable: [],
  })
  const [first] = kept.consultations
  expect(first?.origin === 'cast' && first.divisionMethod).toBe('physical')
}

async function expectNothingKeptIn(journalFolder: string): Promise<void> {
  expect(await filesIn(path.dirname(path.dirname(journalFolder)))).toEqual([
    'a-file',
  ])
}

async function makeWritable(journalFolder: string): Promise<void> {
  const parent = path.dirname(journalFolder)
  await rm(parent)
  await mkdir(parent)
}

const failingCatalogue = {
  ...bundledScriptureCatalogue,
  passageTexts: () => Promise.reject(new Error('the Catalogue failed')),
}

/**
 * The bundled Catalogue with its Passage texts held until `release` is
 * called. `started` settles at the first call, which proves the Readout
 * is being built: a drawn frame proves only that its stage was entered.
 */
function passagesHeld() {
  const held = deferred()
  const started = deferred()
  return {
    scriptureCatalogue: {
      ...bundledScriptureCatalogue,
      passageTexts: async (
        ...args: Parameters<typeof bundledScriptureCatalogue.passageTexts>
      ) => {
        started.settle()
        await held.promise
        return bundledScriptureCatalogue.passageTexts(...args)
      },
    },
    started: started.promise,
    release: held.settle,
  }
}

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

const slow = { timeout: 60_000 }

/** A whole number of 309 digits, past the largest a double can hold. */
const beyondAnyDouble = '9'.repeat(309)

describe('the Viewer as it opens', () => {
  it('titled for Physical Division; nothing written and no port touched while it waits; Escape exits 0', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    expect(run.viewer.plain()).toContain(physicalViewerTitle)
    expect(run.viewer.mode).toBe('full-screen')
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
    'empty, on $key: nothing written, exit 0, no port touched',
    async ({ act, interrupted }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      act(run)

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted })
      expect(run.terminal.stderr()).toBe('')
      expect(run.terminal.stdout()).toBe('')
      expect(touched).toEqual([])
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it('a typed Query asks first (leaveQuery); Y quits: nothing written, exit 0, nothing begun', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const run = await start({ ports: portsOver({ journalFolder }, touched) })
    await typeQuery(run.viewer, 'Will the invented weir at Fallowmere hold?')
    run.viewer.stdin.write(ESCAPE)
    await confirmationShown(run.viewer, leaveQuery)
    run.viewer.stdin.write('y')

    expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    expect(run.terminal.stderr()).toBe('')
    expect(run.viewer.onRoundReady).not.toHaveBeenCalled()
    expect(touched).toEqual([])
  })
})

describe('a whole Casting transcribed, then kept', () => {
  it.each([
    { shown: 'with colour', env: {}, colour: true },
    { shown: 'NO_COLOR', env: { NO_COLOR: '1' }, colour: false },
  ])(
    '$shown: eighteen Transcriptions, the Readout with the tabs unlocked, kept as Physical; on quit the kept line below the screen, exit 0',
    slow,
    async ({ env, colour }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []), env })
      await begin(run.viewer)
      expect(run.viewer.plain()).toContain(physicalKeyHints.transcribing)
      expect(run.viewer.plain()).toContain(progressLine(0))
      await transcribe(run.viewer, 0, 18)
      await keptShown(run.viewer, journalFolder)
      expect(run.viewer.plain()).toContain(keyHints.readout)
      if (colour) expect(colourParameters(run.viewer.frame())).not.toEqual([])
      else expect(colourParameters(run.viewer.frame())).toEqual([])
      await expectKept(journalFolder)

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
    'touches no port while the user transcribes; the Clock once and the Id’s draws at the eighteenth Round',
    slow,
    async () => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await begin(run.viewer)
      await transcribe(run.viewer, 0, 17)
      await roundAwaited(run.viewer, 17)
      expect(run.viewer.plain()).toContain(progressLine(17))
      expect(touched).toEqual([])

      await transcribe(run.viewer, 17, 18)
      await keptShown(run.viewer, journalFolder)
      expect(touched.filter((port) => port === 'Clock')).toEqual(['Clock'])
      expect(touched.filter((port) => port === 'Random Source')).toHaveLength(
        idDraws.length,
      )
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)
      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
    },
  )

  it.each([
    {
      shown: '--manual-reveal-ms 1',
      argv: ['--manual-reveal-ms', '1'],
      env: {},
    },
    {
      shown: '--wrap-width 100 --manual-reveal-ms 1',
      argv: ['--wrap-width', '100', '--manual-reveal-ms', '1'],
      env: {},
    },
    {
      shown: 'NO_COLOR and --manual-reveal-ms 1',
      argv: ['--manual-reveal-ms', '1'],
      env: { NO_COLOR: '1' },
    },
  ])(
    'through the entry point with $shown: the whole Casting kept, exit 0',
    slow,
    async ({ argv, env }) => {
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver({ journalFolder }, []),
        argv,
        env,
      })
      expect(run.viewer.mode).toBe(
        env.NO_COLOR === undefined
          ? 'full-screen'
          : 'full-screen, no colour, typed input',
      )
      await transcribeAll(run.viewer)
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

describe('abandoning the Casting while the user transcribes', () => {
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
    '$key after five Rounds asks to abandon; Y quits: nothing kept, nothing written, no port touched, exit 0',
    slow,
    async ({ act, interrupted }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await begin(run.viewer)
      await transcribe(run.viewer, 0, 5)
      await roundAwaited(run.viewer, 5)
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
    'while a resolved Round is shown: Escape asks to abandon; Y quits, nothing kept, exit 0',
    slow,
    async () => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({
        ports: portsOver({ journalFolder }, touched),
        revealMs: 60_000,
      })
      await begin(run.viewer)
      await typeCounts(run.viewer, countsAt(0))
      await waitFor(() =>
        expect(run.viewer.plain()).toContain(stripText({ strip: 'passes' })),
      )
      run.viewer.stdin.write(ENTER)
      await waitFor(() =>
        expect(run.viewer.plain()).toContain(roundResolvedLines[0]),
      )
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)
      await confirmationShown(run.viewer, abandonCasting)
      run.viewer.stdin.write('y')

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(run.terminal.stderr()).toBe('')
      expect(touched).toEqual([])
    },
  )
})

describe('the Cast Consultation cannot be built at the eighteenth Round', () => {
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
      await transcribeAll(run.viewer)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(run.terminal.stdout()).toBe('')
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
      await transcribeAll(run.viewer)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(
        catalogueFailed + keptLine(journalFolder),
      )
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
      await transcribeAll(run.viewer)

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
      await transcribeAll(run.viewer)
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
      await transcribeAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepFailedLine))
      await yieldMacrotask()
      run.viewer.stdin.write(ESCAPE)
      await confirmationShown(run.viewer, discardConsultation)
      run.viewer.stdin.write('y')

      expect(await run.exitCode()).toEqual({ exitCode: 0, interrupted: false })
      expect(run.terminal.stderr()).toBe('')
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
      expect(touched).toEqual([])
    },
  )

  it.each(streamEndings)(
    '$stream while the user transcribes: its line alone, exit 1, nothing kept, no port touched',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({ ports: portsOver({ journalFolder }, touched) })
      await begin(run.viewer)
      await transcribe(run.viewer, 0, 7)
      await roundAwaited(run.viewer, 7)
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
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
      await transcribe(run.viewer, 0, 3)
      await roundAwaited(run.viewer, 3)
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
    '$stream while the eighteenth Round is shown resolved, after the build: its line alone, exit 1, nothing kept',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      const run = await start({
        ports: portsOver({ journalFolder }, touched),
        revealMs: 60_000,
      })
      await begin(run.viewer)
      for (let index = 0; index < 18; index += 1) {
        await roundAwaited(run.viewer, index)
        await typeCounts(run.viewer, countsAt(index))
        await waitFor(() =>
          expect(run.viewer.plain()).toContain(stripText({ strip: 'passes' })),
        )
        run.viewer.stdin.write(ENTER)
        await waitFor(() =>
          expect(run.viewer.plain()).toContain(roundResolvedLines[0]),
        )
        await yieldMacrotask()
        // Every resolved Round but the last is cut short by a second Enter.
        if (index < 17) run.viewer.stdin.write(ENTER)
      }
      await waitFor(() => expect(touched).toContain('Clock'))
      expect(run.viewer.plain()).toContain(progressLine(17))
      expect(touched).not.toContain('Scripture Catalogue')
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(expected)
      expect(touched).not.toContain('Consultation Store')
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
      await transcribeAll(run.viewer)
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
      await transcribeAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepingLine))
      // The building stage is entered from the reveal's timer, so the
      // Readout starts in an effect a loop turn after "Keeping…" is drawn.
      await catalogue.started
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
      await transcribeAll(run.viewer)
      await keptShown(run.viewer, journalFolder)
      act(run.terminal)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder) + expected)
      await expectKept(journalFolder)
    },
  )

  it.each(streamEndings)(
    '$stream at the failed keep: the Journal line, then its line, exit 1, nothing kept',
    slow,
    async ({ act, expected }) => {
      const journalFolder = await unwritableJournal()
      const run = await start({ ports: portsOver({ journalFolder }, []) })
      await transcribeAll(run.viewer)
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
      await transcribeAll(run.viewer)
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
      await transcribe(run.viewer, 0, 18)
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
      await transcribeAll(run.viewer)

      const outcome = await run.ended()
      expect(outcome.status === 'rejected' && outcome.reason).toBe(bug)
      expect(run.terminal.stderr()).toBe(keptLine(journalFolder))
      await expectKept(journalFolder)
    },
  )

  it(
    'stdin ends while the Readout is built, then the error: kept, the kept line and the stdin line, then the error thrown',
    slow,
    async () => {
      const bug = new Error('an invented bug in building the Readout')
      const held = deferred()
      const started = deferred()
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver(
          {
            journalFolder,
            scriptureCatalogue: {
              ...bundledScriptureCatalogue,
              trigramNames: async () => {
                started.settle()
                await held.promise
                return throwingList(bug)
              },
            },
          },
          [],
        ),
      })
      await transcribeAll(run.viewer)
      await waitFor(() => expect(run.viewer.plain()).toContain(keepingLine))
      // The Readout has started once the Catalogue is asked, not when its
      // stage is drawn.
      await started.promise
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
    'while the user transcribes: taken down, every listener released, the screen line alone, exit 1, nothing kept',
    slow,
    async () => {
      const crash = new Error('an invented failure drawing a Round')
      const journalFolder = await temporaryJournal()
      const touched: string[] = []
      let forms = 0
      const run = await start({
        ports: portsOver({ journalFolder }, touched),
        witnesses: {
          onRoundReady: () => {
            forms += 1
            if (forms === 3) throw crash
          },
        },
      })
      await begin(run.viewer)
      await transcribe(run.viewer, 0, 2)

      expect(await run.exitCode()).toEqual({ exitCode: 1, interrupted: false })
      expect(run.terminal.stderr()).toBe(screenFailed)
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
        await transcribeAll(run.viewer)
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
        await transcribeAll(run.viewer)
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

describe('through the entry point', () => {
  it(
    'a --manual-reveal-ms of 309 digits waits as long as a timer can: the Round stays resolved, nothing on stderr; Enter goes on; Escape then Y exits 0',
    slow,
    async () => {
      const journalFolder = await temporaryJournal()
      const run = await start({
        ports: portsOver({ journalFolder }, []),
        argv: ['--manual-reveal-ms', beyondAnyDouble],
      })
      await begin(run.viewer)
      await typeCounts(run.viewer, countsAt(0))
      await waitFor(() =>
        expect(run.viewer.plain()).toContain(stripText({ strip: 'passes' })),
      )
      run.viewer.stdin.write(ENTER)
      await waitFor(() =>
        expect(run.viewer.plain()).toContain(roundResolvedLines[0]),
      )
      await yieldMacrotask(500)
      expect(run.viewer.plain()).toContain(roundResolvedLines[0])
      expect(run.terminal.stderr()).toBe('')
      run.viewer.stdin.write(ENTER)
      await roundAwaited(run.viewer, 1)
      run.viewer.stdin.write(ESCAPE)
      await confirmationShown(run.viewer, abandonCasting)
      run.viewer.stdin.write('y')

      expect(await run.exitCode()).toBe(0)
      expect(run.terminal.stderr()).toBe('')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  /** The entry point on the recording terminal, `rows` tall; no Viewer may be mounted. */
  async function refused(
    argv: readonly string[],
    rows: number,
    touched: string[],
  ): Promise<{
    readonly exitCode: ExitCode
    readonly stderr: string
    readonly screens: number
  }> {
    const journalFolder = await temporaryJournal()
    const screen = recordingMount({ columns: 220, rows })
    mounts.push(screen)
    const terminal = fullScreenTerminal({}, screen, [])
    const exitCode = await manualCommand.run(
      argv,
      { ...terminal.io, rows },
      portsOver({ journalFolder }, touched),
    )
    return {
      exitCode,
      stderr: terminal.stderr(),
      screens: screen.screens.length,
    }
  }

  it('under 34 rows: refused with its line, exit 1, no Viewer mounted, no Journal touched', async () => {
    const touched: string[] = []
    const result = await refused([], 31, touched)
    expect(result.stderr).toBe(
      line(
        'hexagram-manual needs a terminal at least 34 rows tall; yours is 31',
      ),
    )
    expect(result.exitCode).toBe(1)
    expect(result.screens).toBe(0)
    expect(touched).not.toContain('Consultation Store')
  })

  it('--commentary x: a usage refusal before the height, exit 1, no Viewer mounted', async () => {
    const touched: string[] = []
    const result = await refused(['--commentary', 'x'], 31, touched)
    expect(result.stderr).toBe(line(manualCommand.usage))
    expect(result.exitCode).toBe(1)
    expect(result.screens).toBe(0)
    expect(touched).not.toContain('Consultation Store')
  })
})
