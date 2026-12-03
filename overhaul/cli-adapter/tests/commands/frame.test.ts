import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Clock } from '@hexagram/application/clock'
import type { ConsultationStore } from '@hexagram/application/consultation-store'
import type { RandomSource } from '@hexagram/application/random-source'
import type { ScriptureCatalogue } from '@hexagram/application/scripture-catalogue'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import { describe, expect, it } from 'vitest'

import type {
  Command,
  CommandIo,
  CommandOutput,
  CommandPorts,
} from '#src/commands/entry-point.js'
import type { FullScreen, MountFullScreen } from '#src/commands/full-screen.js'
import * as historyCommand from '#src/commands/hexagram-history.js'
import * as interactiveCommand from '#src/commands/hexagram-interactive.js'
import * as manualCommand from '#src/commands/hexagram-manual.js'
import * as playgroundCommand from '#src/commands/hexagram-playground.js'
import * as randomCommand from '#src/commands/hexagram-random.js'
import * as homeCommand from '#src/commands/hexagram.js'
import {
  queryNotGivenLine,
  queryPrompt,
  welcomeText,
} from '#src/commands/plain-casting-wording.js'
import { paletteFor } from '#src/readout/palette.js'

import { emptyJournalStore } from '../support/empty-journal.js'
import { recordingMount } from '../support/full-screen-mount.js'
import { waitForReady } from '../support/ink-waits.js'
import { ESCAPE } from '../support/keystrokes.js'
import { noFullScreen } from '../support/no-full-screen.js'
import { recordedCatalogue } from '../support/recorded-catalogue.js'
import { scriptedTerminal, stdinEnds } from '../support/scripted-terminal.js'

// The command frame, driven in process: each command parses its options,
// applies the terminal table of the CLI manual (section 2), and ends in a
// refusal or a usage line, or, for `hexagram-random` and
// `hexagram-interactive` in plain mode over a stdin that ends at once, the
// Query prompt (after `hexagram-interactive`'s welcome) and then the
// Query-not-given line. `hexagram-random` and `hexagram-interactive`
// full-screen mount their Viewers instead, in process on a recording
// terminal, in the mode the table names; quitting at the empty Query box
// ends the run with nothing written, exit 0, and no port touched.
// `hexagram-history` full-screen lists the Journal, here a Store holding an
// empty one, then mounts its browse screens, which are no Viewer, in the
// mode the table names; `Escape` on the empty list ends the run with
// nothing written, exit 0, the Store listed once and no other port
// touched. `hexagram-playground` full-screen builds its opening Readout
// over a Catalogue that answers, unrecorded, then mounts the Playground,
// which is no Viewer, in the mode the table names; `Escape` ends the run
// with nothing written, exit 0, and no other port touched. `hexagram`
// full-screen reads its banner's names from a Catalogue that answers,
// recorded, then mounts Home, which is no Viewer, in the mode the table
// names; `Escape` on its menu ends the run with nothing written, exit 0,
// and no port touched but the Catalogue. Every
// other ending writes exactly one line to stderr (after that prompt),
// nothing to stdout, exits 1, and touches no port, save the
// built maintenance runs: `--export-journal` and `--export` read the Store,
// whose throwing ports make it the Journal that cannot be read, before any
// file is written;
// `--rerender-bodies` calls the Markdown Store's `rerenderBodies`, whose
// rejecting stub makes it the Journal that cannot be written;
// `--merge-journal` of a missing file ends before any port; and
// `--import-legacy` of paths that do not exist, or of the missing Journal
// folder, skips each path, prints its summary and exits 0, touching no port.

interface Recorded {
  readonly stdout: string[]
  readonly stderr: string[]
  readonly portsTouched: string[]
}

interface Terminal {
  readonly isTTY: boolean
  readonly rows: number | undefined
  readonly columns: number | undefined
  readonly env: CommandIo['env']
}

function fakeOutput(chunks: string[], terminal: Terminal): CommandOutput {
  return {
    isTTY: terminal.isTTY,
    rows: terminal.rows,
    columns: terminal.columns,
    write: (chunk) => {
      chunks.push(chunk)
      return true
    },
    on: () => {},
    off: () => {},
  }
}

/**
 * A stdin that ends at once, as a pipe from nothing does, and a `Ctrl+C`
 * that never comes: a plain-mode run ends without a Query.
 */
function endingStdin(isTTY: boolean): Pick<CommandIo, 'stdin' | 'signals'> {
  const { stdin, signals } = scriptedTerminal({
    isTTY: false,
    script: [stdinEnds],
  }).io
  return { stdin: { ...stdin, isTTY }, signals }
}

function fakeIo(
  recorded: Recorded,
  terminal: Terminal,
  mount: MountFullScreen = noFullScreen,
): CommandIo {
  return {
    ...endingStdin(terminal.isTTY),
    stdout: fakeOutput(recorded.stdout, terminal),
    stderr: fakeOutput(recorded.stderr, terminal),
    isTTY: terminal.isTTY,
    rows: terminal.rows,
    columns: terminal.columns,
    env: terminal.env,
    mountFullScreen: mount,
  }
}

/** The throwing ports' Journal folder, which never exists. */
const neverReadJournalFolder = 'journal-folder-never-read'

/** Every port throws and is recorded: no frame ending may touch one. */
function untouchablePorts(touched: string[]): CommandPorts {
  const untouched = (port: string) => (): never => {
    touched.push(port)
    throw new Error(`the frame touched the ${port}`)
  }
  const scriptureCatalogue: ScriptureCatalogue = {
    passageTexts: untouched('Scripture Catalogue'),
    hexagramNames: untouched('Scripture Catalogue'),
    receivedSequenceNumber: untouched('Scripture Catalogue'),
    trigramNames: untouched('Scripture Catalogue'),
    editions: untouched('Scripture Catalogue'),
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
    journalFolder: neverReadJournalFolder,
    moveToLegacy: untouched('Markdown Consultation Store'),
    rerenderBodies: () => {
      touched.push('Markdown Consultation Store')
      return Promise.reject(
        new Error('the frame touched the Markdown Consultation Store'),
      )
    },
    compilePdf: untouched('PDF compiler'),
  }
}

async function runCommand(
  command: Command,
  argv: readonly string[],
  terminal: Terminal,
  ports: (touched: string[]) => CommandPorts = untouchablePorts,
): Promise<{ readonly exitCode: number } & Recorded> {
  const recorded: Recorded = { stdout: [], stderr: [], portsTouched: [] }
  const exitCode = await command(
    argv,
    fakeIo(recorded, terminal),
    ports(recorded.portsTouched),
  )
  return { exitCode, ...recorded }
}

/**
 * The throwing ports, save a Catalogue whose `editions` answers, unrecorded,
 * from the bundled Catalogue, so a valid `--translation` can be checked
 * and the run go on.
 */
function portsAnsweringEditions(touched: string[]): CommandPorts {
  const ports = untouchablePorts(touched)
  return {
    ...ports,
    scriptureCatalogue: {
      ...ports.scriptureCatalogue,
      editions: (work) => bundledScriptureCatalogue.editions(work),
    },
  }
}

