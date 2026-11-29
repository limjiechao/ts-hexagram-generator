import { setImmediate } from 'node:timers'

import type { ReactElement } from 'react'

import type { CommandIo, ExitCode } from '#src/commands/entry-point.js'
import type { FullScreen } from '#src/commands/full-screen.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  consultationKeptLine,
  portFailureLine,
  stdinUnreadableLine,
  stdoutUnwritableLine,
  type FullScreenCastingCommand,
} from '#src/commands/plain-casting-wording.js'
import { paletteFor, type Palette } from '#src/readout/palette.js'
import type {
  AutomaticEnding,
  KeepOutcome,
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
 * the Viewer's own or a stream's; after a stream's, a keep running or
 * owed completes first. Then it takes the Viewer down, writes the
 * ending's lines below the restored screen, and gives the exit code,
 * every listener it added removed.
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
): Promise<ExitCode> {
  const { command, colour, watched } = run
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
      mode: run.mode,
      viewer: viewer((ending) => {
        // After a stream's ending, a Viewer that failed as it was drawn
        // is remembered as a step's error is, the first one kept.
        if (ending.ending === 'threw') watched.remember(ending.error)
        watched.stop()
        settle?.({ by: 'viewer', ending })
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

/**
 * Writes the ending's lines to stderr, below the restored screen, and
 * gives its exit code; an error that is no port's failure is thrown after
 * its lines.
 */
function endingWith(
  io: CommandIo,
  command: FullScreenCastingCommand,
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
  command: FullScreenCastingCommand,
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
