import process from 'node:process'

import { run } from '#src/commands/hexagram-history.js'
import { stoppedUnexpectedly } from '#src/commands/stopped-unexpectedly.js'
import { processIo, processPorts } from '#src/process-adapters.js'

process.exitCode = await stoppedUnexpectedly(
  'hexagram-history',
  run(process.argv.slice(2), processIo(process), processPorts(process)),
  process,
)