/** Asserts the one ending every frame path shares: one stderr line, exit 1. */
async function expectEnding(
  command: Command,
  argv: readonly string[],
  terminal: Terminal,
  expectedStderr: string,
  ports?: (touched: string[]) => CommandPorts,
): Promise<void> {
  const result = await runCommand(command, argv, terminal, ports)
  expect(result.stderr.join('')).toBe(expectedStderr)
  expect(result.stdout.join('')).toBe('')
  expect(result.exitCode).toBe(1)
  expect(result.portsTouched).toEqual([])
}

const line = (text: string): string => `${text}\n`

/** A cell where the command mounts its Viewer in the mode named. */
interface MountsViewer {
  readonly mounts: FullScreen['mode']
}

const mounts = (mode: FullScreen['mode']): MountsViewer => ({ mounts: mode })

/** A cell where `hexagram-history` mounts its browse screens in the mode named. */
interface BrowsesJournal {
  readonly browses: FullScreen['mode']
}

const browses = (mode: FullScreen['mode']): BrowsesJournal => ({
  browses: mode,
})

/** A cell where `hexagram-playground` mounts the Playground in the mode named. */
interface ExploresTransformation {
  readonly explores: FullScreen['mode']
}

const explores = (mode: FullScreen['mode']): ExploresTransformation => ({
  explores: mode,
})

/** A cell where `hexagram` mounts Home in the mode named. */
interface HomesMenu {
  readonly homes: FullScreen['mode']
}

const homes = (mode: FullScreen['mode']): HomesMenu => ({ homes: mode })

/**
 * What a row expects: one line on stderr and exit 1, the Viewer, the
 * browse screens, the Playground, or Home.
 */
type Cell =
  | string
  | MountsViewer
  | BrowsesJournal
  | ExploresTransformation
  | HomesMenu

/**
 * `hexagram-random` or `hexagram-interactive` full-screen: the Viewer
 * mounted once, in the mode named, on a terminal of the row's size, and
 * `Escape` at its empty Query box. The run takes the Viewer down and ends
 * with nothing on stdout or stderr, exit 0, having touched no port.
 */
async function expectQuitAtQuery(
  command: Command,
  argv: readonly string[],
  terminal: Terminal,
  mode: FullScreen['mode'],
  ports: (touched: string[]) => CommandPorts = untouchablePorts,
): Promise<void> {
  const recorded: Recorded = { stdout: [], stderr: [], portsTouched: [] }
  const screen = recordingMount({
    columns: terminal.columns ?? 120,
    rows: terminal.rows ?? 40,
  })
  try {
    const running = command(
      argv,
      fakeIo(recorded, terminal, screen.mount),
      ports(recorded.portsTouched),
    )
    const viewer = await Promise.race([
      screen.mounted(),
      running.then((exitCode) => {
        throw new Error(
          `the run ended with ${String(exitCode)} and no Viewer: ${recorded.stderr.join('')}`,
        )
      }),
    ])
    await waitForReady(viewer.onReady)
    viewer.stdin.write(ESCAPE)
    const exitCode = await running
    expect(screen.screens.map((each) => each.mode)).toEqual([mode])
    expect(viewer.unmounted()).toBe(true)
    expect(recorded.stdout.join('')).toBe('')
    expect(recorded.stderr.join('')).toBe('')
    expect(exitCode).toBe(0)
    expect(recorded.portsTouched).toEqual([])
  } finally {
    screen.cleanUp()
  }
}

/** The ports given, their Store holding an empty Journal. */
const overEmptyJournal =
  (ports: (touched: string[]) => CommandPorts = untouchablePorts) =>
  (touched: string[]): CommandPorts => ({
    ...ports(touched),
    consultationStore: emptyJournalStore(touched),
  })

/**
 * `hexagram-history` full-screen over an empty Journal: the Journal listed
 * once, then the browse screens mounted once, in the mode named, on a
 * terminal of the row's size, and `Escape` on the empty list. The run takes
 * the screens down and ends with nothing on stdout or stderr, exit 0,
 * having touched no port but the Store's listing.
 */
async function expectQuitAtEmptyList(
  argv: readonly string[],
  terminal: Terminal,
  mode: FullScreen['mode'],
  ports?: (touched: string[]) => CommandPorts,
): Promise<void> {
  const recorded: Recorded = { stdout: [], stderr: [], portsTouched: [] }
  const screen = recordingMount({
    columns: terminal.columns ?? 120,
    rows: terminal.rows ?? 40,
  })
  try {
    const running = historyCommand.run(
      argv,
      fakeIo(recorded, terminal, screen.mount),
      overEmptyJournal(ports)(recorded.portsTouched),
    )
    const browser = await Promise.race([
      screen.mounted(),
      running.then((exitCode) => {
        throw new Error(
          `the run ended with ${String(exitCode)} and no screens: ${recorded.stderr.join('')}`,
        )
      }),
    ])
    await waitForReady(browser.onReady)
    browser.stdin.write(ESCAPE)
    const exitCode = await running
    expect(screen.screens.map((each) => each.mode)).toEqual([mode])
    expect(browser.unmounted()).toBe(true)
    expect(recorded.stdout.join('')).toBe('')
    expect(recorded.stderr.join('')).toBe('')
    expect(exitCode).toBe(0)
    expect(recorded.portsTouched).toEqual(['Consultation Store'])
  } finally {
    screen.cleanUp()
  }
}

/**
 * The throwing ports, save a Catalogue that answers every use, unrecorded,
 * from the bundled Catalogue, so the Playground can build its Readout.
 */
function portsAnsweringCatalogue(touched: string[]): CommandPorts {
  return {
    ...untouchablePorts(touched),
    scriptureCatalogue: {
      passageTexts: (...args) =>
        bundledScriptureCatalogue.passageTexts(...args),
      hexagramNames: (...args) =>
        bundledScriptureCatalogue.hexagramNames(...args),
      receivedSequenceNumber: (...args) =>
        bundledScriptureCatalogue.receivedSequenceNumber(...args),
      trigramNames: (...args) =>
        bundledScriptureCatalogue.trigramNames(...args),
      editions: (...args) => bundledScriptureCatalogue.editions(...args),
    },
  }
}

/**
 * `hexagram-playground` full-screen over a Catalogue that answers: the
 * Playground mounted once, in the mode named, on a terminal of the row's
 * size, and `Escape` on it. The run takes the Playground down and ends
 * with nothing on stdout or stderr, exit 0, having touched no port but
 * the Catalogue.
 */
