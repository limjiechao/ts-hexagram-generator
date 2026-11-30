import type { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import type {
  Command,
  CommandIo,
  CommandOutput,
} from '#src/commands/entry-point.js'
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

import { noFullScreen } from '../support/no-full-screen.js'
import { scriptedTerminal, stdinEnds } from '../support/scripted-terminal.js'
import { untouchedPorts } from '../support/untouched-ports.js'

// The cutover (CLI manual, section 2): each of the six root scripts runs
// the new CLI's bin for its command. First the root `package.json` is
// read for each script's exact command. Then each script's file is
// spawned as the script runs it, a real process from the repository root
// with stdout a pipe, under `CI`, its stdin a pipe ended at once: the four
// commands with no plain mode refuse the terminal, and the two with one
// end without a Query. A bad option gives each command's usage line,
// which the legacy app never prints, since it ignores bad options.
//
// A spawned bin uses this checkout's own Journal, so no row may reach a
// keep or a Journal: each ends before a Query could arrive, and a guard
// runs the same rows in process over ports that fail if touched. A row
// whose script does not yet name the new bin fails before anything is
// spawned, so no legacy file is ever run.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
)

const line = (text: string): string => `${text}\n`

const names = [
  'hexagram',
  'hexagram-history',
  'hexagram-random',
  'hexagram-interactive',
  'hexagram-manual',
  'hexagram-playground',
] as const

type Name = (typeof names)[number]

/** The root script each command's name should run. */
const expectedScript = (name: Name): string =>
  `tsx --conditions=source overhaul/cli-adapter/src/bin/${name}.ts`

/** The root `package.json`'s script for `name`, as written. */
function rootScript(name: Name): unknown {
  const parsed: unknown = JSON.parse(
    readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'),
  )
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('scripts' in parsed) ||
    typeof parsed.scripts !== 'object' ||
    parsed.scripts === null
  )
    throw new Error('the root package.json has no scripts')
  return Object.entries(parsed.scripts).find(([key]) => key === name)?.[1]
}

/**
 * The file `name`'s root script runs, relative to the repository root:
 * the script's last word, once the script is exactly the cutover's. Any
 * other script fails the row here, before a process is spawned.
 */
function scriptFile(name: Name): string {
  const script = rootScript(name)
  expect(script).toBe(expectedScript(name))
  if (typeof script !== 'string') throw new Error(`no script for ${name}`)
  const file = script.split(' ').at(-1)
  if (file === undefined) throw new Error(`no file in ${script}`)
  return file
}

interface Ended {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
}

/**
 * Runs a script's file as the script does, from the repository root: one
 * node process with tsx as a loader and the `source` condition, under
 * `CI` with `NO_COLOR` and `FORCE_COLOR` removed, its stdin a pipe ended
 * at once and its stdout a pipe, so stdout is no TTY.
 */
function runScriptFile(file: string, argv: readonly string[]): Promise<Ended> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env }
  delete childEnv.NO_COLOR
  delete childEnv.FORCE_COLOR
  delete childEnv.CI
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        '--conditions=source',
        path.join(repositoryRoot, file),
        ...argv,
      ],
      {
        cwd: repositoryRoot,
        env: { ...childEnv, CI: 'true' },
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    )
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => {
      resolve({ stdout, stderr, code })
    })
    child.stdin?.end()
  })
}

const commands: Readonly<
  Record<Name, { readonly run: Command; readonly usage: string }>
> = {
  hexagram: homeCommand,
  'hexagram-history': historyCommand,
  'hexagram-random': randomCommand,
  'hexagram-interactive': interactiveCommand,
  'hexagram-manual': manualCommand,
  'hexagram-playground': playgroundCommand,
}

/** The four commands with no plain mode, which `CI` refuses (CLI manual, section 2). */
const withNoPlainMode: readonly Name[] = [
  'hexagram',
  'hexagram-manual',
  'hexagram-playground',
  'hexagram-history',
]

/**
 * Every spawned row: under `CI`, stdout a pipe and stdin ended at once,
 * each ends with exit 1 and nothing on stdout, before any Query.
 */
const rows: readonly {
  readonly case: string
  readonly name: Name
  readonly argv: readonly string[]
  readonly expected: string
}[] = [
  ...withNoPlainMode.map((name) => ({
    case: `${name} refuses the terminal`,
    name,
    argv: [],
    expected: line(`${name} requires an interactive terminal`),
  })),
  {
    case: 'hexagram-random in plain mode: the Query prompt, then no Query given',
    name: 'hexagram-random',
    argv: [],
    expected: line(queryPrompt) + line(queryNotGivenLine('hexagram-random')),
  },
  {
    case: 'hexagram-interactive in plain mode: the welcome and the Query prompt, then no Query given',
    name: 'hexagram-interactive',
    argv: [],
    expected:
      welcomeText(paletteFor(true)) +
      line(queryPrompt) +
      line(queryNotGivenLine('hexagram-interactive')),
  },
  ...names.map((name) => ({
    case: `${name} --bogus: its usage line`,
    name,
    argv: ['--bogus'],
    expected: line(commands[name].usage),
  })),
]

describe('the root scripts', () => {
  it.each(names)('%s runs the new CLI’s bin from source', (name) => {
    expect(rootScript(name)).toBe(expectedScript(name))
  })
})

describe.concurrent('each root script’s file, spawned from the repository root under CI', () => {
  // No inline timeout: the first spawn pays node's start and tsx's first
  // transpile, which the base timeout is set to contain.
  it.each(rows)('$case', async ({ name, argv, expected }) => {
    const ended = await runScriptFile(scriptFile(name), argv)
    expect(ended.stderr).toBe(expected)
    expect(ended.stdout).toBe('')
    expect(ended.code).toBe(1)
  })
})

// The guard on the rows above: each runs in process, as its bin would,
// over ports that record any use and fail, the Journal folder included. A
// row that reached a keep or a Journal would touch one, so every row must
// end before any port is used.

function fakeOutput(chunks: string[]): CommandOutput {
  return {
    isTTY: false,
    write: (chunk) => {
      chunks.push(chunk)
      return true
    },
    on: () => {},
    off: () => {},
  }
}

describe('no spawned row reaches a port', () => {
  it.each(rows)('$case', async ({ name, argv, expected }) => {
    const stdout: string[] = []
    const stderr: string[] = []
    const touched: string[] = []
    const terminal = scriptedTerminal({ isTTY: false, script: [stdinEnds] }).io
    const io: CommandIo = {
      stdin: terminal.stdin,
      signals: terminal.signals,
      stdout: fakeOutput(stdout),
      stderr: fakeOutput(stderr),
      isTTY: false,
      rows: undefined,
      columns: undefined,
      env: { CI: 'true' },
      mountFullScreen: noFullScreen,
    }
    const exitCode = await commands[name].run(argv, io, untouchedPorts(touched))
    expect(touched).toEqual([])
    expect(stderr.join('')).toBe(expected)
    expect(stdout.join('')).toBe('')
    expect(exitCode).toBe(1)
  })
})
