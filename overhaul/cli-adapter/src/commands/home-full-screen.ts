import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type {
  PhysicalPace,
  PlaybackPace,
  VirtualPace,
} from '#src/viewer/playback-pace.js'

/*
 * `hexagram`'s Home full-screen (CLI manual, sections 6.1 and 6.2): the
 * run mounts Home, waits for it to end, takes it down, and opens what was
 * chosen by handing the terminal to that item's own full-screen run, the
 * one its command runs; when that run ends with exit 0, Home is mounted
 * again with the item focused. Each item is its command, unchanged, with
 * its own endings and lines:
 *
 * - Cast a Consultation · Virtual Division: `interactiveFullScreenRun`;
 * - Cast a Consultation · Automatic Division: `randomFullScreenRun`;
 * - Cast a Consultation · Physical Division: `manualFullScreenRun`,
 *   chosen only on a terminal at least 32 rows tall;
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
 * mode. Each gets `--wrap-width` and the Reading Preference.
 *
 * Quitting an item, by whatever its own command quits by, `Escape` or
 * `Ctrl+C`, ends that run with exit 0, and so returns to Home's menu;
 * its lines, a kept line among them, are written to stderr below the
 * restored terminal as that run ends, before Home is mounted again.
 *
 * Its endings, each once the screen is restored:
 *
 * - quit from the menu, by `Escape`, `Ctrl+C` or a `SIGINT`: exit 0,
 *   nothing more written;
 * - an item's run ends with exit 1, its line already written: Home is
 *   not mounted again, exit 1;
 * - stdin ends or cannot be read, or stdout cannot be written, on the
 *   menu: `hexagram: stdin cannot be read`, or its stdout line, exit 1;
 * - an error that is no port's failure, on the menu or thrown by an
 *   item's run: thrown, the first one met.
 *
 * Home itself reads no port: the Journal, the Clock, the Random Source
 * and the Catalogue are each read only by the item that needs it.
 */

/** The options that shape Home and the items it opens, as `hexagram` parsed them. */
export interface HomeOptions {
  /** The terminal table's mode for Home: no colour under `NO_COLOR`. */
  readonly mode: 'full-screen' | 'full-screen, no colour, typed input'
  /** `--numeric-input`: typed input for the two casting items with a slider. */
  readonly numericInput: boolean
  /** `--wrap-width`, 120 when not given. */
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
export function homeFullScreenRun(
  io: CommandIo,
  ports: CommandPorts,
  preference: ReadingPreference,
  options: HomeOptions,
): Promise<ExitCode> {
  throw new Error('not built', { cause: { io, ports, preference, options } })
}
