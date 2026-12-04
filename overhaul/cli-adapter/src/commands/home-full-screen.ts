import { randomInt } from 'node:crypto'

import {
  lookUpHexagramNames,
  lookUpReceivedSequenceNumber,
} from '@hexagram/application/look-up-catalogue'
import type { ScriptureCatalogue } from '@hexagram/application/scripture-catalogue'
import type { Hexagram } from '@hexagram/oracle/hexagram'
import { hexagramTable } from '@hexagram/oracle/hexagram-table'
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
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import { historyFullScreenRun } from '#src/commands/history-full-screen.js'
import { interactiveFullScreenRun } from '#src/commands/interactive-full-screen.js'
import { manualFullScreenRun } from '#src/commands/manual-full-screen.js'
import {
  portFailureLine,
  screenFailedLine,
} from '#src/commands/plain-casting-wording.js'
import { playgroundFullScreenRun } from '#src/commands/playground-full-screen.js'
import { randomFullScreenRun } from '#src/commands/random-full-screen.js'
import { recordFullScreenRun } from '#src/commands/record-full-screen.js'
import { hearingTheScreen } from '#src/commands/screen-gone.js'
import { watchingStreams } from '#src/commands/watching-streams.js'
import type { BannerRandom } from '#src/viewer/home-banner.js'
import type { HomeEnding, HomeItem } from '#src/viewer/home-flow.js'
import { Home, type BannerNames } from '#src/viewer/home.js'
import type {
  PhysicalPace,
  PlaybackPace,
  VirtualPace,
} from '#src/viewer/playback-pace.js'

/*
 * `hexagram`'s Home full-screen (CLI manual, sections 6.1 and 6.2): the
 * run mounts Home, waits for it to end, takes it down, and opens what was
 * chosen by handing the terminal to that item's own full-screen run, the
 * one its command runs; when that run ends with exit 0 by `Escape`, Home
 * is mounted again with the item focused. Each item is its command, with
 * its own endings, key hints and lines, and gives back a
 * `FullScreenOutcome`; but where `Escape` returns to Home, each item
 * names `Esc` as Home in its key lines and in the confirmations `Escape`
 * opens, keeping its own wording where `Escape` goes back within it
 * (CLI manual, section 6.1):
 *
 * - Cast a Consultation · Virtual Division: `interactiveFullScreenRun`;
 * - Cast a Consultation · Automatic Division: `randomFullScreenRun`;
 * - Cast a Consultation · Physical Division: `manualFullScreenRun`,
 *   chosen only on a terminal at least 34 rows tall;
 * - Record a Consultation: `recordFullScreenRun`, the Record form alone;
 * - Browse the Journal: `historyFullScreenRun`, its list first;
 * - Explore a Transformation: `playgroundFullScreenRun`.
 *
 * `hexagram`'s `run` calls it once the options parse, the Reading
 * Preference is checked against the Catalogue, and the terminal table
 * chooses `full-screen` or `full-screen, no colour, typed input`, in that
 * order. It passes the casting options on (CLI manual, section 7): the
 * two casting runs with a typed-input mode get `full-screen, typed
 * input` under `NO_COLOR` or with `--numeric-input`, and `full-screen`
 * otherwise, as their own commands' table does; the others get Home's
 * mode. Only the three casting items get `--wrap-width`, as their own
 * commands take it (CLI manual, section 7); every item gets the Reading
 * Preference.
 *
 * Quitting an item ends that run with exit 0, its lines, a kept line
 * among them, written to stderr below the restored terminal as it ends.
 * How it was quit decides what follows (CLI manual, section 6.2):
 *
 * - by `Escape`, confirmed where the item asks first: Home's menu comes
 *   back, the item focused;
 * - by `Ctrl+C` or a `SIGINT`, confirmed where the item asks first, the
 *   run's outcome `interrupted`: Home quits too, exit 0, nothing more
 *   written.
 *
 * The run holds one `SIGINT` listener from its start to its end. A
 * `SIGINT` it hears takes effect as soon as the current screen or item
 * ends, should that end with exit 0: Home quits, exit 0, and is not
 * mounted again. An item ending with exit 1, its screen gone by itself
 * among them, ends Home with exit 1 all the same. While the menu or
 * an item is mounted, that screen's own listener hears the `SIGINT` too
 * and ends it, so the effect is at once; between screens, no `SIGINT`
 * ever falls to the process's default and ends it with 130.
 *
 * Before the menu is first drawn, the run reads the banner's number and
 * names for each of the 64 Hexagrams through the Catalogue, with the
 * Reading Preference, and keeps them for each return to Home. A `SIGINT`
 * during that read ends the run, exit 0, nothing written; what the read
 * settles to after is not heard.
 *
 * Its endings, each once the screen is restored:
 *
 * - the Catalogue cannot be read for the banner's names: before anything
 *   is drawn, `hexagram: the Scripture Catalogue cannot be read`, exit 1;
 * - quit from the menu, by `Escape`, `Ctrl+C` or a `SIGINT`: exit 0,
 *   nothing more written;
 * - an item's run `interrupted`, or a `SIGINT` the run heard while that
 *   item was in hand: exit 0, nothing more written;
 * - an item's run ends with exit 1, its line already written, its screen
 *   gone by itself among them: Home is not mounted again, exit 1;
 * - stdin ends or cannot be read, or stdout cannot be written, on the
 *   menu: `hexagram: stdin cannot be read`, or its stdout line, exit 1;
 * - the menu's screen goes by itself or fails as it is drawn, before or
 *   after a stream's ending: the stream's line, if any, then
 *   `hexagram: the screen failed`, exit 1;
 * - an error that is no port's failure, thrown by the names' read or by
 *   an item's run: thrown.
 *
 * Home reads no port but the Catalogue, and that only for the banner's
 * names, before its menu: the Journal, the Clock and the Random Source
 * are each read only by the item that needs it. The banner's `random`
 * is the run's own, drawn from `node:crypto`, not the Random Source port
 * (ADR-0037).
 */

