import path from 'node:path'
import process from 'node:process'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'

import type { Command, CommandPorts } from '#src/commands/entry-point.js'
import { run as historyRun } from '#src/commands/hexagram-history.js'
import { run as interactiveRun } from '#src/commands/hexagram-interactive.js'
import { run as manualRun } from '#src/commands/hexagram-manual.js'
import { run as playgroundRun } from '#src/commands/hexagram-playground.js'
import { run as randomRun } from '#src/commands/hexagram-random.js'
import { run as homeRun } from '#src/commands/hexagram.js'
import { processIo } from '#src/process-adapters.js'

import { emptyJournalStore } from './empty-journal.js'
import { untouchedPorts } from './untouched-ports.js'

// Run as its own process by `root-script-full-screen.test.ts`, never by
// vitest, which compiles a `.tsx` its own way. The command named by the
// first argument runs on the process's own io, its full-screen drawn by
// Ink's `render` as a bin's is; only the process's pipes are dressed as a
// terminal 120 columns by 40 rows. Once Ink binds the screen's key handler
// and sets raw mode, a SIGINT quits it, and the run's exit code is
// written on stdout, then every port use as a JSON list, so the test can
// see the first screen touched no port but the empty Journal's listing.
// Should the screen go without the run hearing, nothing keeps the process
// alive: Node ends it with exit 13. The Catalogue alone is real, the
// bundled one, read-only and unrecorded; every other port is a stand-in,
// the Journal an empty one.

const commands: Readonly<Record<string, Command>> = {
  hexagram: homeRun,
  'hexagram-history': historyRun,
  'hexagram-random': randomRun,
  'hexagram-interactive': interactiveRun,
  'hexagram-manual': manualRun,
  'hexagram-playground': playgroundRun,
}

const name = process.argv[2] ?? ''
const command = commands[name]
if (command === undefined) throw new Error(`no command ${name}`)

for (const output of [process.stdout, process.stderr])
  Object.assign(output, { isTTY: true, columns: 120, rows: 40 })
Object.assign(process.stdin, {
  isTTY: true,
  setRawMode: (mode: boolean) => {
    if (mode)
      setImmediate(() => {
        process.emit('SIGINT', 'SIGINT')
      })
    return process.stdin
  },
})

const touched: string[] = []
const untouched = untouchedPorts(touched, {
  scriptureCatalogue: bundledScriptureCatalogue,
})
const ports: CommandPorts = {
  scriptureCatalogue: untouched.scriptureCatalogue,
  randomSource: untouched.randomSource,
  clock: untouched.clock,
  consultationStore: emptyJournalStore(touched),
  // Named only: the Store is the empty Journal, so no file is read there.
  journalFolder: path.join(import.meta.dirname, 'no-journal'),
  moveToLegacy: untouched.moveToLegacy,
  rerenderBodies: untouched.rerenderBodies,
  compilePdf: untouched.compilePdf,
}
const exitCode = await command([], processIo(process), ports)
process.stdout.write(`\nexit ${String(exitCode)}\n`)
process.stdout.write(`${JSON.stringify(touched)}\n`)
