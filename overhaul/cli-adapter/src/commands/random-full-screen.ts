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
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  consultationKeptLine,
  portFailureLine,
  stdinUnreadableLine,
  stdoutUnwritableLine,
} from '#src/commands/plain-casting-wording.js'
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
import { paletteFor, type Palette } from '#src/readout/palette.js'
import type {
  AutomaticDivisionSteps,
  AutomaticEnding,
  KeepOutcome,
} from '#src/viewer/automatic-flow.js'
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

/** `hexagram-random` full-screen: the Viewer, then its ending. */
export async function randomFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: RandomFullScreenOptions,
): Promise<ExitCode> {
  const colour = !isSet(io.env.NO_COLOR)
  const watched = watchedSteps(
    automaticDivisionSteps(ports, preference, colour),
  )
  // The first ending wins: the Viewer's own, or a stream's.
  let settle: ((ending: RunEnding) => void) | undefined
  const ended = new Promise<RunEnding>((resolve) => {
    settle = resolve
  })
  const streams = watchingStreams(io, (line) => {
    settle?.({ by: 'stream', line })
  })
  try {
    const mounted = io.mountFullScreen({
      mode: options.mode,
      viewer: createElement(AutomaticViewer, {
        steps: watched.steps,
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
    return endingWith(io, paletteFor(colour), ending, watched.record())
  } finally {
    streams.release()
  }
}

/** How the run ended: as the Viewer ended, or by a stream's line. */
type RunEnding =
  | { readonly by: 'viewer'; readonly ending: AutomaticEnding }
  | { readonly by: 'stream'; readonly line: string }

/** What the steps met, for an ending the Viewer did not choose. */
interface StepsRecord {
  readonly catalogueFailed: boolean
  /** The last keep's outcome, if a keep settled. */
  readonly keep: KeepOutcome | undefined
  /** The first error a step threw that is no port's failure. */
  readonly threw: { readonly error: unknown } | undefined
}

const command = 'hexagram-random'

/**
 * Writes the ending's lines to stderr, below the restored screen, and
 * gives its exit code; an error that is no port's failure is thrown after
 * its lines.
 */
function endingWith(
  io: CommandIo,
  palette: Palette,
  ending: RunEnding,
  record: StepsRecord,
): ExitCode {
  const write = (text: string): void => {
    io.stderr.write(`${text}\n`)
  }
  const keepLine = (keep: KeepOutcome | undefined): void => {
    if (keep?.outcome === 'kept')
      write(consultationKeptLine(keep.file, palette))
    else if (keep?.outcome === 'failed')
      write(journalFailureLine(command, 'written'))
  }
  if (ending.by === 'stream') {
    if (record.catalogueFailed)
      write(portFailureLine(command, 'the Scripture Catalogue cannot be read'))
    keepLine(record.keep)
    write(ending.line)
    if (record.threw !== undefined) throw record.threw.error
    return 1
  }
  const viewer = ending.ending
  switch (viewer.ending) {
    case 'quit':
    case 'abandoned':
    case 'discarded':
      return 0
    case 'quit once kept':
      write(consultationKeptLine(viewer.file, palette))
      return 0
    case 'cast failed':
      write(portFailureLine(command, viewer.failure))
      return 1
    case 'catalogue failed':
      write(portFailureLine(command, 'the Scripture Catalogue cannot be read'))
      keepLine(viewer.keep)
      return 1
    case 'threw':
      keepLine(viewer.keep)
      // The first error met is the one thrown: a step's, should it have
      // come before the Viewer failed as it was drawn.
      throw record.threw?.error ?? viewer.error
  }
}

/**
 * The steps, watched so the run knows when no keep is running or owed: a
 * Readout being built always leads to a keep, whatever its outcome. Once
 * the Viewer has ended, it runs no more steps, so nothing is owed.
 */
function watchedSteps(steps: AutomaticDivisionSteps): {
  readonly steps: AutomaticDivisionSteps
  readonly idle: () => Promise<void>
  readonly stop: () => void
  readonly record: () => StepsRecord
  /** Remembers an error that is no port's failure, unless one already is. */
  readonly remember: (error: unknown) => void
} {
  let owed = false
  let keeping = 0
  let stopped = false
  let catalogueFailed = false
  let lastKeep: KeepOutcome | undefined
  let threw: { readonly error: unknown } | undefined
  // Each step's error that is no port's failure is remembered, the first
  // kept, for an ending the Viewer did not choose, then passed on.
  const remembered = (error: unknown): unknown => {
    threw ??= { error }
    return error
  }
  let waiting: (() => void)[] = []
  const isIdle = (): boolean => stopped || (!owed && keeping === 0)
  const wake = (): void => {
    if (!isIdle()) return
    const woken = waiting
    waiting = []
    for (const resolve of woken) resolve()
  }
  return {
    steps: {
      cast: (query) => {
        try {
          return steps.cast(query)
        } catch (error) {
          throw remembered(error)
        }
      },
      readout: async (consultation) => {
        owed = true
        let readout: Awaited<ReturnType<AutomaticDivisionSteps['readout']>>
        try {
          readout = await steps.readout(consultation)
        } catch (error) {
          throw remembered(error)
        }
        if (readout.outcome === 'failed') catalogueFailed = true
        return readout
      },
      keep: async (consultation) => {
        owed = false
        keeping += 1
        try {
          lastKeep = await steps.keep(consultation)
          return lastKeep
        } catch (error) {
          throw remembered(error)
        } finally {
          keeping -= 1
          wake()
        }
      },
    },
    idle: () =>
      isIdle()
        ? Promise.resolve()
        : new Promise((resolve) => {
            waiting.push(resolve)
          }),
    stop: () => {
      stopped = true
      wake()
    },
    record: () => ({ catalogueFailed, keep: lastKeep, threw }),
    remember: (error) => {
      remembered(error)
    },
  }
}

/**
 * What the run hears from the terminal's streams while the Viewer is up:
 * stdin's end or error, and stdout's error, each end the run with its
 * line; a stderr error is heard and ignored, since there is nowhere left
 * to say so. Unheard, a stream's error would end the process. stdin's
 * bytes are the Viewer's, so no `data` listener is added here.
 */
function watchingStreams(
  io: CommandIo,
  ends: (line: string) => void,
): { readonly release: () => void } {
  const onStdin = (): void => {
    ends(stdinUnreadableLine(command))
  }
  const onStdoutError = (): void => {
    ends(stdoutUnwritableLine(command))
  }
  io.stdin.on('end', onStdin)
  io.stdin.on('error', onStdin)
  io.stdout.on('error', onStdoutError)
  io.stderr.on('error', heardAndIgnored)
  return {
    release: () => {
      io.stdin.off('end', onStdin)
      io.stdin.off('error', onStdin)
      io.stdout.off('error', onStdoutError)
      io.stderr.off('error', heardAndIgnored)
    },
  }
}

/** A stderr error's listener: there is nowhere left to say so. */
function heardAndIgnored(): void {}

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
