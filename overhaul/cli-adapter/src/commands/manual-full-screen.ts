import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type { PhysicalDivisionSteps } from '#src/viewer/physical-flow.js'
import type { PhysicalPace } from '#src/viewer/playback-pace.js'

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
export function manualFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: ManualFullScreenOptions,
): Promise<ExitCode> {
  throw new Error('not built', { cause: { io, ports, preference, options } })
}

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
  throw new Error('not built', { cause: { ports, preference, colour } })
}