async function expectQuitAtPlayground(
  argv: readonly string[],
  terminal: Terminal,
  mode: FullScreen['mode'],
): Promise<void> {
  const recorded: Recorded = { stdout: [], stderr: [], portsTouched: [] }
  const screen = recordingMount({
    columns: terminal.columns ?? 120,
    rows: terminal.rows ?? 40,
  })
  try {
    const running = playgroundCommand.run(
      argv,
      fakeIo(recorded, terminal, screen.mount),
      portsAnsweringCatalogue(recorded.portsTouched),
    )
    const playground = await Promise.race([
      screen.mounted(),
      running.then((exitCode) => {
        throw new Error(
          `the run ended with ${String(exitCode)} and no Playground: ${recorded.stderr.join('')}`,
        )
      }),
    ])
    await waitForReady(playground.onReady)
    playground.stdin.write(ESCAPE)
    const exitCode = await running
    expect(screen.screens.map((each) => each.mode)).toEqual([mode])
    expect(playground.unmounted()).toBe(true)
    expect(recorded.stdout.join('')).toBe('')
    expect(recorded.stderr.join('')).toBe('')
    expect(exitCode).toBe(0)
    expect(recorded.portsTouched).toEqual([])
  } finally {
    screen.cleanUp()
  }
}

/**
 * `hexagram` full-screen: Home mounted once, in the mode named, on a
 * terminal of the row's size, and `Escape` on its menu. The run takes
 * Home down and ends with nothing on stdout or stderr, exit 0, having
 * touched no port but the Catalogue, the bundled one here, which Home
 * reads for its banner's names (CLI manual, section 6.2).
 */
async function expectQuitAtHome(
  argv: readonly string[],
  terminal: Terminal,
  mode: FullScreen['mode'],
  ports: (touched: string[]) => CommandPorts = untouchablePorts,
): Promise<void> {
  const recorded: Recorded = { stdout: [], stderr: [], portsTouched: [] }
  const screen = recordingMount({
    columns: terminal.columns ?? 120,
    rows: terminal.rows ?? 40,
  })
  try {
    const running = homeCommand.run(
      argv,
      fakeIo(recorded, terminal, screen.mount),
      {
        ...ports(recorded.portsTouched),
        scriptureCatalogue: recordedCatalogue(recorded.portsTouched),
      },
    )
    const home = await Promise.race([
      screen.mounted(),
      running.then((exitCode) => {
        throw new Error(
          `the run ended with ${String(exitCode)} and no Home: ${recorded.stderr.join('')}`,
        )
      }),
    ])
    await waitForReady(home.onReady)
    home.stdin.write(ESCAPE)
    const exitCode = await running
    expect(screen.screens.map((each) => each.mode)).toEqual([mode])
    expect(home.unmounted()).toBe(true)
    expect(recorded.stdout.join('')).toBe('')
    expect(recorded.stderr.join('')).toBe('')
    expect(exitCode).toBe(0)
    expect(recorded.portsTouched).toEqual(['Scripture Catalogue'])
  } finally {
    screen.cleanUp()
  }
}

/**
 * Asserts a row's cell: its one-line ending, the Viewer quit at once, the
 * browse screens quit at once, the Playground quit at once, or Home quit
 * at once.
 */
async function expectCell(
  command: Command,
  argv: readonly string[],
  terminal: Terminal,
  cell: Cell,
  ports?: (touched: string[]) => CommandPorts,
): Promise<void> {
  if (typeof cell === 'string') {
    await expectEnding(command, argv, terminal, cell, ports)
    return
  }
  if ('explores' in cell) {
    await expectQuitAtPlayground(argv, terminal, cell.explores)
    return
  }
  if ('homes' in cell) {
    await expectQuitAtHome(argv, terminal, cell.homes, ports)
    return
  }
  await ('mounts' in cell
    ? expectQuitAtQuery(command, argv, terminal, cell.mounts, ports)
    : expectQuitAtEmptyList(argv, terminal, cell.browses, ports))
}

/**
 * `hexagram-random` in plain mode over a stdin that ends at once: the Query
 * prompt and the newline the terminal did not echo, then the
 * Query-not-given line, before any port is touched.
 */
const randomPlainEnding =
  line(queryPrompt) + line(queryNotGivenLine('hexagram-random'))

/**
 * `hexagram-interactive` in plain mode over a stdin that ends at once: the
 * welcome, without escape codes under `NO_COLOR`, then the Query prompt,
 * the newline the terminal did not echo, and the Query-not-given line,
 * before any port is touched.
 */
const interactivePlainEnding = (colour = true): string =>
  welcomeText(paletteFor(colour)) +
  line(queryPrompt) +
  line(queryNotGivenLine('hexagram-interactive'))

/**
 * `--export-journal bundle.json` over the throwing ports: the Journal is read
 * before anything is written, so it ends as the Journal that cannot be read,
 * having touched only the Store and written no bundle.
 */
async function expectExportJournalEnding(terminal: Terminal): Promise<void> {
  const result = await runCommand(
    historyCommand.run,
    ['--export-journal', 'bundle.json'],
    terminal,
  )
  expect(result.stderr.join('')).toBe(
    line('hexagram-history: the Journal cannot be read'),
  )
  expect(result.stdout.join('')).toBe('')
  expect(result.exitCode).toBe(1)
  expect(new Set(result.portsTouched)).toEqual(new Set(['Consultation Store']))
  expect(existsSync(path.resolve('bundle.json'))).toBe(false)
}

/**
 * `--export <target>` over the throwing ports, save a Catalogue that can
 * check a `--translation`: the Journal is read before any file is created,
 * so it ends as the Journal that cannot be read, having touched only the
 * Store and written no file.
 */
async function expectExportEnding(
  argv: readonly string[],
  target: string,
  terminal: Terminal,
): Promise<void> {
  expect(existsSync(path.resolve(target))).toBe(false)
  const result = await runCommand(
    historyCommand.run,
    argv,
    terminal,
    portsAnsweringEditions,
  )
  expect(result.stderr.join('')).toBe(
    line('hexagram-history: the Journal cannot be read'),
  )
  expect(result.stdout.join('')).toBe('')
  expect(result.exitCode).toBe(1)
  expect(new Set(result.portsTouched)).toEqual(new Set(['Consultation Store']))
  expect(existsSync(path.resolve(target))).toBe(false)
}

/** A bundle path inside a folder that does not exist. */
const missingBundle = path.join(
  tmpdir(),
  `hexagram-frame-${randomUUID()}`,
  'bundle.json',
)

/** `--merge-journal` of a missing file: it cannot be read, and no port is touched. */
async function expectMergeJournalEnding(terminal: Terminal): Promise<void> {
  await expectEnding(
    historyCommand.run,
    ['--merge-journal', missingBundle],
    terminal,
    line(`hexagram-history: ${missingBundle} cannot be read`),
  )
}

/**
 * `--rerender-bodies` over the throwing ports: the run reaches the Markdown
 * Store's `rerenderBodies`, whose rejection is the Journal that cannot be
 * written, having touched nothing else.
 */
async function expectRerenderBodiesEnding(terminal: Terminal): Promise<void> {
  const result = await runCommand(
    historyCommand.run,
    ['--rerender-bodies'],
    terminal,
  )
  expect(result.stderr.join('')).toBe(
    line('hexagram-history: the Journal cannot be written'),
  )
  expect(result.stdout.join('')).toBe('')
  expect(result.exitCode).toBe(1)
  expect(result.portsTouched).toEqual(['Markdown Consultation Store'])
}

