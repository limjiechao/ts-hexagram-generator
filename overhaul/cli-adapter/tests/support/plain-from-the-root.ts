import path from 'node:path'
import process from 'node:process'

import type { Clock } from '@hexagram/application/clock'
import type { ConsultationStore } from '@hexagram/application/consultation-store'
import type { RandomSource } from '@hexagram/application/random-source'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { Consultation } from '@hexagram/consultation-journal/consultation'
import type { Moment } from '@hexagram/consultation-journal/divined-at'

import type { Command, CommandPorts } from '#src/commands/entry-point.js'
import { run as interactiveRun } from '#src/commands/hexagram-interactive.js'
import { run as randomRun } from '#src/commands/hexagram-random.js'
import { processIo } from '#src/process-adapters.js'

import { allMoving } from './all-moving-cast.js'
import { idDraws } from './plain-casting-ports.js'
import { untouchedPorts } from './untouched-ports.js'
import { allDraws, xZhiX } from './x-zhi-x-cast.js'

// Run as its own process by `root-script-full-screen.test.ts`, as
// `first-frame-from-the-root.ts` is, for the plain path: stdout and stdin
// stay the pipes they are, so the casting command named by the first
// argument takes its plain mode and reads the Query (and the Picks) from
// stdin. The Clock reads the Readout fixture's Divined At and the Random
// Source gives its draws in turn; the Store keeps in memory, so no Journal
// folder is read or written. The run's exit code is written last on
// stdout.

interface Cast {
  readonly command: Command
  readonly moment: Moment
  readonly draws: readonly number[]
}

const casts: Readonly<Record<string, Cast>> = {
  'hexagram-random': {
    command: randomRun,
    moment: xZhiX.divinedAt,
    draws: allDraws,
  },
  'hexagram-interactive': {
    command: interactiveRun,
    moment: allMoving.divinedAt,
    draws: idDraws,
  },
}

const name = process.argv[2] ?? ''
const cast = casts[name]
if (cast === undefined) throw new Error(`no plain casting command ${name}`)

let drawn = 0
const randomSource: RandomSource = {
  integerBelow: (bound) => {
    const draw = cast.draws[drawn]
    drawn += 1
    if (draw === undefined) throw new Error('the invented entropy ran dry')
    if (draw >= bound) throw new Error(`draw ${draw} is not below ${bound}`)
    return draw
  },
}
const clock: Clock = { now: () => cast.moment }

const kept: Consultation[] = []
const refused = (): never => {
  throw new Error('the plain run used the Store for more than its keep')
}
const consultationStore: ConsultationStore = {
  keep: (consultation) => {
    kept.push(consultation)
    return Promise.resolve()
  },
  list: refused,
  get: refused,
  remove: refused,
  deletionRecords: refused,
}

const untouched = untouchedPorts([], {
  scriptureCatalogue: bundledScriptureCatalogue,
  clock,
  randomSource,
})
// Field by field: spreading `untouched` would read its Journal folder.
const ports: CommandPorts = {
  scriptureCatalogue: untouched.scriptureCatalogue,
  randomSource: untouched.randomSource,
  clock: untouched.clock,
  consultationStore,
  // Named only, in the kept line: the Store keeps in memory.
  journalFolder: path.join(import.meta.dirname, 'no-journal'),
  moveToLegacy: untouched.moveToLegacy,
  rerenderBodies: untouched.rerenderBodies,
  compilePdf: untouched.compilePdf,
}
const exitCode = await cast.command([], processIo(process), ports)
process.stdout.write(`\nexit ${String(exitCode)}\n`)
