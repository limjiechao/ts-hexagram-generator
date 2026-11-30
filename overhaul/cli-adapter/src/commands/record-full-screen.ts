import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import type { CommandIo, CommandPorts } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'

/*
 * Record a Consultation from Home (CLI manual, sections 6.2 and 6.8): the
 * Record form alone, with no browse list behind it. It is the form
 * `hexagram-history` reaches by `r`, and its Readout and keep, the same
 * knowledge: drafted on the Record stages lifted out of the browse
 * screens' state machine, refactor-only, so the two share one form, one
 * Readout and one keep.
 *
 * The run reads the Clock once for the offset the form opens with, then
 * mounts the form. `Enter` builds the Readout, then keeps it through use
 * case 2, as from `hexagram-history`; a failed keep stays on the Readout
 * and `r` tries again with a new Consultation Id.
 *
 * Where `hexagram-history` goes back to its list, this run ends instead:
 * by `Escape`, so Home's menu comes back, or by `Ctrl+C` or a `SIGINT`,
 * `interrupted`, so Home quits too (CLI manual, section 6.2):
 *
 * - `Escape` on the form, confirmed by `discardRecord` when it holds
 *   anything, or `Ctrl+C` likewise: nothing kept, exit 0;
 * - `Escape` or `Ctrl+C` on the Readout once kept: the kept line, exit 0;
 * - `Escape` or `Ctrl+C` on a Readout whose keep failed, confirmed by
 *   `discardRecorded`: nothing kept, exit 0;
 * - the Clock cannot be read for the opening offset, before anything is
 *   drawn, or the Clock or the Random Source fails for the Consultation
 *   Id: its `portFailureLine`, exit 1;
 * - the Catalogue cannot be read for the Readout: it is kept all the
 *   same, then the Catalogue line and the kept line, or the Journal line,
 *   exit 1;
 * - stdin ends or cannot be read, or stdout cannot be written: a Readout
 *   being built or a keep already running completes first; then the kept
 *   line, if any, and the stream's line, exit 1;
 * - an error that is no port's failure: thrown, the first one met.
 *
 * Its lines name `hexagram-history`'s screens' failures as that command's
 * do, with `hexagram` in place of the command's name.
 */

/** Record a Consultation, full-screen, from Home: the form, its Readout and keep, then the ending. */
export function recordFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  mode: 'full-screen' | 'full-screen, no colour, typed input',
): Promise<FullScreenOutcome> {
  throw new Error('not built', { cause: { io, ports, preference, mode } })
}
