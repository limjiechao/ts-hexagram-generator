import { writeSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'

import type {
  Command,
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import { run as interactiveRun } from '#src/commands/hexagram-interactive.js'
import { run as manualRun } from '#src/commands/hexagram-manual.js'
import { run as playgroundRun } from '#src/commands/hexagram-playground.js'
import { run as randomRun } from '#src/commands/hexagram-random.js'
import { stoppedUnexpectedly } from '#src/commands/stopped-unexpectedly.js'
import { processIo } from '#src/process-adapters.js'

import { ctrlC, scriptedTerminal } from './scripted-terminal.js'
import { untouchedPorts } from './untouched-ports.js'

// Run as its own process by `stopped-unexpectedly.test.ts`, never by
// vitest. The command named by the second argument is wired as its bin
// wires it, `process.exitCode = await stoppedUnexpectedly(name, run(…),
// process)`, and is brought to a loop with nothing left to wait on in the
// way the first argument says:
//
// - `plain-drains`: the plain mode of a casting command, `--plain`, whose
//   Query read never settles: stdin is a stand-in that gives nothing and
//   holds no handle, so the run waits on nothing that can wake it.
// - `plain-quits`: the same, but a Ctrl+C reaches the run at the Query
//   prompt, a normal ending with exit 0; the loop then drains.
// - `screen-drains`: the full-screen run on the process's own io and its
//   real mount, its pipes dressed as a terminal 120 columns by 40 rows;
//   stdin no longer holds the loop once Ink sets raw mode, so the loop
//   drains with the screen up.
// - `pending`: a stand-in run whose promise never settles, for the
//   commands no spawned run may drive this far: a maintenance run reaches
//   a Journal, and Home's banner animation keeps its loop alive.
//
// The run's exit code, once it has one, is written on stdout as
// `exit N`. As the process exits, every port use is written last on
// stdout as a JSON list, whether or not the run settled. The Catalogue is
// the bundled one, read-only and unrecorded; every other port fails if
// touched, and the Journal folder is only named, never made.

const how = process.argv[2] ?? ''
const name = process.argv[3] ?? ''

const fullScreen: Readonly<Record<string, Command>> = {
  'hexagram-random': randomRun,
  'hexagram-interactive': interactiveRun,
  'hexagram-manual': manualRun,
  'hexagram-playground': playgroundRun,
}
const plain: Readonly<Record<string, Command>> = {
  'hexagram-random': randomRun,
  'hexagram-interactive': interactiveRun,
}

const touched: string[] = []
process.on('exit', () => {
  writeSync(1, `${JSON.stringify(touched)}\n`)
})

const untouched = untouchedPorts(touched, {
  scriptureCatalogue: bundledScriptureCatalogue,
})
// Field by field: spreading `untouched` would read its Journal folder.
const ports: CommandPorts = {
  scriptureCatalogue: untouched.scriptureCatalogue,
  randomSource: untouched.randomSource,
  clock: untouched.clock,
  consultationStore: untouched.consultationStore,
  // Named only: no row reaches a keep.
  journalFolder: path.join(import.meta.dirname, 'no-journal'),
  moveToLegacy: untouched.moveToLegacy,
  rerenderBodies: untouched.rerenderBodies,
  compilePdf: untouched.compilePdf,
}

/** The process's own io, with stdin and SIGINT from a scripted terminal. */
function plainIo(interrupted: boolean): CommandIo {
  const terminal = scriptedTerminal({
    isTTY: false,
    script: interrupted ? [ctrlC] : [],
  }).io
  return {
    ...processIo(process),
    stdin: terminal.stdin,
    signals: terminal.signals,
  }
}

/** The process's own io, its pipes dressed as a terminal that never holds the loop. */
function screenIo(): CommandIo {
  for (const output of [process.stdout, process.stderr])
    Object.assign(output, { isTTY: true, columns: 120, rows: 40 })
  Object.assign(process.stdin, {
    isTTY: true,
    // Ink refs stdin just before it sets raw mode; undone here, so the
    // open pipe no longer keeps the process alive.
    setRawMode: (mode: boolean) => {
      if (mode) process.stdin.unref()
      return process.stdin
    },
  })
  return processIo(process)
}

function running(): Promise<ExitCode> {
  switch (how) {
    case 'plain-drains':
    case 'plain-quits': {
      const command = plain[name]
      if (command === undefined) throw new Error(`no plain mode for ${name}`)
      return command(['--plain'], plainIo(how === 'plain-quits'), ports)
    }
    case 'screen-drains': {
      const command = fullScreen[name]
      if (command === undefined) throw new Error(`no full-screen ${name}`)
      return command([], screenIo(), ports)
    }
    case 'pending':
      return new Promise<ExitCode>(() => {})
    default:
      throw new Error(`no way to drain: ${how}`)
  }
}

process.exitCode = await stoppedUnexpectedly(name, running(), process)
process.stdout.write(`\nexit ${String(process.exitCode)}\n`)
