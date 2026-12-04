import type { UtcOffset } from '@hexagram/consultation-journal/divined-at'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'
import { createElement } from 'react'

import type { CommandIo, CommandPorts } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import {
  endingWith,
  interruptedBy,
  stepsWatcher,
  type RunEnding,
} from '#src/commands/journal-run-endings.js'
import { portFailureLine } from '#src/commands/plain-casting-wording.js'
import { recordSteps } from '#src/commands/record-steps.js'
import {
  failureCaughtMeanwhile,
  hearingTheScreen,
} from '#src/commands/screen-gone.js'
import { watchingStreams } from '#src/commands/watching-streams.js'
import { paletteFor } from '#src/readout/palette.js'
import { Recording } from '#src/viewer/recording.js'
import type { EscapeTo } from '#src/viewer/viewer-wording.js'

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
 * - the screen goes by itself, or fails as it is drawn, before or after
 *   a stream's ending: a keep already running completes first, but a
 *   Readout still being built is never kept; the kept line and the
 *   stream's line, if any, then `hexagram: the screen failed`, exit 1;
 * - an error that is no port's failure: thrown, the first one met, unless
 *   the screen went, by itself or failing as it was drawn, before it.
 *
 * Its lines name `hexagram-history`'s screens' failures as that command's
 * do, with `hexagram` in place of the command's name.
 */

/**
 * Record a Consultation, full-screen, from Home: the form, its Readout and
 * keep, then the ending. `escapeTo` is where `Escape` goes as its screens
 * say: Home passes `Home`; when not given, they say what the form the
 * Journal reaches by `r` says (CLI manual, sections 6.2 and 6.8).
 */
export async function recordFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  mode: 'full-screen' | 'full-screen, no colour, typed input',
  options: { readonly escapeTo?: EscapeTo } = {},
): Promise<FullScreenOutcome> {
  let offset: UtcOffset
  try {
    offset = ports.clock.now().offset
  } catch {
    io.stderr.write(`${portFailureLine(command, 'the Clock cannot be read')}\n`)
    return { exitCode: 1, interrupted: false }
  }
  const colour = mode === 'full-screen'
  const watched = stepsWatcher(command, paletteFor(colour))
  const steps = watched.recording(recordSteps(ports, preference, colour))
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
        viewer: createElement(Recording, {
          offset,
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
    // A keep already running is never cut short by a stream's ending or
    // the screen going, nor, after a stream's ending, a Readout being
    // built; once the screen has gone, no keep starts.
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

const command = 'hexagram'

/** The Readout's wrap width; the Readout screen caps it to the terminal's. */
const readoutWrapWidth = 120
