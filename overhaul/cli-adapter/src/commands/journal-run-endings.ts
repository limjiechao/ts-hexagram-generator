import type { CommandIo, ExitCode } from '#src/commands/entry-point.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import {
  consultationKeptLine,
  portFailureLine,
  screenFailedLine,
} from '#src/commands/plain-casting-wording.js'
import type { Palette } from '#src/readout/palette.js'
import type {
  JournalEnding,
  JournalFailure,
  JournalSteps,
} from '#src/viewer/journal-flow.js'
import type { RecordSteps } from '#src/viewer/record-stages.js'

/*
 * The endings of a run whose screens delete or record Consultations:
 * `hexagram-history`'s browse screens, and the Record form Home opens
 * (CLI manual, sections 6.2, 6.7 and 6.8). The steps are watched so the
 * run can name what they met in the order it happened, and know when no
 * write is running or owed; the lines are written once the screen is
 * restored, each naming the command.
 */

/** A command whose screens record Consultations. */
export type RecordingCommand = 'hexagram-history' | 'hexagram'

/**
 * How the run ended: as the screens ended, by a stream's line, or the
 * screen gone, the screens failing as they are drawn among them.
 */
export type RunEnding =
  | {
      readonly by: 'screens'
      readonly ending: Exclude<
        JournalEnding,
        { readonly ending: 'screen failed' }
      >
    }
  | { readonly by: 'stream'; readonly line: string }
  | { readonly by: 'gone' }

/**
 * Whether the screens were quit by `Ctrl+C` or a `SIGINT`, confirmed
 * where asked, which quits Home too (CLI manual, section 6.2).
 */
export function interruptedBy(ending: RunEnding): boolean {
  return (
    ending.by === 'screens' &&
    ending.ending.ending === 'quit' &&
    ending.ending.by === 'interrupt'
  )
}

/** What the steps met, for the run's lines. */
export interface StepsRecord {
  /** Each kept line, and each failure's line, in the order they settled. */
  readonly lines: readonly string[]
  /** The port's failure the lines last named, if any. */
  readonly failed: JournalFailure['failure'] | undefined
  /**
   * Whether the last keep of a Recorded Consultation failed, and it is
   * still shown, not discarded.
   */
  readonly keepFailed: boolean
  /**
   * The first error a step threw that is no port's failure, before the
   * screen went, by itself or failing as it was drawn, if it did.
   */
  readonly threw: { readonly error: unknown } | undefined
}

/**
 * Writes the ending's lines to stderr, below the restored screen, and
 * gives its exit code: first the lines of what the steps met, in the order
 * it happened, each Consultation kept named once; then the ending's own.
 * An error that is no port's failure is thrown after them, the first met.
 * `screenGone` says whether the screen went, by itself or failing as it
 * was drawn, before the run took it down: after a stream's ending too,
 * its line comes last.
 */
export function endingWith(
  io: CommandIo,
  command: RecordingCommand,
  {
    ending,
    screenGone,
  }: { readonly ending: RunEnding; readonly screenGone: boolean },
  record: StepsRecord,
): ExitCode {
  const write = (text: string): void => {
    io.stderr.write(`${text}\n`)
  }
  for (const each of record.lines) write(each)
  if (ending.by !== 'screens') {
    // A Recorded Consultation whose keep failed and was not discarded.
    if (record.keepFailed) write(journalFailureLine(command, 'written'))
    if (ending.by === 'stream') write(ending.line)
    if (record.threw !== undefined) throw record.threw.error
    if (screenGone) write(screenFailedLine(command))
    return 1
  }
  const { ending: screens } = ending
  switch (screens.ending) {
    case 'quit':
      return 0
    case 'failed':
      // A step's failure the lines already name is not named twice.
      if (screens.failure !== record.failed)
        write(failureLine(command, screens))
      return 1
    case 'threw':
      throw record.threw?.error ?? screens.error
  }
}