/** `--import-legacy`'s summary when nothing is kept, over `files` files. */
const importSummary = (files: number, skipped: number): string =>
  line(
    `Imported 0 of ${String(files)} file${files === 1 ? '' : 's'} (0 cast, 0 recorded); ${String(skipped)} skipped. Originals moved to legacy/ in the Journal folder.`,
  )

/** `--import-legacy`'s line for a named path that does not exist. */
const cannotBeRead = (file: string): string =>
  line(`Skipped ${file}: it cannot be read`)

/**
 * `--import-legacy` over the throwing ports, of paths that do not exist or
 * of the Journal folder, which does not exist either: every path is
 * skipped, the summary printed, exit 0, and no port touched.
 */
async function expectImportEnding(
  argv: readonly string[],
  terminal: Terminal,
  expectedStdout: string,
): Promise<void> {
  const start = argv.indexOf('--import-legacy') + 1
  const after = argv.slice(start)
  const end = after.findIndex((arg) => arg.startsWith('-'))
  const named = end === -1 ? after : after.slice(0, end)
  for (const file of [...named, neverReadJournalFolder]) {
    expect(existsSync(path.resolve(file)), file).toBe(false)
  }
  const result = await runCommand(historyCommand.run, argv, terminal)
  expect(result.stdout.join('')).toBe(expectedStdout)
  expect(result.stderr.join('')).toBe('')
  expect(result.exitCode).toBe(0)
  expect(result.portsTouched).toEqual([])
  expect(existsSync(path.resolve(neverReadJournalFolder))).toBe(false)
}

const tty = (env: CommandIo['env'] = {}, rows = 40): Terminal => ({
  isTTY: true,
  rows,
  columns: 120,
  env,
})
const notTty = (env: CommandIo['env'] = {}): Terminal => ({
  isTTY: false,
  rows: undefined,
  columns: undefined,
  env,
})

const columns = {
  TTY: tty(),
  'TTY with NO_COLOR': tty({ NO_COLOR: '1' }),
  'TTY with CI': tty({ CI: 'true' }),
  'stdout not a TTY': notTty(),
} as const

type Column = keyof typeof columns

const columnNames: readonly Column[] = [
  'TTY',
  'TTY with NO_COLOR',
  'TTY with CI',
  'stdout not a TTY',
]

const refusal = (command: string): string =>
  line(`${command} requires an interactive terminal`)

const commands = [
  { name: 'hexagram', run: homeCommand.run, usage: homeCommand.usage },
  {
    name: 'hexagram-random',
    run: randomCommand.run,
    usage: randomCommand.usage,
  },
  {
    name: 'hexagram-interactive',
    run: interactiveCommand.run,
    usage: interactiveCommand.usage,
  },
  {
    name: 'hexagram-manual',
    run: manualCommand.run,
    usage: manualCommand.usage,
  },
  {
    name: 'hexagram-playground',
    run: playgroundCommand.run,
    usage: playgroundCommand.usage,
  },
  {
    name: 'hexagram-history',
    run: historyCommand.run,
    usage: historyCommand.usage,
  },
] as const

describe('the terminal table: each command with no options, in each column', () => {
  const table: readonly {
    readonly command: string
    readonly run: Command
    readonly cells: Readonly<Record<Column, Cell>>
  }[] = [
    {
      command: 'hexagram',
      run: homeCommand.run,
      cells: {
        TTY: homes('full-screen'),
        'TTY with NO_COLOR': homes('full-screen, no colour, typed input'),
        'TTY with CI': refusal('hexagram'),
        'stdout not a TTY': refusal('hexagram'),
      },
    },
    {
      command: 'hexagram-random',
      run: randomCommand.run,
      cells: {
        TTY: mounts('full-screen'),
        'TTY with NO_COLOR': mounts('full-screen, typed input'),
        'TTY with CI': mounts('full-screen, typed input'),
        'stdout not a TTY': randomPlainEnding,
      },
    },
    {
      command: 'hexagram-interactive',
      run: interactiveCommand.run,
      cells: {
        TTY: mounts('full-screen'),
        'TTY with NO_COLOR': mounts('full-screen, typed input'),
        'TTY with CI': mounts('full-screen, typed input'),
        'stdout not a TTY': interactivePlainEnding(),
      },
    },
    {
      command: 'hexagram-manual',
      run: manualCommand.run,
      cells: {
        TTY: mounts('full-screen'),
        'TTY with NO_COLOR': mounts('full-screen, no colour, typed input'),
        'TTY with CI': refusal('hexagram-manual'),
        'stdout not a TTY': refusal('hexagram-manual'),
      },
    },
    {
      command: 'hexagram-playground',
      run: playgroundCommand.run,
      cells: {
        TTY: explores('full-screen'),
        'TTY with NO_COLOR': explores('full-screen, no colour, typed input'),
        'TTY with CI': refusal('hexagram-playground'),
        'stdout not a TTY': refusal('hexagram-playground'),
      },
    },
    {
      command: 'hexagram-history',
      run: historyCommand.run,
      cells: {
        TTY: browses('full-screen'),
        'TTY with NO_COLOR': browses('full-screen, no colour, typed input'),
        'TTY with CI': refusal('hexagram-history'),
        'stdout not a TTY': refusal('hexagram-history'),
      },
    },
  ]

  const rows = table.flatMap((row) =>
    columnNames.map((column) => ({
      command: row.command,
      run: row.run,
      column,
      terminal: columns[column],
      expected: row.cells[column],
    })),
  )

  it.each(rows)('$command, $column', async ({ run, terminal, expected }) => {
    await expectCell(run, [], terminal, expected)
  })
})

describe('the terminal table: hexagram-history maintenance runs in every column', () => {
  it.each(columnNames)(
    '--export out.pdf, %s: the Journal cannot be read',
    async (column) => {
      await expectExportEnding(
        ['--export', 'out.pdf'],
        'out.pdf',
        columns[column],
      )
    },
  )

  it.each(columnNames)(
    '--import-legacy --division-method physical, %s: the missing Journal folder imports nothing',
    async (column) => {
      await expectImportEnding(
        ['--import-legacy', '--division-method', 'physical'],
        columns[column],
        importSummary(0, 0),
      )
    },
  )

  it.each(columnNames)(
    '--export-journal bundle.json, %s: the Journal cannot be read',
    async (column) => {
      await expectExportJournalEnding(columns[column])
    },
  )

  it.each(columnNames)(
    '--rerender-bodies, %s: the Journal cannot be written',
    async (column) => {
      await expectRerenderBodiesEnding(columns[column])
    },
  )

  it.each(columnNames)(
    '--merge-journal <a missing file>, %s: it cannot be read',
    async (column) => {
      await expectMergeJournalEnding(columns[column])
    },
  )
})

