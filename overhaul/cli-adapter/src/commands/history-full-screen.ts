import { consultationReadoutFor } from '@hexagram/application/consultation-readout'
import type { Consultation } from '@hexagram/consultation-journal/consultation'
import type { Hexagram } from '@hexagram/oracle/hexagram'
import { resolve } from '@hexagram/oracle/resolution'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'
import { createElement } from 'react'

import {
  CatalogueFailureError,
  namingCatalogueFailure,
} from '#src/commands/catalogue-failure.js'
import type { CommandIo, CommandPorts } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import {
  endingWith,
  failureLine,
  interruptedBy,
  stepsWatcher,
  type RunEnding,
} from '#src/commands/journal-run-endings.js'
import {
  JournalFailureError,
  useCases,
} from '#src/commands/maintenance-runs.js'
import { keptFile } from '#src/commands/plain-casting.js'
import { namingRandomSourceFailure } from '#src/commands/random-source-failure.js'
import { recordSteps } from '#src/commands/record-steps.js'
import {
  failureCaughtMeanwhile,
  hearingTheScreen,
} from '#src/commands/screen-gone.js'
import { watchingStreams } from '#src/commands/watching-streams.js'
import { inkSections } from '#src/readout/ink-sections.js'
import { paletteFor } from '#src/readout/palette.js'
import { JournalBrowser } from '#src/viewer/journal-browser.js'
import type { ConsultationRow, JournalSteps } from '#src/viewer/journal-flow.js'
import type { RowHexagram } from '#src/viewer/journal-wording.js'
import type { EscapeTo } from '#src/viewer/viewer-wording.js'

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
 * - the screen goes by itself, or fails as it is drawn, before or after
 *   a stream's ending: a deletion or keep already running completes
 *   first, but a Recorded Consultation's Readout still being built is
 *   never kept; the kept lines, the stream's line, if any, then
 *   `hexagram-history: the screen failed`, exit 1;
 * - an error that is no port's failure: the kept lines, then it is thrown,
 *   the first one met, unless the screen went, by itself or failing as it
 *   was drawn, before it.
 *
 * A failed deletion or keep is not an ending: it stays on screen to be
 * tried again, a Recorded Consultation's keep by `r`, with a new
 * Consultation Id each time.
 */

/**
 * `hexagram-history` full-screen: list, the screens, then their ending.
 * `escapeTo` is where `Escape` on the list goes as its key line says:
 * `quit` when not given, as the command's own run has it; Home passes
 * `Home` (CLI manual, section 6.2).
 */
export async function historyFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  mode: 'full-screen' | 'full-screen, no colour, typed input',
  options: { readonly escapeTo?: EscapeTo } = {},
): Promise<FullScreenOutcome> {
  const colour = mode === 'full-screen'
  const watched = stepsWatcher(command, paletteFor(colour))
  const unwatched = journalSteps(ports, preference, colour)
  const steps: JournalSteps = {
    ...unwatched,
    ...watched.recording(unwatched),
    remove: watched.removing(unwatched.remove),
  }
  const listed = await steps.list()
  if (listed.outcome === 'failed') {
    io.stderr.write(`${failureLine(command, listed)}\n`)
    return { exitCode: 1, interrupted: false }
  }
  // The first ending wins: the screens' own, a stream's, or the screen
  // gone by itself.
  let settle: ((ending: RunEnding) => void) | undefined
  const ended = new Promise<RunEnding>((settled) => {
    settle = settled
  })
  const streams = watchingStreams(io, command, (line) => {
    settle?.({ by: 'stream', line })
  })
  const screen = hearingTheScreen(() => {
    watched.screenGone()
    settle?.({ by: 'gone' })
  })
  try {
    const mounted = io.mountFullScreen(
      {
        mode,
        viewer: createElement(JournalBrowser, {
          listing: listed.listing,
          steps,
          colour,
          wrapWidth: readoutWrapWidth,
          escapeTo: options.escapeTo,
          signals: io.signals,
          onRecordDiscarded: () => {
            watched.discarded()
          },
          onEnd: (ending) => {
            watched.stop()
            // The screens failing as they are drawn is the screen gone.
            if (ending.ending === 'screen failed') screen.goneByItself()
            else settle?.({ by: 'screens', ending })
          },
        }),
      },
      screen.goneByItself,
    )
    const ending = await ended
    // A deletion or a keep already running is never cut short by a
    // stream's ending or the screen going, nor, after a stream's ending, a
    // Readout being built for a Record; once the screen has gone, no keep
    // starts. Opening and listing only read, so nothing else is waited for.
    if (ending.by !== 'screens') await watched.idle()
    if (ending.by === 'stream') await failureCaughtMeanwhile()
    screen.takenDown()
    await mounted.unmount()
    return {
      exitCode: endingWith(
        io,
        command,
        { ending, screenGone: screen.hasGone() },
        watched.record(),
      ),
      interrupted: interruptedBy(ending),
    }
  } finally {
    streams.release()
  }
}