/** The options that shape Home and the items it opens, as `hexagram` parsed them. */
export interface HomeOptions {
  /** The terminal table's mode for Home: no colour under `NO_COLOR`. */
  readonly mode: 'full-screen' | 'full-screen, no colour, typed input'
  /** `--numeric-input`: typed input for the two casting items with a slider. */
  readonly numericInput: boolean
  /** `--wrap-width`, 120 when not given: for the three casting items only. */
  readonly wrapWidth: number
  /** `--slider-sweep-ms`, `--cast-bounce-ms` and `--cast-reveal-ms`. */
  readonly automaticPace: Omit<PlaybackPace, 'settledHoldMs'>
  /** `--slider-sweep-ms`. */
  readonly virtualPace: Omit<VirtualPace, 'pickShownMs'>
  /** `--manual-reveal-ms`. */
  readonly physicalPace: PhysicalPace
  /** `--banner-interval-ms`, 2160 when not given. */
  readonly bannerIntervalMs: number
}

/** `hexagram` full-screen: Home, each item it opens, then its ending. */
export async function homeFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: HomeOptions,
): Promise<ExitCode> {
  let interrupted = false
  // Settles the names' read, or the menu's wait, while either is under way.
  let interruptHeard: (() => void) | undefined
  const interrupt = (): void => {
    interrupted = true
    interruptHeard?.()
  }
  io.signals.on('SIGINT', interrupt)
  try {
    const reading = bannerNamesRead(ports.scriptureCatalogue, preference)
    reading.catch(notHeard)
    let names
    try {
      names = await Promise.race([
        reading,
        new Promise<undefined>((settle) => {
          interruptHeard = () => {
            settle(undefined)
          }
        }),
      ])
    } catch (error) {
      if (!(error instanceof CatalogueFailureError)) throw error
      io.stderr.write(
        `${portFailureLine(command, 'the Scripture Catalogue cannot be read')}\n`,
      )
      return 1
    }
    interruptHeard = undefined
    if (names === undefined) return 0
    let focus: HomeItem | undefined
    for (;;) {
      if (interrupted) return 0
      const ending = await menu(io, options, names, focus, (settle) => {
        interruptHeard = settle
      })
      interruptHeard = undefined
      if (ending.by === 'interrupt') return 0
      if (ending.by === 'failed') {
        for (const line of ending.lines) io.stderr.write(`${line}\n`)
        return 1
      }
      const home = ending.ending
      if (home.ending === 'quit') return 0
      // A SIGINT heard as the menu was taken down: the item is not opened.
      if (interrupted) return 0
      const outcome = await opened(home.item, io, ports, preference, options)
      if (outcome.exitCode === 1) return 1
      if (outcome.interrupted || interrupted) return 0
      focus = home.item
    }
  } finally {
    io.signals.off('SIGINT', interrupt)
  }
}

const command = 'hexagram'

/** The names' read's rejection once a `SIGINT` has ended the run. */
function notHeard(): void {}

/**
 * The banner's beat: fixed, since `--banner-interval-ms` sets only each
 * half (CLI manual, section 7).
 */
const bannerBeatMs = 108

/**
 * A number in `[0, 1)` from `node:crypto`: 47 random bits, within
 * `randomInt`'s range.
 */
const cryptoRandom: BannerRandom = () => randomInt(2 ** 47) / 2 ** 47

/**
 * Each Hexagram's number and names, read once through the Catalogue, a
 * failure of its own thrown as a `CatalogueFailureError`.
 */
