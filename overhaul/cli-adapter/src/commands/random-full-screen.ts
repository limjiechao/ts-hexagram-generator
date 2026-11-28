import { setImmediate } from 'node:timers'

import { consultationReadoutFor } from '@hexagram/application/consultation-readout'
import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import type { CompleteCasting } from '@hexagram/oracle/casting'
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
import { isSet } from '#src/commands/frame.js'
import {
  endingWith,
  watchedSteps,
  watchingStreams,
  type RunEnding,
} from '#src/commands/full-screen-endings.js'
import {
  buildingFailure,
  castAutomatically,
  keptFile,
} from '#src/commands/plain-casting.js'
import {
  namingRandomSourceFailure,
  RandomSourceFailureError,
} from '#src/commands/random-source-failure.js'
import { composeCli } from '#src/composition-root.js'
import { inkSections } from '#src/readout/ink-sections.js'
import { paletteFor } from '#src/readout/palette.js'
import type { AutomaticDivisionSteps } from '#src/viewer/automatic-flow.js'
import { AutomaticViewer } from '#src/viewer/automatic-viewer.js'
import { defaultPace, type PlaybackPace } from '#src/viewer/playback-pace.js'

/*
 * `hexagram-random` full-screen (CLI manual, sections 6.1 and 6.3): the run
 * mounts the Automatic Division Viewer, waits for it to end, takes it down,
 * then writes its lines to stderr, below the restored screen. Before the
 * Query is given no port is touched, the Reading Preference's check
 * against the Catalogue aside, as in plain mode.
 *
 * Its endings, each once the screen is restored:
 *
 * - quit at the Query box, confirmed when a Query was typed: nothing
 *   written, exit 0;
 * - quit once kept: the kept line, naming the file, as plain mode writes
 *   it, since the restored screen no longer shows the footer, exit 0;
 * - quit while the Casting plays back, confirmed: nothing kept, exit 0;
 * - quit once the keep failed, confirmed (a discard): nothing kept,
 *   exit 0;
 * - the Random Source or the Clock fails at the Query's Enter: its line,
 *   exit 1, nothing kept;
 * - the Catalogue fails while the Readout is built: the Consultation is
 *   kept all the same, then the Catalogue line and the kept line, or the
 *   Journal line should the keep fail too, exit 1;
 * - stdin ends or cannot be read, or stdout cannot be written: a keep
 *   that runs, or that a Readout being built owes, completes first; then
 *   the Catalogue line should the Catalogue have failed, the kept line
 *   or, should the last keep have failed, the Journal line, and last the
 *   stream's line, exit 1; nothing else is kept. An error that is no
 *   port's failure, should a step have thrown one or the Viewer have
 *   failed as it was drawn meanwhile, is thrown after them, the first
 *   one met;
 * - an error that is no port's failure: thrown, once the screen is
 *   restored; met while the Readout is built, the Consultation is kept
 *   first, and the kept line, or the Journal line, comes before it.
 *
 * A stderr error is heard and ignored. A resize redraws and ends nothing.
 * Every listener the run adds is removed before it resolves.
 */

/** The options that shape the Viewer, as `hexagram-random` parsed them. */
export interface RandomFullScreenOptions {
  /** The terminal table's mode: typed input when it says so. */
  readonly mode: 'full-screen' | 'full-screen, typed input'
  /** `--wrap-width`, 120 when not given. */
  readonly wrapWidth: number
  /** `--slider-sweep-ms`, `--cast-bounce-ms` and `--cast-reveal-ms`. */
  readonly pace: Omit<PlaybackPace, 'settledHoldMs'>
}

const command = 'hexagram-random'