describe('the environment: NO_COLOR and CI count when present and non-empty', () => {
  const rows = [
    {
      case: 'CI=false on a TTY refuses hexagram',
      run: homeCommand.run,
      terminal: tty({ CI: 'false' }),
      expected: refusal('hexagram'),
    },
    {
      case: 'CI=0 on a TTY forces typed input on hexagram-random',
      run: randomCommand.run,
      terminal: tty({ CI: '0' }),
      expected: mounts('full-screen, typed input'),
    },
    {
      case: 'an empty CI on a TTY leaves hexagram full-screen',
      run: homeCommand.run,
      terminal: tty({ CI: '' }),
      expected: homes('full-screen'),
    },
    {
      case: 'an empty NO_COLOR on a TTY leaves hexagram-playground full-screen',
      run: playgroundCommand.run,
      terminal: tty({ NO_COLOR: '' }),
      expected: explores('full-screen'),
    },
    {
      case: 'an empty NO_COLOR on a TTY leaves hexagram-interactive full-screen',
      run: interactiveCommand.run,
      terminal: tty({ NO_COLOR: '' }),
      expected: mounts('full-screen'),
    },
    {
      case: 'an empty NO_COLOR on a TTY leaves hexagram-manual full-screen',
      run: manualCommand.run,
      terminal: tty({ NO_COLOR: '' }),
      expected: mounts('full-screen'),
    },
    {
      case: 'NO_COLOR and CI on a TTY still refuse hexagram-history',
      run: historyCommand.run,
      terminal: tty({ NO_COLOR: '1', CI: 'true' }),
      expected: refusal('hexagram-history'),
    },
    {
      case: 'NO_COLOR and CI on a TTY force typed input on hexagram-random',
      run: randomCommand.run,
      terminal: tty({ NO_COLOR: '1', CI: 'true' }),
      expected: mounts('full-screen, typed input'),
    },
    {
      case: 'NO_COLOR with stdout not a TTY still refuses hexagram-manual',
      run: manualCommand.run,
      terminal: notTty({ NO_COLOR: '1' }),
      expected: refusal('hexagram-manual'),
    },
    {
      case: 'NO_COLOR with stdout not a TTY is plain mode for hexagram-interactive',
      run: interactiveCommand.run,
      terminal: notTty({ NO_COLOR: '1' }),
      expected: interactivePlainEnding(false),
    },
  ]

  it.each(rows)('$case', async ({ run, terminal, expected }) => {
    await expectCell(run, [], terminal, expected)
  })
})

describe('flags that name a mode', () => {
  const rows: readonly {
    readonly case: string
    readonly run: Command
    readonly argv: readonly string[]
    readonly terminal: Terminal
    readonly expected: Cell
  }[] = [
    {
      case: 'hexagram-random --plain on a TTY',
      run: randomCommand.run,
      argv: ['--plain'],
      terminal: tty(),
      expected: randomPlainEnding,
    },
    {
      case: 'hexagram-random --no-ui on a TTY',
      run: randomCommand.run,
      argv: ['--no-ui'],
      terminal: tty(),
      expected: randomPlainEnding,
    },
    {
      case: 'hexagram-interactive --plain on a TTY',
      run: interactiveCommand.run,
      argv: ['--plain'],
      terminal: tty(),
      expected: interactivePlainEnding(),
    },
    {
      case: 'hexagram-interactive --plain on a TTY with NO_COLOR',
      run: interactiveCommand.run,
      argv: ['--plain'],
      terminal: tty({ NO_COLOR: '1' }),
      expected: interactivePlainEnding(false),
    },
    {
      case: 'hexagram-random --plain on a TTY with CI',
      run: randomCommand.run,
      argv: ['--plain'],
      terminal: tty({ CI: 'true' }),
      expected: randomPlainEnding,
    },
    {
      case: 'hexagram-random --plain with stdout not a TTY',
      run: randomCommand.run,
      argv: ['--plain'],
      terminal: notTty(),
      expected: randomPlainEnding,
    },
    {
      case: 'hexagram-random --numeric-input on a TTY',
      run: randomCommand.run,
      argv: ['--numeric-input'],
      terminal: tty(),
      expected: mounts('full-screen, typed input'),
    },
    {
      case: 'hexagram-interactive --numeric-input on a TTY',
      run: interactiveCommand.run,
      argv: ['--numeric-input'],
      terminal: tty(),
      expected: mounts('full-screen, typed input'),
    },
    {
      case: 'hexagram-interactive --numeric-input with stdout not a TTY',
      run: interactiveCommand.run,
      argv: ['--numeric-input'],
      terminal: notTty(),
      expected: interactivePlainEnding(),
    },
    {
      case: 'hexagram --numeric-input on a TTY stays full-screen',
      run: homeCommand.run,
      argv: ['--numeric-input'],
      terminal: tty(),
      expected: homes('full-screen'),
    },
    {
      case: 'hexagram --numeric-input on a TTY with CI still refuses',
      run: homeCommand.run,
      argv: ['--numeric-input'],
      terminal: tty({ CI: 'true' }),
      expected: refusal('hexagram'),
    },
    {
      case: 'hexagram-random -- --plain on a TTY drops the lone --',
      run: randomCommand.run,
      argv: ['--', '--plain'],
      terminal: tty(),
      expected: randomPlainEnding,
    },
    {
      case: 'hexagram-random --yilin -- --plain on a TTY drops the lone --',
      run: randomCommand.run,
      argv: ['--yilin', '--', '--plain'],
      terminal: tty(),
      expected: randomPlainEnding,
    },
    {
      case: 'hexagram-random --plain -- on a TTY drops the lone --',
      run: randomCommand.run,
      argv: ['--plain', '--'],
      terminal: tty(),
      expected: randomPlainEnding,
    },
    {
      case: 'hexagram-interactive -- --numeric-input on a TTY drops the lone --',
      run: interactiveCommand.run,
      argv: ['--', '--numeric-input'],
      terminal: tty(),
      expected: mounts('full-screen, typed input'),
    },
  ]

  it.each(rows)('$case', async ({ run, argv, terminal, expected }) => {
    await expectCell(run, argv, terminal, expected)
  })
})

describe('the height check: hexagram-manual needs 34 rows', () => {
  const tooShort = (rows: number): string =>
    line(
      `hexagram-manual needs a terminal at least 34 rows tall; yours is ${rows}`,
    )
  const rows = [
    {
      case: '33 rows on a TTY',
      run: manualCommand.run,
      argv: [],
      terminal: tty({}, 33),
      expected: tooShort(33),
    },
    {
      case: '1 row on a TTY',
      run: manualCommand.run,
      argv: [],
      terminal: tty({}, 1),
      expected: tooShort(1),
    },
    {
      case: '34 rows on a TTY runs',
      run: manualCommand.run,
      argv: [],
      terminal: tty({}, 34),
      expected: mounts('full-screen'),
    },
    {
      case: '31 rows on a TTY with NO_COLOR',
      run: manualCommand.run,
      argv: [],
      terminal: tty({ NO_COLOR: '1' }, 31),
      expected: tooShort(31),
    },
    {
      case: '31 rows on a TTY with CI refuses for CI first',
      run: manualCommand.run,
      argv: [],
      terminal: tty({ CI: 'true' }, 31),
      expected: refusal('hexagram-manual'),
    },
    {
      case: 'an unknown option at 31 rows is a usage refusal first',
      run: manualCommand.run,
      argv: ['--bogus'],
      terminal: tty({}, 31),
      expected: line(manualCommand.usage),
    },
    {
      case: 'hexagram-playground at 10 rows is not checked',
      run: playgroundCommand.run,
      argv: [],
      terminal: tty({}, 10),
      expected: explores('full-screen'),
    },
    {
      case: 'hexagram at 10 rows is not checked',
      run: homeCommand.run,
      argv: [],
      terminal: tty({}, 10),
      expected: homes('full-screen'),
    },
  ] as const satisfies readonly {
    readonly case: string
    readonly run: Command
    readonly argv: readonly string[]
    readonly terminal: Terminal
    readonly expected: Cell
  }[]

  it.each(rows)('$case', async ({ run, argv, terminal, expected }) => {
    await expectCell(run, argv, terminal, expected)
  })
})

