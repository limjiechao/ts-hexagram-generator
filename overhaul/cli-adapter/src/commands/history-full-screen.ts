import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type { JournalSteps } from '#src/viewer/journal-flow.js'

/*
 * `hexagram-history` full-screen (CLI manual, sections 6.1, 6.7 and 6.8):
 * the run lists the Journal, then mounts the browse screens over that
 * listing, waits for them to end, takes them down, and writes their line,
 * if any, to stderr below the restored screen.
 *
 * `hexagram-history`'s `run` calls it once the options parse with no
 * maintenance option, the Reading Preference is checked against the
 * Catalogue, and the terminal table chooses `full-screen` or `full-screen,
 * no colour, typed input`. The maintenance options run as they do today,
 * unchanged.
 *
 * The Journal is listed, and each row's Hexagrams named, before anything
 * is drawn, so a Journal or Catalogue that cannot be read ends the run
 * with its one line and no screen at all.
 *
 * Its endings, each once the screen is restored:
 *
 * - quit, by `Escape` on the list or `Ctrl+C`, confirmed where the form
 *   holds something: nothing written, exit 0;
 * - the Journal cannot be read, at the start or when listing again or
 *   opening: `hexagram-history: the Journal cannot be read`, exit 1;
 * - the Catalogue cannot be read, for the rows' names or a Readout:
 *   `hexagram-history: the Scripture Catalogue cannot be read`, exit 1;
 * - the Clock or the Random Source fails, for a Deletion Record's moment,
 *   the form's opening offset, or a Recorded Consultation's Id: its
 *   `portFailureLine`, exit 1, nothing deleted or kept;
 * - stdin ends or cannot be read, or stdout cannot be written: a deletion
 *   or keep already running completes first; then the stream's line,
 *   exit 1;
 * - an error that is no port's failure: thrown, once the screen is
 *   restored, the first one met.
 *
 * A failed deletion or keep is not an ending: it stays on screen to be
 * tried again.
 */

/** `hexagram-history` full-screen: list, the screens, then their ending. */
export function historyFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  mode: 'full-screen' | 'full-screen, no colour, typed input',
): Promise<ExitCode> {
  throw new Error('not built', { cause: { io, ports, preference, mode } })
}

/**
 * The screens' steps over the ports, through the composition root: the
 * listing through use case 4 with an empty filter, each row's Received
 * Sequence Numbers and first names through use case 8; opening through
 * use case 5, then the Readout through use case 3 and the Catalogue,
 * `consultationReadoutFor`, and the file by the Store's file name in the
 * Journal's folder, `keptFile`; deleting through use case 6; recording
 * through use case 2; the offset from one Clock read. Each port's failure
 * is named as `JournalFailure` has it; a Store failure on a write is `not
 * deleted` or `not kept`.
 */
export function journalSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): JournalSteps {
  throw new Error('not built', { cause: { ports, preference, colour } })
}