/** `hexagram-random` full-screen: the Viewer, then its ending. */
export async function randomFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: RandomFullScreenOptions,
): Promise<ExitCode> {
  const colour = !isSet(io.env.NO_COLOR)
  const steps = automaticDivisionSteps(ports, preference, colour)
  const watched = watchedSteps(steps)
  const watchedCasting: AutomaticDivisionSteps = {
    ...watched.steps,
    cast: watched.remembering(steps.cast),
  }
  // The first ending wins: the Viewer's own, or a stream's.
  let settle: ((ending: RunEnding) => void) | undefined
  const ended = new Promise<RunEnding>((resolve) => {
    settle = resolve
  })
  const streams = watchingStreams(io, command, (line) => {
    settle?.({ by: 'stream', line })
  })
  try {
    const mounted = io.mountFullScreen({
      mode: options.mode,
      viewer: createElement(AutomaticViewer, {
        steps: watchedCasting,
        typedInput: options.mode === 'full-screen, typed input',
        colour,
        wrapWidth: options.wrapWidth,
        pace: { ...options.pace, settledHoldMs: defaultPace.settledHoldMs },
        signals: io.signals,
        onEnd: (ending) => {
          // After a stream's ending, a Viewer that failed as it was drawn
          // is remembered as a step's error is, the first one kept.
          if (ending.ending === 'threw') watched.remember(ending.error)
          watched.stop()
          settle?.({ by: 'viewer', ending })
        },
      }),
    })
    const ending = await ended
    // A keep that runs, or that a Readout being built owes, is never cut
    // short by a stream's ending.
    if (ending.by === 'stream') {
      await watched.idle()
      // The Viewer reports a failure it caught meanwhile only as the keep
      // settles, a few promise turns after `idle` resolves. One turn of the
      // event loop is enough because Ink 7.0.3 renders in React's legacy
      // root, where the error boundary's `componentDidCatch` runs
      // synchronously in the commit, so the report is a chain of
      // microtasks, all drained before the next macrotask. Were the report
      // ever delayed by a macrotask, as under concurrent rendering, this
      // wait would no longer be enough.
      await new Promise((resolve) => {
        setImmediate(resolve)
      })
    }
    await mounted.unmount()
    return endingWith(io, command, paletteFor(colour), ending, watched.record())
  } finally {
    streams.release()
  }
}

/**
 * The Viewer's steps over the ports: casting draws through use case 1's
 * steps from the Empty Casting (ADR-0038), as plain mode's Automatic
 * Division does, its Random Source's and Clock's failures named; the
 * Readout goes through use case 3 and the Catalogue, its failures named;
 * the keep through use case 1's keep, naming the file by the Store's file
 * name in the Journal's folder. Ink sections are coloured unless `colour`
 * is false.
 */
export function automaticDivisionSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): AutomaticDivisionSteps {
  // The four driven ports alone: the Journal's folder is read only once
  // a keep names its file, never before the Query is given.
  const cli = composeCli({
    scriptureCatalogue: ports.scriptureCatalogue,
    consultationStore: ports.consultationStore,
    clock: ports.clock,
    randomSource: namingRandomSourceFailure(ports.randomSource),
  })
  const scriptureCatalogue = namingCatalogueFailure(ports.scriptureCatalogue)
  return {
    cast: (query) => {
      let casting: CompleteCasting
      try {
        casting = castAutomatically(cli)
      } catch (error) {
        if (!(error instanceof RandomSourceFailureError)) throw error
        return { outcome: 'failed', failure: 'the Random Source failed' }
      }
      let consultation: CastConsultation
      try {
        consultation = cli.buildCastConsultation(query, casting, 'automatic')
      } catch (error) {
        return { outcome: 'failed', failure: buildingFailure(error) }
      }
      return { outcome: 'cast', consultation }
    },
    readout: async (consultation) => {
      try {
        const readout = await consultationReadoutFor(
          { scriptureCatalogue },
          consultation,
          preference,
        )
        return { outcome: 'built', sections: inkSections(readout, { colour }) }
      } catch (error) {
        if (error instanceof CatalogueFailureError) return { outcome: 'failed' }
        throw error
      }
    },
    keep: async (consultation) => {
      try {
        await cli.keepCastConsultation(consultation)
      } catch {
        return { outcome: 'failed' }
      }
      return { outcome: 'kept', file: keptFile(ports, consultation) }
    },
  }
}
