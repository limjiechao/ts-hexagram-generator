import { transformationReadoutFor } from '@hexagram/application/consultation-readout'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'
import { createElement } from 'react'

import {
  CatalogueFailureError,
  namingCatalogueFailure,
} from '#src/commands/catalogue-failure.js'
import type { CommandIo, CommandPorts } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import {
  portFailureLine,
  screenFailedLine,
} from '#src/commands/plain-casting-wording.js'
import { hearingTheScreen } from '#src/commands/screen-gone.js'
import { watchingStreams } from '#src/commands/watching-streams.js'
import { exploredInkSections } from '#src/readout/ink-sections.js'
import {
  openingTransformation,
  type PlaygroundEnding,
  type PlaygroundSteps,
} from '#src/viewer/playground-flow.js'
import { Playground } from '#src/viewer/playground.js'
import type { EscapeTo } from '#src/viewer/viewer-wording.js'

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
 * - the screen goes by itself, or fails as it is drawn, before or after
 *   a stream's ending:
 *   `hexagram-playground: the screen failed` last, exit 1;
 * - an error that is no port's failure: thrown, the first one met, unless
 *   the screen went by itself before it.
 *
 * A stderr error is heard and ignored. A resize redraws and ends nothing.
 * Every listener the run adds is removed before it resolves.
 *
 * It gives a `FullScreenOutcome`, so Home knows whether to show its menu
 * again; `hexagram-playground`'s `run` gives back its `exitCode`.
 */

/**
 * `hexagram-playground` full-screen: the opening Readout, the screen, then
 * its ending. `escapeTo` is where `Escape` goes as its key lines say:
 * `quit` when not given, as the command's own run has it; Home passes
 * `Home` (CLI manual, section 6.2).
 */
export async function playgroundFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  mode: 'full-screen' | 'full-screen, no colour, typed input',
  options: { readonly escapeTo?: EscapeTo } = {},
): Promise<FullScreenOutcome> {
  const colour = mode === 'full-screen'
  const steps = playgroundSteps(ports, preference, colour)
  // The first ending wins: a SIGINT's, a stream's, the screen's own, or
  // the screen gone by itself.
  let settle: ((ending: RunEnding) => void) | undefined
  const ended = new Promise<RunEnding>((settled) => {
    settle = settled
  })
  // Heard from the start, so a SIGINT or a stream's ending while the
  // opening Readout is built ends the run before anything is drawn.
  const streams = watchingStreams(io, command, (line) => {
    settle?.({ by: 'stream', line })
  })
  const interrupted = (): void => {
    settle?.({ by: 'interrupt' })
  }
  // Kept on while the screen is up, though the screen hears a SIGINT too:
  // it covers the gaps before the screen binds its own listener and after
  // the screen is taken down, and a SIGINT both hear still ends the run
  // once, since the first ending settles it and both give the same outcome.
  io.signals.on('SIGINT', interrupted)
  try {
    const building = steps.readout(openingTransformation)
    // Once the run has ended another way, the opening Readout is owed to
    // no one, and what it settles to is not heard.
    building.catch(notHeard)
    const opening = await Promise.race([
      building.then((built) => ({ by: 'opening', built }) as const),
      ended,
    ])
    if (opening.by !== 'opening') return endingWith(io, opening, false)
    const { built } = opening
    if (built.outcome === 'failed')
      return endingWith(
        io,
        { by: 'screen', ending: { ending: 'failed', failure: built.failure } },
        false,
      )
    const screen = hearingTheScreen(() => {
      settle?.({ by: 'gone' })
    })
    const mounted = io.mountFullScreen(
      {
        mode,
        viewer: createElement(Playground, {
          opening: built.sections,
          steps,
          colour,
          wrapWidth: readoutWrapWidth,
          escapeTo: options.escapeTo,
          signals: io.signals,
          onEnd: (ending) => {
            // The screen failing as it is drawn is the screen gone.
            if (ending.ending === 'screen failed') screen.goneByItself()
            else settle?.({ by: 'screen', ending })
          },
        }),
      },
      screen.goneByItself,
    )
    const ending = await ended
    // A Readout being built is not waited for: nothing is owed, since
    // nothing is kept.
    screen.takenDown()
    await mounted.unmount()
    return endingWith(io, ending, screen.hasGone())
  } finally {
    io.signals.off('SIGINT', interrupted)
    streams.release()
  }
}

const command = 'hexagram-playground'

/** The opening Readout's rejection once the run has ended another way. */
function notHeard(): void {}

/** The Readout's wrap width; the Readout screen caps it to the terminal's. */
const readoutWrapWidth = 120

/**
 * How the run ended: by a SIGINT, by a stream's line, as the screen ended,
 * or with the screen gone by itself.
 */
type RunEnding =
  | { readonly by: 'interrupt' }
  | { readonly by: 'stream'; readonly line: string }
  | {
      readonly by: 'screen'
      readonly ending: Exclude<
        PlaygroundEnding,
        { readonly ending: 'screen failed' }
      >
    }
  | { readonly by: 'gone' }

/**
 * Writes the ending's line, if any, to stderr, below the restored screen,
 * and gives its outcome; an error that is no port's failure is thrown.
 * `screenGone` says whether the screen went by itself before the run took
 * it down: after a stream's ending too, its line comes last.
 */
function endingWith(
  io: CommandIo,
  ending: RunEnding,
  screenGone: boolean,
): FullScreenOutcome {
  if (ending.by === 'interrupt') return { exitCode: 0, interrupted: true }
  if (ending.by === 'stream' || ending.by === 'gone') {
    if (ending.by === 'stream') io.stderr.write(`${ending.line}\n`)
    if (screenGone) io.stderr.write(`${screenFailedLine(command)}\n`)
    return { exitCode: 1, interrupted: false }
  }
  const screen = ending.ending
  switch (screen.ending) {
    case 'quit':
      return { exitCode: 0, interrupted: screen.by === 'interrupt' }
    case 'failed':
      io.stderr.write(
        `${portFailureLine(command, 'the Scripture Catalogue cannot be read')}\n`,
      )
      return { exitCode: 1, interrupted: false }
    case 'threw':
      throw screen.error
  }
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
  // The Catalogue alone: the Playground never reads the Journal's folder.
  const scriptureCatalogue = namingCatalogueFailure(ports.scriptureCatalogue)
  return {
    readout: async (transformation) => {
      try {
        const readout = await transformationReadoutFor(
          { scriptureCatalogue },
          transformation,
          preference,
        )
        return {
          outcome: 'built',
          sections: exploredInkSections(readout, { colour }),
        }
      } catch (error) {
        if (error instanceof CatalogueFailureError)
          return { outcome: 'failed', failure: 'catalogue' }
        throw error
      }
    },
  }
}