describe('order: a usage refusal wins over the terminal', () => {
  const rows = commands.flatMap((command) =>
    Object.entries(columns).map(([column, terminal]) => ({
      ...command,
      column,
      terminal,
    })),
  )

  it.each(rows)('$name --bogus, $column', async ({ run, usage, terminal }) => {
    await expectEnding(run, ['--bogus'], terminal, line(usage))
  })

  it.each([
    {
      case: 'a zero --wrap-width with stdout not a TTY',
      argv: ['--wrap-width', '0'],
    },
    { case: 'a positional with stdout not a TTY', argv: ['stray'] },
  ])('hexagram-manual: $case', async ({ argv }) => {
    await expectEnding(
      manualCommand.run,
      argv,
      notTty(),
      line(manualCommand.usage),
    )
  })

  it('hexagram-history: a maintenance option with an unknown one, on a TTY with CI', async () => {
    await expectEnding(
      historyCommand.run,
      ['--rerender-bodies', '--bogus'],
      tty({ CI: 'true' }),
      line(historyCommand.usage),
    )
  })
})

describe('options a command accepts reach its full-screen run: its Viewer, the browse screens, the Playground or Home; an unknown --translation is the usage line', () => {
  const huge = '123456789012345678901234567890'
  const rows: readonly {
    readonly name: string
    readonly run: Command
    readonly argv: readonly string[]
    readonly expected: Cell
    readonly ports?: (touched: string[]) => CommandPorts
  }[] = [
    ...[
      ['--wrap-width', '80'],
      ['--wrap-width', '1'],
      ['--wrap-width=80'],
      ['--wrap-width', huge],
      ['--slider-sweep-ms', '1800'],
      ['--cast-bounce-ms', '1500'],
      ['--cast-reveal-ms', '700'],
      ['--script', 'traditional'],
      ['--script', 'simplified'],
      ['--script=simplified'],
      ['--yilin'],
      ['--'],
      [
        '--wrap-width',
        '100',
        '--slider-sweep-ms',
        '900',
        '--script',
        'simplified',
        '--yilin',
      ],
    ].map((argv) => ({
      name: 'hexagram-random',
      run: randomCommand.run,
      argv,
      expected: mounts('full-screen'),
    })),
    ...[
      ['--wrap-width', '80'],
      ['--slider-sweep-ms', '1800'],
    ].map((argv) => ({
      name: 'hexagram-interactive',
      run: interactiveCommand.run,
      argv,
      expected: mounts('full-screen'),
    })),
    ...[
      ['--wrap-width', '80'],
      ['--slider-sweep-ms', '1800'],
      ['--cast-bounce-ms', '1500'],
      ['--cast-reveal-ms', '700'],
      ['--manual-reveal-ms', '2500'],
      ['--banner-interval-ms', '2160'],
      ['--banner-interval-ms=1'],
    ].map((argv) => ({
      name: 'hexagram',
      run: homeCommand.run,
      argv,
      expected: homes('full-screen'),
    })),
    {
      name: 'hexagram',
      run: homeCommand.run,
      argv: ['--script', 'simplified', '--translation', 'x', '--yilin'],
      // An unknown --translation is refused once checked against the
      // Catalogue's Editions, which these ports answer.
      expected: line(homeCommand.usage),
      ports: portsAnsweringEditions,
    },
    ...[
      ['--wrap-width', '80'],
      ['--manual-reveal-ms', '2500'],
      ['--manual-reveal-ms=1'],
    ].map((argv) => ({
      name: 'hexagram-manual',
      run: manualCommand.run,
      argv,
      expected: mounts('full-screen'),
    })),
    {
      name: 'hexagram-manual',
      run: manualCommand.run,
      argv: ['--script', 'traditional', '--commentary', 'daxiang', '--yilin'],
      expected: mounts('full-screen'),
      // A --commentary is checked against the Catalogue's works, which
      // these ports answer; nothing else is touched.
      ports: portsAnsweringEditions,
    },
    ...[['--script', 'simplified'], ['--yilin']].map((argv) => ({
      name: 'hexagram-playground',
      run: playgroundCommand.run,
      argv,
      expected: explores('full-screen'),
    })),
    {
      name: 'hexagram-playground',
      run: playgroundCommand.run,
      argv: ['--translation', 'x', '--translation', 'y', '--commentary', 'z'],
      // An unknown --translation is refused once checked against the
      // Catalogue's Editions, which these ports answer.
      expected: line(playgroundCommand.usage),
      ports: portsAnsweringEditions,
    },
    ...[['--script', 'simplified'], ['--']].map((argv) => ({
      name: 'hexagram-history',
      run: historyCommand.run,
      argv,
      expected: browses('full-screen'),
    })),
  ]

  it.each(rows.map((row) => ({ ...row, shown: row.argv.join(' ') })))(
    '$name $shown',
    async ({ run, argv, expected, ports }) => {
      await expectCell(run, argv, tty(), expected, ports)
    },
  )

  it('hexagram-history --translation legge-1882 --commentary daxiang --yilin', async () => {
    // A valid --translation may be checked against the Catalogue's
    // Editions, which these ports answer; the empty Journal is listed
    // once, and nothing else is touched.
    await expectQuitAtEmptyList(
      ['--translation', 'legge-1882', '--commentary', 'daxiang', '--yilin'],
      tty(),
      'full-screen',
      portsAnsweringEditions,
    )
  })
})

