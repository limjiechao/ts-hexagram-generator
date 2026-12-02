import process from 'node:process'

import { run } from '#src/commands/hexagram-playground.js'
import { stoppedUnexpectedly } from '#src/commands/stopped-unexpectedly.js'
import { processIo, processPorts } from '#src/process-adapters.js'

process.exitCode = await stoppedUnexpectedly(
  'hexagram-playground',
  run(process.argv.slice(2), processIo(process), processPorts(process)),
  process,
)