/**
 * Watches the steps, so the run can name what they met in the order it
 * happened, and know when no write is running or owed: a Readout being
 * built for a Record always leads to a keep, whatever its outcome. Once
 * the screens have ended, they run no more steps, and once the screen has
 * gone, by itself or failing as it was drawn, no keep starts, so nothing
 * is owed.
 */
export function stepsWatcher(
  command: RecordingCommand,
  palette: Palette,
): {
  /** Recording's steps, watched. */
  readonly recording: (steps: RecordSteps) => RecordSteps
  /** A deletion, watched as a write. */
  readonly removing: (remove: JournalSteps['remove']) => JournalSteps['remove']
  readonly idle: () => Promise<void>
  readonly stop: () => void
  /** The Recorded Consultation whose keep failed is discarded. */
  readonly discarded: () => void
  readonly record: () => StepsRecord
  /**
   * The screen has gone, by itself or failing as it was drawn: an error
   * met from now on is not remembered, since the screen's failure came
   * first, and no keep starts, so none is owed.
   */
  readonly screenGone: () => void
} {
  const lines: string[] = []
  let failed: JournalFailure['failure'] | undefined
  let keepFailed = false
  let afterCatalogue = false
  let threw: { readonly error: unknown } | undefined
  let screenGone = false
  let owed = false
  let writing = 0
  let stopped = false
  let waiting: (() => void)[] = []
  const isIdle = (): boolean =>
    stopped || ((!owed || screenGone) && writing === 0)
  const wake = (): void => {
    if (!isIdle()) return
    const woken = waiting
    waiting = []
    for (const settleWaiting of woken) settleWaiting()
  }
  const named = (failure: JournalFailure): void => {
    lines.push(failureLine(command, failure))
    failed = failure.failure
  }
  const remembered = (error: unknown): unknown => {
    if (!screenGone) threw ??= { error }
    return error
  }
  const written = async <Result>(
    write: () => Promise<Result>,
  ): Promise<Result> => {
    writing += 1
    try {
      return await write()
    } catch (error) {
      throw remembered(error)
    } finally {
      writing -= 1
      wake()
    }
  }
  return {
    recording: (steps) => ({
      recordReadout: async (entry) => {
        owed = true
        try {
          const built = await steps.recordReadout(entry)
          if (built.outcome === 'failed') {
            named(built)
            // Only a Catalogue failure keeps it all the same.
            afterCatalogue = built.failure === 'catalogue'
            if (!afterCatalogue) owed = false
          }
          return built
        } catch (error) {
          throw remembered(error)
        } finally {
          wake()
        }
      },
      record: (entry) => {
        // However the screen went, by itself or failing as it was drawn,
        // no keep starts once it has: refused before any write is
        // counted, so nothing is named or remembered. The screens catch
        // the refusal.
        if (screenGone)
          return Promise.reject(
            new Error('the screen has gone; no keep starts'),
          )
        owed = false
        keepFailed = false
        return written(async () => {
          const kept = await steps.record(entry)
          if (kept.outcome === 'kept')
            lines.push(consultationKeptLine(kept.file, palette))
          else if (kept.outcome === 'failed') named(kept)
          // With no Readout left to retry on, a failed keep is named now.
          else if (afterCatalogue)
            lines.push(journalFailureLine(command, 'written'))
          else keepFailed = true
          afterCatalogue = false
          return kept
        })
      },
    }),
    removing: (remove) => (id) =>
      written(async () => {
        const removed = await remove(id)
        if (removed.outcome === 'failed') named(removed)
        return removed
      }),
    idle: () =>
      isIdle()
        ? Promise.resolve()
        : new Promise((settleWaiting) => {
            waiting.push(settleWaiting)
          }),
    stop: () => {
      stopped = true
      wake()
    },
    discarded: () => {
      keepFailed = false
    },
    record: () => ({ lines: [...lines], failed, keepFailed, threw }),
    screenGone: () => {
      screenGone = true
      wake()
    },
  }
}

/** The one line a port's failure that ends the run writes. */
export function failureLine(
  command: RecordingCommand,
  failed: JournalFailure,
): string {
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
