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
import { isSet } from '#src/commands/frame.js'
import {
  fullScreenRun,
  watchedSteps,
} from '#src/commands/full-screen-endings.js'
import { buildingFailure } from '#src/commands/plain-casting.js'
import {
  defaultVirtualPace,
  type VirtualPace,
} from '#src/viewer/playback-pace.js'
import type { VirtualDivisionSteps } from '#src/viewer/virtual-flow.js'
import { VirtualViewer } from '#src/viewer/virtual-viewer.js'

/*
 * `hexagram-interactive` full-screen (CLI manual, sections 6.1 and 6.4):
 * the run mounts the Virtual Division Viewer, waits for it to end, takes
 * it down, then writes its lines to stderr, below the restored screen.
 * Before the Query is given no port is touched, the Reading Preference's
 * check against the Catalogue aside; no port is touched while the user
 * divides either, until the eighteenth Pick builds the Cast Consultation.
 *
 * `hexagram-interactive`'s `run` calls it, in place of the not-built
 * line, when the terminal table chooses `full-screen` or `full-screen,
 * typed input`, with `--wrap-width` (120 when not given) and
 * `--slider-sweep-ms` (1800).
 *
 * Its endings are `hexagram-random`'s full-screen endings, each once the
 * screen is restored, with this command's name in each line:
 *
 * - quit at the Query box, confirmed when a Query was typed: nothing
 *   written, exit 0;
 * - quit while the user divides or a Pick is shown, confirmed (an
 *   abandoned Casting): nothing kept, nothing written, exit 0;
 * - quit once kept: the kept line, exit 0;
 * - quit once the keep failed, confirmed (a discard): nothing kept,
 *   exit 0;
 * - the Random Source or the Clock fails as the Cast Consultation is
 *   built after the eighteenth Pick: its line, exit 1, nothing kept;
 * - the Catalogue fails while the Readout is built: the Consultation is
 *   kept all the same, then the Catalogue line and the kept line, or the
 *   Journal line, exit 1;
 * - stdin ends or cannot be read, or stdout cannot be written: while the
 *   user divides, nothing is kept or owed, so the stream's line alone,
 *   exit 1; once the Readout is being built, as `hexagram-random`'s: the
 *   keep owed or running completes first, then the Catalogue line if
 *   any, the kept or Journal line, the stream's line, exit 1, and an
 *   error that is no port's failure met meanwhile thrown after them, the
 *   first one met;
 * - an error that is no port's failure: thrown, once the screen is
 *   restored; met while the Readout is built, the Consultation is kept
 *   first, its kept or Journal line before it.
 *
 * A stderr error is heard and ignored. A resize redraws and ends nothing.
 * Every listener the run adds is removed before it resolves.
 */

/** The options that shape the Viewer, as `hexagram-interactive` parsed them. */
export interface InteractiveFullScreenOptions {
  /** The terminal table's mode: typed input when it says so. */
  readonly mode: 'full-screen' | 'full-screen, typed input'
  /** `--wrap-width`, 120 when not given. */
  readonly wrapWidth: number
  /** `--slider-sweep-ms`, 1800 when not given. */
  readonly pace: Omit<VirtualPace, 'pickShownMs'>
}

/** `hexagram-interactive` full-screen: the Viewer, then its ending. */
export async function interactiveFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: InteractiveFullScreenOptions,
): Promise<ExitCode> {
  const colour = !isSet(io.env.NO_COLOR)
  const steps = virtualDivisionSteps(ports, preference, colour)
  const watched = watchedSteps(steps)
  // Nothing is owed while the user divides, so only an error a Division's
  // own step throws is watched for there. `build` names every error it
  // meets as the Random Source's or the Clock's failure and throws none,
  // so it has nothing to watch.
  const watchedDividing: VirtualDivisionSteps = {
    ...watched.steps,
    begin: watched.remembering(steps.begin),
    divide: watched.remembering(steps.divide),
    build: steps.build,
  }
  return await fullScreenRun(
    io,
    { command, mode: options.mode, colour, watched },
    (onEnd) =>
      createElement(VirtualViewer, {
        steps: watchedDividing,
        typedInput: options.mode === 'full-screen, typed input',
        colour,
        wrapWidth: options.wrapWidth,
        pace: { ...options.pace, pickShownMs: defaultVirtualPace.pickShownMs },
        signals: io.signals,
        onEnd,
      }),
  )
}

const command = 'hexagram-interactive'

/**
 * The Viewer's steps over the ports: the Divisions go through use case
 * 1's steps from the Empty Casting (ADR-0038), `beginCasting`,
 * `nextRound` and `divide`, as plain mode's Virtual Division does, and
 * touch no port; the build goes through `buildCastConsultation` with
 * Division Method Virtual, its Random Source's and Clock's failures named
 * as `hexagram-random`'s cast names them; the Readout and the keep are
 * `readoutAndKeep`'s, the same knowledge, shared.
 */
export function virtualDivisionSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): VirtualDivisionSteps {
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
    divide: (casting, pick) => {
      const divided = cli.divide(casting, pick)
      if (divided.outcome === 'refused')
        throw new Error('a valid Pick was refused', { cause: divided })
      if (divided.casting.state === 'complete')
        return { outcome: 'complete', casting: divided.casting }
      return {
        outcome: 'next',
        casting: divided.casting,
        round: roundAwaited(divided.casting),
      }
    },
    build: (query, casting) => {
      try {
        return {
          outcome: 'built',
          consultation: cli.buildCastConsultation(query, casting, 'virtual'),
        }
      } catch (error) {
        return { outcome: 'failed', failure: buildingFailure(error) }
      }
    },
    ...readoutAndKeep(cli, ports, preference, colour),
  }
}