async function bannerNamesRead(
  catalogue: ScriptureCatalogue,
  preference: ReadingPreference,
): Promise<(hexagram: Hexagram) => BannerNames | undefined> {
  const ports = { scriptureCatalogue: namingCatalogueFailure(catalogue) }
  const read = await Promise.all(
    hexagramTable.map(async ({ figure }) => {
      const [number, names] = await Promise.all([
        lookUpReceivedSequenceNumber(ports, figure),
        lookUpHexagramNames(ports, figure, preference),
      ])
      return [
        figure.join(' '),
        { number, names: names.map(({ name }) => name) },
      ] as const
    }),
  )
  const byFigure = new Map<string, BannerNames>(read)
  return (hexagram) => byFigure.get(hexagram.join(' '))
}

/**
 * How the menu ended: as Home ended, by a `SIGINT`, or failed, by a
 * stream's ending or the screen gone by itself, with the lines to write.
 */
type MenuEnding =
  | {
      readonly by: 'home'
      readonly ending: Exclude<HomeEnding, { readonly ending: 'screen failed' }>
    }
  | { readonly by: 'interrupt' }
  | { readonly by: 'failed'; readonly lines: readonly string[] }

/** What the menu heard first. */
type MenuHeard =
  | Exclude<MenuEnding, { readonly by: 'failed' }>
  | { readonly by: 'stream'; readonly line: string }
  | { readonly by: 'gone' }

/**
 * Home's menu, `focus` focused, its banner named by `names`: mounted,
 * heard until it ends, a stream does or its screen goes by itself, then
 * taken down, every listener it added removed. `interrupted` is handed
 * the settle a `SIGINT` the run hears ends the menu with.
 */
async function menu(
  io: CommandIo,
  options: HomeOptions,
  names: (hexagram: Hexagram) => BannerNames | undefined,
  focus: HomeItem | undefined,
  interrupted: (settle: () => void) => void,
): Promise<MenuEnding> {
  const colour = options.mode === 'full-screen'
  // The first ending wins: Home's own, a stream's, a SIGINT's, or the
  // screen gone by itself.
  let settle: ((ending: MenuHeard) => void) | undefined
  const ended = new Promise<MenuHeard>((settled) => {
    settle = settled
  })
  interrupted(() => {
    settle?.({ by: 'interrupt' })
  })
  const streams = watchingStreams(io, command, (line) => {
    settle?.({ by: 'stream', line })
  })
  const screen = hearingTheScreen(() => {
    settle?.({ by: 'gone' })
  })
  try {
    const mounted = io.mountFullScreen(
      {
        mode: options.mode,
        viewer: createElement(Home, {
          focus,
          colour,
          // A still banner under `NO_COLOR`, as the mode says.
          animated: colour,
          random: cryptoRandom,
          bannerPace: {
            halfMs: options.bannerIntervalMs,
            beatMs: bannerBeatMs,
          },
          names,
          signals: io.signals,
          onEnd: (ending) => {
            // The menu failing as it is drawn is the screen gone.
            if (ending.ending === 'screen failed') screen.goneByItself()
            else settle?.({ by: 'home', ending })
          },
        }),
      },
      screen.goneByItself,
    )
    const heard = await ended
    screen.takenDown()
    await mounted.unmount()
    if (heard.by !== 'stream' && heard.by !== 'gone') return heard
    const lines = heard.by === 'stream' ? [heard.line] : []
    if (screen.hasGone()) lines.push(screenFailedLine(command))
    return { by: 'failed', lines }
  } finally {
    streams.release()
  }
}

/**
 * The item chosen, opened by its own command's full-screen run with the
 * options that command takes, Home's own ports passed on as they are.
 */
function opened(
  item: HomeItem,
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: HomeOptions,
): Promise<FullScreenOutcome> {
  // The two casting items with a slider take typed input under `NO_COLOR`
  // or with `--numeric-input`, as their own commands' table does.
  const castingMode =
    options.mode === 'full-screen' && !options.numericInput
      ? 'full-screen'
      : 'full-screen, typed input'
  switch (item) {
    case 'virtual':
      return interactiveFullScreenRun(io, ports, preference, {
        mode: castingMode,
        wrapWidth: options.wrapWidth,
        pace: options.virtualPace,
        escapeTo: 'Home',
      })
    case 'automatic':
      return randomFullScreenRun(io, ports, preference, {
        mode: castingMode,
        wrapWidth: options.wrapWidth,
        pace: options.automaticPace,
        escapeTo: 'Home',
      })
    case 'physical':
      return manualFullScreenRun(io, ports, preference, {
        mode: options.mode,
        wrapWidth: options.wrapWidth,
        pace: options.physicalPace,
        escapeTo: 'Home',
      })
    case 'record':
      return recordFullScreenRun(io, ports, preference, options.mode, {
        escapeTo: 'Home',
      })
    case 'browse':
      return historyFullScreenRun(io, ports, preference, options.mode, {
        escapeTo: 'Home',
      })
    case 'explore':
      return playgroundFullScreenRun(io, ports, preference, options.mode, {
        escapeTo: 'Home',
      })
  }
}
