import { writeSync } from 'node:fs'

import type { ExitCode } from '#src/commands/entry-point.js'

/**
 * The net each bin wraps its run in (CLI manual, section 6.1): it resolves
 * as `running` does. Only should the process end with the run still
 * pending, nothing left to wait on before it reached an ending, does it
 * write `<command>: stopped unexpectedly` to stderr and exit 1, never 13.
 *
 * A full-screen run whose loop drains is never the net's: as the loop
 * drains, Ink closes the screen on its own, which is that run's ending
 * (`<command>: the screen failed`), and the run settling then removes the
 * net's listeners before the process can end. A process forced to exit
 * while a screen is up, by `process.exit` or an error thrown outside the
 * run, is beyond the net: its line may then land on that screen.
 */
export async function stoppedUnexpectedly(
  command: string,
  running: Promise<ExitCode>,
  process: NodeJS.Process,
): Promise<ExitCode> {
  // As the loop first drains: exit 1 should the process end now, never
  // the 13 Node gives a top-level wait left unsettled. A run that settles
  // after all has the bin set its own exit code over it.
  const draining = (): void => {
    process.exitCode = 1
  }
  // Written synchronously, as nothing asynchronous runs once the process
  // is exiting.
  const ending = (): void => {
    writeSync(process.stderr.fd, `${command}: stopped unexpectedly\n`)
    process.exitCode = 1
  }
  process.once('beforeExit', draining)
  process.once('exit', ending)
  try {
    return await running
  } finally {
    process.off('beforeExit', draining)
    process.off('exit', ending)
  }
}
