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
 * Every Consultation recorded in the run and kept is named once the
 * screen is restored, whatever the ending, by one `consultationKeptLine`.
 * The run writes the lines in the order their events happened: each kept
 * line as its keep settled, a failure's line as the failure was met. A
 * stream's line always comes last: a step the stream's ending lets
 * complete settles after it, but its line goes before the stream's, as
 * in the casting commands. The run learns of each from the steps it
 * watches, so a stream's ending names every Consultation kept.
 *
 * Its endings, each once the screen is restored:
 *
 * - quit, by `Escape` on the list or `Ctrl+C`, confirmed where the form
 *   holds something or a Recorded Consultation's keep failed: the kept
 *   lines, if any, exit 0;
 * - the Journal cannot be read, when listing again or opening: the kept
 *   lines, then `hexagram-history: the Journal cannot be read`, exit 1;
 *   at the start, before anything is drawn or kept, that line alone;
 * - the Catalogue cannot be read, for the rows' names or an opened
 *   Readout: the kept lines, then `hexagram-history: the Scripture
 *   Catalogue cannot be read`, exit 1;
 * - the Catalogue fails while a Recorded Consultation's Readout is built:
 *   it is kept all the same; the earlier kept lines, then the Catalogue
 *   line, then this one's kept line, or the Journal line,
 *   `hexagram-history: the Journal cannot be written`, should its keep
 *   fail; then the stream's line, should a stream have ended meanwhile;
 *   exit 1;
 * - the Clock or the Random Source fails, for a Deletion Record's moment,
 *   the form's opening offset, or a Recorded Consultation's Id: the kept
 *   lines, then its `portFailureLine`, exit 1, nothing more deleted or
 *   kept;
 * - stdin ends or cannot be read, or stdout cannot be written: a Readout
 *   being built for a Record, a deletion or a keep already running
 *   completes first, the Readout's keep with it; the kept lines, the
 *   lines of what completed, each in the order it settled, then the
 *   stream's line; exit 1;
 * - an error that is no port's failure: the kept lines, then it is thrown,
 *   the first one met.
 *
 * A failed deletion or keep is not an ending: it stays on screen to be
 * tried again, a Recorded Consultation's keep by `r`, with a new
 * Consultation Id each time.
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
 * Sequence Number and first name through use case 8; opening through use
 * case 5, then the Readout through use case 3 and the Catalogue,
 * `consultationReadoutFor`, and the file by the Store's file name in the
 * Journal's folder, `keptFile`; deleting through use case 6; a Record's
 * Readout from the form's fields through use case 3 and the Catalogue,
 * before anything is kept; keeping it through use case 2 as built, a new
 * Consultation Id at each call; the offset from one Clock read. Each
 * port's failure is named as `JournalFailure` has it; a Store failure on a
 * write is `not deleted` or `not kept`.
 */
export function journalSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): JournalSteps {
  throw new Error('not built', { cause: { ports, preference, colour } })
}
