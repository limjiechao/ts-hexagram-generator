import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type { MountFullScreen } from '#src/commands/full-screen.js'
import type { AutomaticDivisionSteps } from '#src/viewer/automatic-flow.js'
import type { PlaybackPace } from '#src/viewer/playback-pace.js'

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
 * - stdin ends or cannot be read: a keep that runs completes first, then
 *   the stdin line, exit 1; nothing else is kept;
 * - stdout cannot be written: a keep that runs completes first, then the
 *   stdout line, exit 1; nothing else is kept;
 * - an error that is no port's failure: thrown, once the screen is
 *   restored and a keep that runs has completed.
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
export function randomFullScreenRun(
  io: CommandIo,
  mount: MountFullScreen,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: RandomFullScreenOptions,
): Promise<ExitCode> {
  throw new Error('not built', {
    cause: { io, mount, ports, preference, options },
  })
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
  throw new Error('not built', { cause: { ports, preference, colour } })
}
