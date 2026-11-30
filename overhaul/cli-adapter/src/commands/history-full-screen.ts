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
import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  JournalFailureError,
  useCases,
} from '#src/commands/maintenance-runs.js'
import { portFailureLine } from '#src/commands/plain-casting-wording.js'
import { keptFile } from '#src/commands/plain-casting.js'
import { watchingStreams } from '#src/commands/watching-streams.js'
import { inkSections } from '#src/readout/ink-sections.js'
import { JournalBrowser } from '#src/viewer/journal-browser.js'
import type {
  ConsultationRow,
  JournalEnding,
  JournalFailure,
  JournalSteps,
} from '#src/viewer/journal-flow.js'
import type { RowHexagram } from '#src/viewer/journal-wording.js'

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
export async function historyFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  mode: 'full-screen' | 'full-screen, no colour, typed input',
): Promise<ExitCode> {
  const colour = mode === 'full-screen'
  const watched = watchingDeletion(journalSteps(ports, preference, colour))
  const { steps } = watched
  const listed = await steps.list()
  if (listed.outcome === 'failed') {
    io.stderr.write(`${failureLine(listed)}\n`)
    return 1
  }
  // The first ending wins: the screens' own, or a stream's.
  let settle: ((ending: RunEnding) => void) | undefined
  const ended = new Promise<RunEnding>((settled) => {
    settle = settled
  })
  const streams = watchingStreams(io, command, (line) => {
    settle?.({ by: 'stream', line })
  })
  try {
    const mounted = io.mountFullScreen({
      mode,
      viewer: createElement(JournalBrowser, {
        listing: listed.listing,
        steps,
        colour,
        wrapWidth: readoutWrapWidth,
        signals: io.signals,
        onEnd: (ending) => {
          settle?.({ by: 'screens', ending })
        },
      }),
    })
    const ending = await ended
    // A deletion already running is never cut short by a stream's ending;
    // opening only reads, so nothing else is waited for.
    const deletion = ending.by === 'stream' ? await watched.settled() : 'none'
    await mounted.unmount()
    return endingWith(io, ending, deletion)
  } finally {
    streams.release()
  }
}

const command = 'hexagram-history'

/** The Readout's wrap width; the Readout screen caps it to the terminal's. */
const readoutWrapWidth = 120

/** How the run ended: as the screens ended, or by a stream's line. */
type RunEnding =
  | { readonly by: 'screens'; readonly ending: JournalEnding }
  | { readonly by: 'stream'; readonly line: string }

/**
 * Writes the ending's line, if any, to stderr, below the restored screen,
 * and gives its exit code; an error that is no port's failure is thrown.
 */
function endingWith(
  io: CommandIo,
  ending: RunEnding,
  deletion: DeletionSettled,
): ExitCode {
  if (ending.by === 'stream') {
    // The deletion's line, should it have failed, came first.
    if (deletion !== 'none' && 'failure' in deletion)
      io.stderr.write(`${failureLine(deletion)}\n`)
    io.stderr.write(`${ending.line}\n`)
    if (deletion !== 'none' && 'error' in deletion) throw deletion.error
    return 1
  }
  const { ending: screens } = ending
  switch (screens.ending) {
    case 'quit':
      return 0
    case 'failed':
      io.stderr.write(`${failureLine(screens)}\n`)
      return 1
    case 'threw':
      throw screens.error
  }
}

/** How a deletion that ran settled: a port's failure, an error, or neither. */
type DeletionSettled =
  | 'none'
  | JournalFailure
  | { readonly error: unknown }
  | { readonly outcome: 'deleted' | 'not deleted' }

/**
 * The steps with the deletion watched, so a stream's ending can wait for
 * one already running and learn how it settled.
 */
function watchingDeletion(steps: JournalSteps): {
  readonly steps: JournalSteps
  readonly settled: () => Promise<DeletionSettled>
} {
  let running: Promise<DeletionSettled> = Promise.resolve('none')
  return {
    steps: {
      ...steps,
      remove: (id) => {
        const removing = steps.remove(id)
        running = removing.then(
          (removed): DeletionSettled => removed,
          (error: unknown): DeletionSettled => ({ error }),
        )
        return removing
      },
    },
    settled: () => running,
  }
}

/** The one line a port's failure that ends the run writes. */
function failureLine(failed: JournalFailure): string {
  switch (failed.failure) {
    case 'journal read':
      return journalFailureLine(command, 'read')
    case 'catalogue':
      return portFailureLine(command, 'the Scripture Catalogue cannot be read')
    case 'clock':
      return portFailureLine(command, 'the Clock cannot be read')
    case 'random source':
      return portFailureLine(command, 'the Random Source failed')
  }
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
  const scriptureCatalogue = namingCatalogueFailure(ports.scriptureCatalogue)
  const cli = useCases({ ...ports, scriptureCatalogue })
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
  // The Record form is not built yet; the screens never ask for its steps.
  const unbuilt = (step: string) => (): never => {
    throw new Error('not built', { cause: { step } })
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
    currentOffset: unbuilt('offset'),
    recordReadout: unbuilt('Readout'),
    record: unbuilt('record'),
  }
}
