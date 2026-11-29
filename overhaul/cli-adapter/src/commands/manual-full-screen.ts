import type { PartialCasting } from '@hexagram/oracle/casting'
import type { NextRound } from '@hexagram/oracle/division'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'
import { createElement } from 'react'

import { castingUseCases, readoutAndKeep } from '#src/commands/casting-steps.js'
import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import {
  fullScreenRun,
  watchedSteps,
} from '#src/commands/full-screen-endings.js'
import { buildingFailure } from '#src/commands/plain-casting.js'
import type { PhysicalDivisionSteps } from '#src/viewer/physical-flow.js'
import { PhysicalViewer } from '#src/viewer/physical-viewer.js'
import {
  timerSafePhysicalPace,
  type PhysicalPace,
} from '#src/viewer/playback-pace.js'

/*
 * `hexagram-manual` (CLI manual, sections 6.1 and 6.5): the run mounts the
 * Physical Division Viewer, waits for it to end, takes it down, then
 * writes its lines to stderr, below the restored screen. It reuses
 * `fullScreenRun` and `watchedSteps`, with this command's name in each
 * line. Before the Query is given no port is touched, the Reading
 * Preference's check against the Catalogue aside; no port is touched
 * while the user transcribes either, until the eighteenth Round builds
 * the Cast Consultation.
 *
 * `hexagram-manual`'s `run` calls it, in place of the not-built line,
 * once the options parse, the Reading Preference is checked, the
 * terminal table chooses `full-screen` or `full-screen, no colour, typed
 * input`, and the terminal has at least 32 rows, with `--wrap-width` (120
 * when not given) and `--manual-reveal-ms` (2500).
 *
 * Its endings are `hexagram-interactive`'s full-screen endings, each once
 * the screen is restored:
 *
 * - quit at the Query box, confirmed when a Query was typed: nothing
 *   written, exit 0;
 * - quit while the user transcribes, the help overlay open or not, or a
 *   resolved Round is shown, confirmed (an abandoned Casting): nothing
 *   kept, nothing written, exit 0;
 * - quit once kept: the kept line, exit 0;
 * - quit once the keep failed, confirmed (a discard): nothing kept,
 *   exit 0;
 * - the Random Source or the Clock fails as the Cast Consultation is
 *   built after the eighteenth Round: its line, exit 1, nothing kept;
 * - the Catalogue fails while the Readout is built: the Consultation is
 *   kept all the same, then the Catalogue line and the kept line, or the
 *   Journal line, exit 1;
 * - stdin ends or cannot be read, or stdout cannot be written: while the
 *   user transcribes, or once the eighteenth Round is resolved before the
 *   Readout is built, the stream's line alone, exit 1, nothing kept; once
 *   the Readout is being built, as `hexagram-random`'s;
 * - an error that is no port's failure: thrown, once the screen is
 *   restored, the first one met.
 *
 * A terminal shrinking below 32 rows ends nothing (ADR-0010).
 */

/** The options that shape the Viewer, as `hexagram-manual` parsed them. */
export interface ManualFullScreenOptions {
  /** The terminal table's mode: no colour under `NO_COLOR`. */
  readonly mode: 'full-screen' | 'full-screen, no colour, typed input'
  /** `--wrap-width`, 120 when not given. */
  readonly wrapWidth: number
  /** `--manual-reveal-ms`, 2500 when not given. */
  readonly pace: PhysicalPace
}

/** `hexagram-manual` full-screen: the Viewer, then its ending. */
export async function manualFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: ManualFullScreenOptions,
): Promise<ExitCode> {
  const colour = options.mode === 'full-screen'
  const steps = physicalDivisionSteps(ports, preference, colour)
  const watched = watchedSteps(steps)
  // Nothing is owed while the user transcribes, so only an error a
  // Transcription's own step throws is watched for there. `build` names
  // every error it meets as the Random Source's or the Clock's failure and
  // throws none, so it has nothing to watch.
  const watchedTranscribing: PhysicalDivisionSteps = {
    ...watched.steps,
    begin: watched.remembering(steps.begin),
    transcribe: watched.remembering(steps.transcribe),
    roundAwaited: watched.remembering(steps.roundAwaited),
    build: steps.build,
  }
  return await fullScreenRun(
    io,
    { command, mode: options.mode, colour, watched },
    (onEnd) =>
      createElement(PhysicalViewer, {
        steps: watchedTranscribing,
        colour,
        wrapWidth: options.wrapWidth,
        pace: timerSafePhysicalPace(options.pace),
        signals: io.signals,
        onEnd,
      }),
  )
}

const command = 'hexagram-manual'

/**
 * The Viewer's steps over the ports: the Transcriptions go through use
 * case 1's steps from the Empty Casting (ADR-0038), `beginCasting`,
 * `nextRound` and `transcribe`, and touch no port; the build goes through
 * `buildCastConsultation` with Division Method Physical, its Random
 * Source's and Clock's failures named as `hexagram-interactive`'s are; the
 * Readout and the keep are `readoutAndKeep`'s, shared.
 */
export function physicalDivisionSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): PhysicalDivisionSteps {
  const cli = castingUseCases(ports)
  /** The Round a Casting made here awaits; one that does not replay is a defect. */
  const roundAwaited = (casting: PartialCasting): NextRound => {
    const next = cli.nextRound(casting)
    if (next.outcome === 'refused')
      throw new Error('a Casting begun here did not replay', { cause: next })
    return next.round
  }
  return {
    begin: () => {
      const casting = cli.beginCasting()
      return { casting, round: roundAwaited(casting) }
    },
    transcribe: (casting, transcription) => {
      const result = cli.transcribe(casting, transcription)
      if (result.outcome === 'refused') {
        const { rule } = result.refusal
        if (rule === 'valid-pick' || rule === 'replay')
          throw new Error(`a Casting begun here was refused by ${rule}`, {
            cause: result,
          })
        return { outcome: 'refused', rule }
      }
      const taken = result.casting.rounds.flat().at(-1)
      if (taken === undefined)
        throw new Error('a Transcription took no Round', { cause: result })
      if (result.casting.state === 'complete')
        return { outcome: 'complete', taken, casting: result.casting }
      return {
        outcome: 'next',
        taken,
        casting: result.casting,
        round: roundAwaited(result.casting),
      }
    },
    roundAwaited,
    build: (query, casting) => {
      try {
        return {
          outcome: 'built',
          consultation: cli.buildCastConsultation(query, casting, 'physical'),
        }
      } catch (error) {
        return { outcome: 'failed', failure: buildingFailure(error) }
      }
    },
    ...readoutAndKeep(cli, ports, preference, colour),
  }
}