describe.each([
  {
    name: 'hexagram-random',
    command: randomCommand,
    checked: mounts('full-screen'),
  },
  {
    name: 'hexagram-interactive',
    command: interactiveCommand,
    checked: mounts('full-screen'),
  },
  {
    name: 'hexagram-manual',
    command: manualCommand,
    checked: mounts('full-screen'),
  },
  {
    name: 'hexagram-history',
    command: historyCommand,
    checked: browses('full-screen'),
  },
  {
    name: 'hexagram-playground',
    command: playgroundCommand,
    checked: explores('full-screen'),
  },
  {
    name: 'hexagram',
    command: homeCommand,
    checked: homes('full-screen'),
  },
] as const)(
  '$name checks its Reading Preference while parsing, before choosing a mode',
  ({ name, command, checked }) => {
    // Over ports that throw if touched, save a Catalogue whose `editions`
    // answers from the bundled Catalogue: a `--translation` is checked
    // against it, and the Scripture Catalogue is the one port that may be
    // read before the Query.
    async function runOverCatalogue(
      argv: readonly string[],
      terminal: Terminal = tty(),
    ) {
      const recorded: Recorded = { stdout: [], stderr: [], portsTouched: [] }
      const ports = untouchablePorts(recorded.portsTouched)
      const exitCode = await command.run(argv, fakeIo(recorded, terminal), {
        ...ports,
        scriptureCatalogue: {
          ...ports.scriptureCatalogue,
          editions: (work) => bundledScriptureCatalogue.editions(work),
        },
      })
      expect(recorded.stdout.join('')).toBe('')
      expect(exitCode).toBe(1)
      expect(recorded.portsTouched).toEqual([])
      return recorded.stderr.join('')
    }

    it.each(
      [
        ['--translation', 'any-edition-at-all'],
        ['--translation', 'first', '--translation', 'second'],
        ['--commentary', 'any-work-at-all'],
        ['--commentary', 'first', '--commentary', 'second'],
        ['--commentary', 'a', '--translation', 'b', '--commentary', 'c'],
        ['--translation=--x'],
        ['--commentary=-y'],
      ].map((argv) => ({ argv, shown: argv.join(' ') })),
    )('$shown on a TTY is a usage refusal', async ({ argv }) => {
      expect(await runOverCatalogue(argv)).toBe(line(command.usage))
    })

    it('--translation legge-1882 on a TTY reaches its full-screen run', async () => {
      const argv = ['--translation', 'legge-1882']
      if ('explores' in checked) {
        await expectQuitAtPlayground(argv, tty(), checked.explores)
        return
      }
      if ('homes' in checked) {
        await expectQuitAtHome(
          argv,
          tty(),
          checked.homes,
          portsAnsweringEditions,
        )
        return
      }
      await ('mounts' in checked
        ? expectQuitAtQuery(
            command.run,
            argv,
            tty(),
            checked.mounts,
            portsAnsweringEditions,
          )
        : expectQuitAtEmptyList(
            argv,
            tty(),
            checked.browses,
            portsAnsweringEditions,
          ))
    })

    // hexagram-history, hexagram-playground and hexagram refuse these
    // terminals for their screens, but the Reading Preference is checked
    // first, so a bad one is the usage line.
    if (
      name === 'hexagram-history' ||
      name === 'hexagram-playground' ||
      name === 'hexagram'
    )
      it.each([
        { shown: 'stdout not a TTY', terminal: notTty() },
        { shown: 'a TTY with CI', terminal: tty({ CI: 'true' }) },
      ])(
        '--translation bogus with $shown is a usage refusal, not the terminal refusal',
        async ({ terminal }) => {
          expect(
            await runOverCatalogue(['--translation', 'bogus'], terminal),
          ).toBe(line(command.usage))
        },
      )
  },
)

describe('a bad value, a repeat, an unknown option or a positional is a usage refusal', () => {
  const bad: readonly (readonly string[])[] = [
    ['--wrap-width', '0'],
    ['--wrap-width=0'],
    ['--wrap-width', '00'],
    ['--wrap-width', '080'],
    ['--wrap-width', '-1'],
    ['--wrap-width', '+80'],
    ['--wrap-width', '1.5'],
    ['--wrap-width', '80.0'],
    ['--wrap-width', '1e3'],
    ['--wrap-width', '0x10'],
    ['--wrap-width', ' 80'],
    ['--wrap-width', '80 '],
    ['--wrap-width', 'abc'],
    ['--wrap-width', ''],
    ['--wrap-width='],
    ['--wrap-width'],
    ['--slider-sweep-ms', '0'],
    ['--cast-bounce-ms', '-5'],
    ['--cast-reveal-ms', '7.5'],
    ['--wrap-width', '80', '--wrap-width', '90'],
    ['--slider-sweep-ms', '1', '--slider-sweep-ms', '1'],
    ['--script', 'traditional', '--script', 'traditional'],
    ['--yilin', '--yilin'],
    ['--plain', '--plain'],
    ['--numeric-input', '--numeric-input'],
    ['--plain', '--no-ui'],
    ['--no-ui', '--plain'],
    ['--script', 'cantonese'],
    ['--script', 'Simplified'],
    ['--script', ''],
    ['--script'],
    ['--translation', ''],
    ['--translation='],
    ['--translation'],
    ['--commentary', ''],
    ['--commentary'],
    ['--translation', '--yilin'],
    ['--translation', '-'],
    ['--commentary', '-x'],
    ['--wrap-width', '-5'],
    ['--bogus'],
    ['--help'],
    ['-h'],
    ['stray'],
    ['--yilin', 'stray'],
    ['--manual-reveal-ms', '100'],
    ['--banner-interval-ms', '100'],
    ['--import-legacy', '--division-method', 'physical'],
    ['--rerender-bodies'],
    ['--export', 'out.pdf'],
  ]
  const refusedElsewhere: readonly {
    readonly name: string
    readonly run: Command
    readonly usage: string
    readonly argv: readonly string[]
  }[] = [
    { ...commands[0], argv: ['--plain'] },
    { ...commands[0], argv: ['--no-ui'] },
    { ...commands[0], argv: ['--wrap-width', '0'] },
    { ...commands[0], argv: ['--banner-interval-ms', '0'] },
    { ...commands[0], argv: ['--manual-reveal-ms', '025'] },
    { ...commands[0], argv: ['stray'] },
    { ...commands[2], argv: ['--cast-bounce-ms', '1500'] },
    { ...commands[2], argv: ['--cast-reveal-ms', '700'] },
    { ...commands[2], argv: ['--manual-reveal-ms', '2500'] },
    { ...commands[2], argv: ['--wrap-width', '0'] },
    { ...commands[2], argv: ['--plain', '--no-ui'] },
    { ...commands[2], argv: ['--no-ui', '--plain'] },
    { ...commands[3], argv: ['--plain'] },
    { ...commands[3], argv: ['--numeric-input'] },
    { ...commands[3], argv: ['--slider-sweep-ms', '1800'] },
    { ...commands[3], argv: ['--cast-bounce-ms', '1500'] },
    { ...commands[3], argv: ['--manual-reveal-ms', '0'] },
    {
      ...commands[3],
      argv: ['--manual-reveal-ms', '1', '--manual-reveal-ms', '2'],
    },
    { ...commands[4], argv: ['--wrap-width', '80'] },
    { ...commands[4], argv: ['--numeric-input'] },
    { ...commands[4], argv: ['--plain'] },
    { ...commands[4], argv: ['--script', 'pinyin'] },
    { ...commands[4], argv: ['--yilin', '--yilin'] },
    { ...commands[4], argv: ['--export', 'out.pdf'] },
    { ...commands[4], argv: ['stray'] },
    { ...commands[5], argv: ['--wrap-width', '80'] },
    { ...commands[5], argv: ['--numeric-input'] },
    { ...commands[5], argv: ['--plain'] },
    { ...commands[5], argv: ['--manual-reveal-ms', '2500'] },
    { ...commands[5], argv: ['--bogus'] },
    { ...commands[5], argv: ['stray'] },
    {
      ...commands[5],
      argv: ['--script', 'simplified', '--script', 'simplified'],
    },
  ]
  const rows = [
    ...bad.map((argv) => ({ ...commands[1], argv })),
    ...refusedElsewhere,
  ].map((row) => ({ ...row, shown: JSON.stringify(row.argv) }))

  it.each(rows)('$name $shown', async ({ run, usage, argv }) => {
    await expectEnding(run, argv, tty(), line(usage))
  })
})

