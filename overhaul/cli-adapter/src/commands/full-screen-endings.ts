import { setImmediate } from 'node:timers'

import type { ReactElement } from 'react'

import type { CommandIo, ExitCode } from '#src/commands/entry-point.js'
import type {
  FullScreen,
  FullScreenOutcome,
} from '#src/commands/full-screen.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  consultationKeptLine,
  portFailureLine,
  screenFailedLine,
  type FullScreenCastingCommand,
} from '#src/commands/plain-casting-wording.js'
import { hearingTheScreen } from '#src/commands/screen-gone.js'
import { watchingStreams } from '#src/commands/watching-streams.js'
import { paletteFor, type Palette } from '#src/readout/palette.js'
import type {
  AutomaticEnding,
  KeepOutcome,
  QuitBy,
} from '#src/viewer/automatic-flow.js'
import type { ShellSteps } from '#src/viewer/casting-viewer-shell.js'

/*
 * The endings of a casting command's full-screen run, shared by
 * `hexagram-random`, `hexagram-interactive` and `hexagram-manual` (CLI
 * manual, section 6.1): the steps watched so a stream's ending waits on a
 * keep running or owed, the streams heard while the Viewer is up, and the
 * lines written to stderr once the screen is restored, each naming the
 * command.
 */

/**
 * A casting command's full-screen run: it mounts the Viewer `viewer`
 * draws, its steps watched by `watched`, and waits for the first ending,
 * the Viewer's own, a stream's, or the screen gone by itself, the Viewer
 * failing as it is drawn among them; after either of the last two, a keep
 * running or owed completes first. Then it takes the Viewer down, writes
 * the ending's lines below the restored screen, and gives the exit code
 * and whether the user quit by `Ctrl+C` or a `SIGINT`, every listener it
 * added removed.
 */
export async function fullScreenRun(
  io: CommandIo,
  run: {
    readonly command: FullScreenCastingCommand
    readonly mode: FullScreen['mode']
    readonly colour: boolean
    readonly watched: ReturnType<typeof watchedSteps>
  },
  viewer: (onEnd: (ending: AutomaticEnding) => void) => ReactElement,
): Promise<FullScreenOutcome> {
  const { command, colour, watched } = run
  // The first ending wins: the Viewer's own, a stream's, or the screen
  // gone by itself.
  let settle: ((ending: RunEnding) => void) | undefined
  const ended = new Promise<RunEnding>((resolve) => {
    settle = resolve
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
        mode: run.mode,
        viewer: viewer((ending) => {
          watched.stop()
          // The Viewer failing as it is drawn is its screen gone: it starts
          // no keep, and one already running has settled.
          if (ending.ending === 'screen failed') {
            screen.goneByItself()
            return
          }
          // After a stream's ending, a step's error that ended the Viewer
          // is remembered, the first one kept.
          if (ending.ending === 'threw') watched.remember(ending.error)
          settle?.({ by: 'viewer', ending })
        }),
      },
      screen.goneByItself,
    )
    const ending = await ended
    // A keep that runs, or that a Readout being built owes, is never cut
    // short by a stream's ending or by the screen going.
    if (ending.by === 'gone') await watched.idle()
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
    screen.takenDown()
    await mounted.unmount()
    return {
      exitCode: endingWith(
        io,
        command,
        paletteFor(colour),
        { ending, screenGone: screen.hasGone() },
        watched.record(),
      ),
      interrupted:
        ending.by === 'viewer' && quitBy(ending.ending) === 'interrupt',
    }
  } finally {
    streams.release()
  }
}

/** The key that quit, for a quitting ending; none for any other. */
function quitBy(ending: ViewerEnding): QuitBy | undefined {
  switch (ending.ending) {
    case 'quit':
    case 'quit once kept':
    case 'abandoned':
    case 'discarded':
      return ending.by
    default:
      return undefined
  }
}

/** The Viewer's own endings; its screen failing is the screen gone. */
type ViewerEnding = Exclude<
  AutomaticEnding,
  { readonly ending: 'screen failed' }
>

/** How the run ended: as the Viewer ended, by a stream's line, or the screen gone. */
type RunEnding =
  | { readonly by: 'viewer'; readonly ending: ViewerEnding }
  | { readonly by: 'stream'; readonly line: string }
  | { readonly by: 'gone' }

/** What the steps met, for an ending the Viewer did not choose. */
interface StepsRecord {
  readonly catalogueFailed: boolean
  /** The last keep's outcome, if a keep settled. */
  readonly keep: KeepOutcome | undefined
  /** The first error a step threw that is no port's failure. */
  readonly threw: { readonly error: unknown } | undefined
}

/**
 * Writes the ending's lines to stderr, below the restored screen, and
 * gives its exit code; an error that is no port's failure is thrown after
 * its lines. `screenGone` says whether the screen went by itself before
 * the run took it down: after a stream's ending too, its line comes last.
 */
function endingWith(
  io: CommandIo,
  command: FullScreenCastingCommand,
  palette: Palette,
  {
    ending,
    screenGone,
  }: { readonly ending: RunEnding; readonly screenGone: boolean },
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
  if (ending.by !== 'viewer') {
    if (record.catalogueFailed)
      write(portFailureLine(command, 'the Scripture Catalogue cannot be read'))
    keepLine(record.keep)
    if (ending.by === 'stream') write(ending.line)
    // Only an error met before the screen went is remembered.
    if (record.threw !== undefined) throw record.threw.error
    if (screenGone) write(screenFailedLine(command))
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
      // The first error met is the one thrown.
      throw record.threw?.error ?? viewer.error
  }
}

/**
 * The steps, watched so the run knows when no keep is running or owed: a
 * Readout being built always leads to a keep, whatever its outcome. Once
 * the Viewer has ended, it runs no more steps, so nothing is owed.
 */
export function watchedSteps(steps: ShellSteps): {
  readonly steps: ShellSteps
  /**
   * A synchronous step of the Division's own, watched as the others are:
   * an error it throws that is no port's failure is remembered, then
   * passed on.
   */
  readonly remembering: <Args extends readonly unknown[], Result>(
    step: (...args: Args) => Result,
  ) => (...args: Args) => Result
  readonly idle: () => Promise<void>
  readonly stop: () => void
  readonly record: () => StepsRecord
  /** Remembers an error that is no port's failure, unless one already is. */
  readonly remember: (error: unknown) => void
  /**
   * The screen has gone by itself: an error met from now on is not
   * remembered, since the screen's failure came first.
   */
  readonly screenGone: () => void
} {
  let owed = false
  let keeping = 0
  let stopped = false
  let catalogueFailed = false
  let lastKeep: KeepOutcome | undefined
  let threw: { readonly error: unknown } | undefined
  let screenGone = false
  // Each step's error that is no port's failure is remembered, the first
  // kept, for an ending the Viewer did not choose, then passed on.
  const remembered = (error: unknown): unknown => {
    if (!screenGone) threw ??= { error }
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
      readout: async (consultation) => {
        owed = true
        let readout: Awaited<ReturnType<ShellSteps['readout']>>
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
    remembering:
      (step) =>
      (...args) => {
        try {
          return step(...args)
        } catch (error) {
          throw remembered(error)
        }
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
    screenGone: () => {
      screenGone = true
    },
  }
}