const command = 'hexagram-history'

/** The Readout's wrap width; the Readout screen caps it to the terminal's. */
const readoutWrapWidth = 120

/**
 * The screens' steps over the ports, through the composition root: the
 * listing through use case 4 with an empty filter, each row's Received
 * Sequence Number and first name through use case 8; opening through use
 * case 5, then the Readout through use case 3 and the Catalogue,
 * `consultationReadoutFor`, and the file by the Store's file name in the
 * Journal's folder, `keptFile`; deleting through use case 6; recording,
 * `recordSteps`; the offset from one Clock read. Each
 * port's failure is named as `JournalFailure` has it; a Store failure on a
 * write is `not deleted` or `not kept`.
 */
export function journalSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): JournalSteps {
  const scriptureCatalogue = namingCatalogueFailure(ports.scriptureCatalogue)
  const cli = useCases({
    ...ports,
    scriptureCatalogue,
    randomSource: namingRandomSourceFailure(ports.randomSource),
  })
  const named = async (hexagram: Hexagram): Promise<RowHexagram> => {
    const receivedSequenceNumber =
      await cli.lookUpReceivedSequenceNumber(hexagram)
    const [first] = await cli.lookUpHexagramNames(hexagram, preference)
    return { receivedSequenceNumber, name: first?.name ?? '' }
  }
  const rowOf = async (
    consultation: Consultation,
  ): Promise<ConsultationRow> => {
    const resolution = resolve(consultation.transformation)
    const standing = await named(resolution.standing.hexagram)
    return {
      consultation,
      standing,
      emerging:
        resolution.movingLines.length === 0
          ? undefined
          : await named(resolution.emerging.hexagram),
      file: keptFile(ports, consultation),
    }
  }
  const readFailure = (error: unknown) => {
    if (error instanceof JournalFailureError)
      return { outcome: 'failed', failure: 'journal read' } as const
    if (error instanceof CatalogueFailureError)
      return { outcome: 'failed', failure: 'catalogue' } as const
    throw error
  }
  return {
    list: async () => {
      try {
        const { consultations, unreadable } = await cli.browseConsultations('')
        // One row at a time, so the first Catalogue failure stops every
        // later lookup.
        const rows: ConsultationRow[] = []
        for (const consultation of consultations)
          rows.push(await rowOf(consultation))
        return { outcome: 'listed', listing: { rows, unreadable } }
      } catch (error) {
        return readFailure(error)
      }
    },
    open: async (id) => {
      try {
        const consultation = await cli.openConsultation(id)
        if (consultation === undefined) return { outcome: 'gone' }
        const readout = await consultationReadoutFor(
          { scriptureCatalogue },
          consultation,
          preference,
        )
        return {
          outcome: 'opened',
          consultation,
          sections: inkSections(readout, { colour }),
          file: keptFile(ports, consultation),
        }
      } catch (error) {
        return readFailure(error)
      }
    },
    remove: async (id) => {
      try {
        await cli.deleteConsultation(id)
      } catch (error) {
        // Use case 6 reads only the Clock besides the Store, whose own
        // failures are named, so any other failure is the Clock's.
        return error instanceof JournalFailureError
          ? { outcome: 'not deleted' }
          : { outcome: 'failed', failure: 'clock' }
      }
      return { outcome: 'deleted' }
    },
    currentOffset: () => {
      try {
        return { outcome: 'read', offset: ports.clock.now().offset }
      } catch {
        return { outcome: 'failed', failure: 'clock' }
      }
    },
    ...recordSteps(ports, preference, colour),
  }
}