describe('hexagram-history: the maintenance options and what applies to them', () => {
  const accepted = [
    { argv: ['--export', 'out.pdf'], target: 'out.pdf' },
    { argv: ['--export=-out.typ'], target: '-out.typ' },
    {
      argv: ['--export', 'out.pdf', '--filter', 'harvest'],
      target: 'out.pdf',
    },
    {
      argv: [
        '--export',
        'out.pdf',
        '--script',
        'simplified',
        '--translation',
        'legge-1882',
        '--commentary',
        'daxiang',
        '--yilin',
      ],
      target: 'out.pdf',
    },
  ] as const

  it.each(accepted.map((row) => ({ ...row, shown: row.argv.join(' ') })))(
    'runs $shown to the Journal that cannot be read',
    async ({ argv, target }) => {
      await expectExportEnding(argv, target, tty())
    },
  )

  const imports = [
    {
      argv: ['--import-legacy', '--division-method', 'physical'],
      expected: importSummary(0, 0),
    },
    {
      argv: ['--import-legacy', '--division-method', 'virtual'],
      expected: importSummary(0, 0),
    },
    {
      argv: ['--import-legacy', '--division-method', 'automatic'],
      expected: importSummary(0, 0),
    },
    {
      argv: ['--import-legacy', 'a.txt', '--division-method', 'virtual'],
      expected: cannotBeRead('a.txt') + importSummary(1, 1),
    },
    {
      argv: [
        '--import-legacy',
        'old/a.txt',
        'old-folder',
        '--division-method',
        'automatic',
      ],
      expected:
        cannotBeRead('old/a.txt') +
        cannotBeRead('old-folder') +
        importSummary(2, 2),
    },
    {
      argv: ['--division-method', 'physical', '--import-legacy'],
      expected: importSummary(0, 0),
    },
    {
      argv: [
        '--import-legacy',
        'a.txt',
        'b.txt',
        '--division-method',
        'physical',
      ],
      expected:
        cannotBeRead('a.txt') + cannotBeRead('b.txt') + importSummary(2, 2),
    },
    {
      argv: ['--division-method', 'physical', '--import-legacy', 'a.txt'],
      expected: cannotBeRead('a.txt') + importSummary(1, 1),
    },
    {
      argv: ['--import-legacy', './-old.txt', '--division-method', 'physical'],
      expected: cannotBeRead('./-old.txt') + importSummary(1, 1),
    },
    {
      argv: ['--', '--import-legacy', '--division-method', 'physical', '--'],
      expected: importSummary(0, 0),
    },
  ] as const

  it.each(imports.map((row) => ({ ...row, shown: row.argv.join(' ') })))(
    'runs $shown to its import report',
    async ({ argv, expected }) => {
      await expectImportEnding(argv, tty(), expected)
    },
  )

  it('runs --export-journal bundle.json to the Journal that cannot be read', async () => {
    await expectExportJournalEnding(tty())
  })

  it('runs --rerender-bodies to the Journal that cannot be written', async () => {
    await expectRerenderBodiesEnding(tty())
  })

  it('runs --merge-journal <a missing file> to the file that cannot be read', async () => {
    await expectMergeJournalEnding(tty())
  })

  const refused: readonly (readonly string[])[] = [
    ['--import-legacy'],
    ['--import-legacy', 'a.txt'],
    ['a.txt', '--import-legacy', '--division-method', 'physical'],
    ['--import-legacy', 'a.txt', '--division-method', 'physical', 'b.txt'],
    ['--import-legacy', '--division-method', 'physical', 'a.txt'],
    ['--import-legacy', '-old.txt', '--division-method', 'physical'],
    ['--import-legacy', '--division-method', 'manual'],
    ['--import-legacy', '--division-method', 'Physical'],
    ['--import-legacy', '--division-method'],
    [
      '--import-legacy',
      '--division-method',
      'physical',
      '--division-method',
      'virtual',
    ],
    ['--division-method', 'physical'],
    ['--division-method', 'physical', '--rerender-bodies'],
    ['--filter', 'harvest'],
    ['--filter', 'harvest', '--rerender-bodies'],
    ['--export', 'out.pdf', '--filter', 'a', '--filter', 'b'],
    ['--export', 'a.pdf', '--export', 'b.pdf'],
    ['--export'],
    ['--export-journal'],
    ['--merge-journal'],
    ['--export', '--filter', 'x'],
    ['--export', '--filter'],
    ['--export', '-'],
    ['--merge-journal', '--export-journal', 'b.json'],
    ['--merge-journal', '--export-journal'],
    ['--export', ''],
    ['--export='],
    ['--export', 'out.pdf', '--filter', ''],
    ['--export', 'out.pdf', '--filter='],
    ['--export-journal', ''],
    ['--export-journal='],
    ['--merge-journal', ''],
    ['--merge-journal='],
    ['--rerender-bodies', '--rerender-bodies'],
    ['--rerender-bodies', 'stray'],
    ['--export', 'out.pdf', 'stray'],
    ['--export-journal', 'bundle.json', 'stray'],
    [
      '--import-legacy',
      '--division-method',
      'physical',
      '--script',
      'simplified',
    ],
    ['--import-legacy', '--division-method', 'physical', '--yilin'],
    ['--rerender-bodies', '--translation', 'x'],
    ['--rerender-bodies', '--yilin'],
    ['--export-journal', 'bundle.json', '--commentary', 'x'],
    ['--export-journal', 'bundle.json', '--script', 'traditional'],
    ['--merge-journal', 'bundle.json', '--yilin'],
    ['--merge-journal', 'bundle.json', '--translation', 'x'],
    ['--rerender-bodies', '--export-journal', 'bundle.json'],
    ['--import-legacy', '--division-method', 'physical', '--rerender-bodies'],
    ['--export', 'out.pdf', '--merge-journal', 'bundle.json'],
    ['--export-journal', 'a.json', '--merge-journal', 'b.json'],
    ['--import-legacy', '--division-method', 'virtual', '--export', 'out.pdf'],
  ]

  it.each(refused.map((argv) => ({ argv, shown: JSON.stringify(argv) })))(
    'refuses $shown with the usage line',
    async ({ argv }) => {
      await expectEnding(
        historyCommand.run,
        argv,
        tty(),
        line(historyCommand.usage),
      )
    },
  )
})
