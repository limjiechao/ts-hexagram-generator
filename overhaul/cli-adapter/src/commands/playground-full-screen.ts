import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import type { CommandIo, CommandPorts } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import type { PlaygroundSteps } from '#src/viewer/playground-flow.js'

/*
 * `hexagram-playground` full-screen (CLI manual, sections 6.1 and 6.6):
 * the run builds the Readout of `openingTransformation`, then mounts the
 * Playground over it, waits for it to end, takes it down, and writes its
 * line, if any, to stderr below the restored screen.
 *
 * `hexagram-playground`'s `run` calls it once the options parse, the
 * Reading Preference is checked against the Catalogue, and the terminal
 * table chooses `full-screen` or `full-screen, no colour, typed input`,
 * in that order, as every full-screen command checks them. The command
 * takes no `--wrap-width` (CLI manual, section 7), so the Readout wraps
 * at 120, capped to the terminal's width, as `hexagram-history`'s does.
 *
 * The Playground keeps nothing (ADR-0026), so it reads only the
 * Catalogue: never the Journal, the Clock or the Random Source.
 *
 * Its endings, each once the screen is restored:
 *
 * - quit, by `Escape`, `Ctrl+C` or a `SIGINT`: nothing written, exit 0,
 *   `interrupted` when by `Ctrl+C` or a `SIGINT`;
 * - the Catalogue cannot be read for the opening Readout: before anything
 *   is drawn, `hexagram-playground: the Scripture Catalogue cannot be
 *   read`, exit 1;
 * - the Catalogue cannot be read for a Readout after a change: the same
 *   line, exit 1;
 * - stdin ends or cannot be read, or stdout cannot be written: the
 *   stream's line alone, exit 1; a Readout being built is not waited for,
 *   since nothing is owed;
 * - an error that is no port's failure: thrown, the first one met.
 *
 * A stderr error is heard and ignored. A resize redraws and ends nothing.
 * Every listener the run adds is removed before it resolves.
 *
 * It gives a `FullScreenOutcome`, so Home knows whether to show its menu
 * again; `hexagram-playground`'s `run` gives back its `exitCode`.
 */

/** `hexagram-playground` full-screen: the opening Readout, the screen, then its ending. */
export function playgroundFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  mode: 'full-screen' | 'full-screen, no colour, typed input',
): Promise<FullScreenOutcome> {
  throw new Error('not built', { cause: { io, ports, preference, mode } })
}

/**
 * The screen's one step over the ports: a Transformation's Readout through
 * `transformationReadoutFor`, use case 3 and use case 8, then
 * `exploredInkSections`, coloured unless `colour` is false. A Catalogue
 * failure is named `failed`, as `namingCatalogueFailure` names it for the
 * other commands.
 */
export function playgroundSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): PlaygroundSteps {
  throw new Error('not built', { cause: { ports, preference, colour } })
}
