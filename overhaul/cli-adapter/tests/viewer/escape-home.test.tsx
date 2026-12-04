import type { ConsultationStore } from '@hexagram/application/consultation-store'
import { isConsultationId } from '@hexagram/consultation-journal/consultation-id'
import { isDay } from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type {
  CommandIo,
  CommandPorts,
  ExitCode,
} from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import { historyFullScreenRun } from '#src/commands/history-full-screen.js'
import {
  homeFullScreenRun,
  type HomeOptions,
} from '#src/commands/home-full-screen.js'
import { interactiveFullScreenRun } from '#src/commands/interactive-full-screen.js'
import { manualFullScreenRun } from '#src/commands/manual-full-screen.js'
import { playgroundFullScreenRun } from '#src/commands/playground-full-screen.js'
import { randomFullScreenRun } from '#src/commands/random-full-screen.js'
import { homeItems, type HomeItem } from '#src/viewer/home-flow.js'
import { homeItemLabels } from '#src/viewer/home-wording.js'
import { recordTitle } from '#src/viewer/journal-wording.js'
import {
  keepFailedLine,
  keepingLine,
  stripText,
  tooShortNotice,
  transcriptionTitle,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
  confirmationShown,
  fullScreenTerminal,
  withKeepHeld,
  type Terminal,
} from '../support/full-screen-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  BACKSPACE,
  CTRL_C,
  ENTER,
  ESCAPE,
  SPACE,
  TAB,
} from '../support/keystrokes.js'
import { xZhiXCounts, type TypedCounts } from '../support/physical-casting.js'
import {
  idDraws,
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
  unwritableJournal as unwritableJournalIn,
} from '../support/plain-casting-ports.js'
import { lineCell, lineRowIn } from '../support/playground-panes.js'
import { allDraws, xZhiX } from '../support/x-zhi-x-cast.js'

// `Esc` named by where it goes (CLI manual, sections 6.1, 6.2, 6.6 and
// 6.8): on a screen opened from Home, `Escape` returns to Home wherever it
// would otherwise quit, so the key line names it `Home`, the kept
// Readout's line included, and a confirmation `Escape` opens says that
// confirming returns to Home. One that `Ctrl+C` or a SIGINT opens keeps
// its own wording, as `Ctrl+C` quits Home too. Where `Escape` goes back to
// a parent screen, the key line says so as it does today. The same screen
// opened by its own command's run says what it says today, byte for byte.
//
// Each row opens a casting screen, the Journal, Record or the Playground
// one of two ways: through `homeFullScreenRun`, its menu's item chosen,
// or through the item's own full-screen run, called as its command calls
// it. Record has no command of its own; its form is also reached from the
// Journal by `r`. The ports
// are the real Markdown Store over a Journal in a fresh folder under the
// system's temporary directory, the bundled Catalogue, and a Clock and a
// Random Source scripted to give X之X. Every key waits for a witness
// (ADR-0012); every Query is invented; no bin is run.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

afterEach(removeTemporaryJournals)

const temporaryJournal = () => temporaryJournalIn('escape-home-')
const unwritableJournal = () => unwritableJournalIn('escape-home-')

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

type Origin = 'Home' | 'its own command'
type CastingItem = Extract<HomeItem, 'automatic' | 'virtual' | 'physical'>

const origins: readonly Origin[] = ['Home', 'its own command']
const castingItems: readonly CastingItem[] = [
  'automatic',
  'virtual',
  'physical',
]

/** What each casting screen says, by where it was opened from. */
interface Wording {
  readonly query: string
  readonly automaticSlider: string
  readonly automaticTyped: string
  readonly virtualSlider: string
  readonly virtualTyped: string
  readonly physicalTranscribing: string
  readonly physicalRetractable: string
  readonly physicalResolved: string
  readonly physicalTooShort: string
  readonly readout: string
  readonly keepFailed: string
  /** The three confirmations, as `Escape` opens them. */
  readonly leaveQuery: ConfirmationWording
  readonly abandonCasting: ConfirmationWording
  readonly discardConsultation: ConfirmationWording
}

/** Today's wording, kept by a screen its own command opens. */
const standalone: Wording = {
  query: 'Esc: quit   Ctrl+C: quit',
  automaticSlider: 'Space: skip   </>: pan   Esc: quit   Ctrl+C: quit',
  automaticTyped: 'Space: skip   Esc: quit   Ctrl+C: quit',
  virtualSlider: 'Space: divide   </>: pan   Esc: quit   Ctrl+C: quit',
  virtualTyped: 'Enter: divide   Esc: quit   Ctrl+C: quit',
  physicalTranscribing:
    'Enter: commit   Tab/Shift+Tab: count   ?: help   </>: pan   Esc: quit   Ctrl+C: quit',
  physicalRetractable:
    'Enter: commit   Tab/Shift+Tab: count   Ctrl+R: retract Line   ?: help   </>: pan   Esc: quit   Ctrl+C: quit',
  physicalResolved: 'Enter: go on   Esc: quit   Ctrl+C: quit',
  physicalTooShort: 'Esc: quit   Ctrl+C: quit',
  readout: 'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc quit',
  keepFailed: 'r retry · Tab switch · ↑↓ scroll · </> pan · Esc discard',
  leaveQuery: {
    title: 'Discard this Query?',
    body: [
      'The Query typed has not been cast.',
      'Confirming will discard it and quit.',
    ],
    prompt: 'Press Y to discard · N to keep typing',
  },
  abandonCasting: {
    title: 'Discard this Consultation?',
    body: [
      'The Casting in progress has not been kept.',
      'Confirming will discard it and quit.',
    ],
    prompt: 'Press Y to discard · N to keep casting',
  },
  discardConsultation: {
    title: 'Discard this Consultation?',
    body: [
      'It could not be kept in the Journal.',
      'Confirming quits without keeping it.',
    ],
    prompt: 'Press Y to discard · N to go back',
  },
}

/**
 * From Home: `Esc` named `Home` in each line's own layout; in each box
 * `Escape` opens, only the line saying where `Y` goes changes. The failed
 * keep's `Esc discard` names the box it opens, so it stays.
 */
const fromHome: Wording = {
  query: 'Esc: Home   Ctrl+C: quit',
  automaticSlider: 'Space: skip   </>: pan   Esc: Home   Ctrl+C: quit',
  automaticTyped: 'Space: skip   Esc: Home   Ctrl+C: quit',
  virtualSlider: 'Space: divide   </>: pan   Esc: Home   Ctrl+C: quit',
  virtualTyped: 'Enter: divide   Esc: Home   Ctrl+C: quit',
  physicalTranscribing:
    'Enter: commit   Tab/Shift+Tab: count   ?: help   </>: pan   Esc: Home   Ctrl+C: quit',
  physicalRetractable:
    'Enter: commit   Tab/Shift+Tab: count   Ctrl+R: retract Line   ?: help   </>: pan   Esc: Home   Ctrl+C: quit',
  physicalResolved: 'Enter: go on   Esc: Home   Ctrl+C: quit',
  physicalTooShort: 'Esc: Home   Ctrl+C: quit',
  readout: 'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc Home',
  keepFailed: 'r retry · Tab switch · ↑↓ scroll · </> pan · Esc discard',
  leaveQuery: {
    title: 'Discard this Query?',
    body: [
      'The Query typed has not been cast.',
      'Confirming will discard it and return to Home.',
    ],
    prompt: 'Press Y to discard · N to keep typing',
  },
  abandonCasting: {
    title: 'Discard this Consultation?',
    body: [
      'The Casting in progress has not been kept.',
      'Confirming will discard it and return to Home.',
    ],
    prompt: 'Press Y to discard · N to keep casting',
  },
  discardConsultation: {
    title: 'Discard this Consultation?',
    body: [
      'It could not be kept in the Journal.',
      'Confirming returns to Home without keeping it.',
    ],
    prompt: 'Press Y to discard · N to go back',
  },
}

const wordingFrom: Record<Origin, Wording> = {
  Home: fromHome,
  'its own command': standalone,
}

/** The `Esc` fragment the other origin's lines carry, never drawn here. */
const otherEscape: Record<Origin, readonly string[]> = {
  Home: ['Esc: quit', 'Esc quit'],
  'its own command': ['Esc: Home', 'Esc Home'],
}

/** The confirmation's wording, and none of the other variant's lines. */
async function boxShown(
  screen: MountedScreen,
  shown: ConfirmationWording,
  other: ConfirmationWording,
): Promise<void> {
  await confirmationShown(screen, shown)
  for (const row of [...other.body, other.prompt])
    if (!shown.body.includes(row) && row !== shown.prompt)
      expect(screen.plain()).not.toContain(row)
}

/** The key line drawn, and no `Esc` fragment of the other origin. */
async function keyLineShown(
  screen: MountedScreen,
  origin: Origin,
  keyLine: string,
): Promise<void> {
  await waitFor(() => expect(screen.plain()).toContain(keyLine))
  for (const fragment of otherEscape[origin])
    expect(screen.plain()).not.toContain(fragment)
}

// --- Opening a casting screen ------------------------------------------------

const homeOptions: HomeOptions = {
  mode: 'full-screen',
  numericInput: false,
  wrapWidth: 120,
  // Each Round's playback, Pick or resolved Round held long enough to read.
  automaticPace: {
    sliderSweepMs: 1800,
    castBounceMs: 1500,
    castRevealMs: 100_000,
  },
  virtualPace: { sliderSweepMs: 1800 },
  physicalPace: { revealMs: 100_000 },
  bannerIntervalMs: 2160,
}

interface Opened {
  readonly origin: Origin
  readonly item: HomeItem
  readonly terminal: Terminal
  readonly screens: RecordingMount
  /** The item's screen. */
  readonly screen: MountedScreen
  readonly settled: Promise<PromiseSettledResult<ExitCode | FullScreenOutcome>>
}

function portsOver(journalFolder: string): CommandPorts {
  return recordingPorts(
    { journalFolder },
    { moment: xZhiX.divinedAt, draws: allDraws },
    [],
  )
}

/** Waits for the `index`th screen mounted (0 first) and its keys. */
async function screenAt(
  opened: Pick<Opened, 'screens' | 'settled' | 'terminal'>,
  index: number,
): Promise<MountedScreen> {
  const screen = await Promise.race([
    waitFor(() => {
      const each = opened.screens.screens[index]
      if (each === undefined) throw new Error(`no screen ${String(index)}`)
      return each
    }),
    opened.settled.then((outcome) => {
      throw new Error(
        `the run ended before screen ${String(index)}: ${JSON.stringify(outcome)} ${opened.terminal.stderr()}`,
      )
    }),
  ])
  await waitForReady(screen.onReady)
  return screen
}

function focusedIn(plain: string): HomeItem | undefined {
  const markers = homeItems.map((item) => {
    const label = homeItemLabels[item]
    const row = plain.split('\n').find((each) => each.includes(label)) ?? ''
    return row.slice(0, row.indexOf(label)).trim()
  })
  const marked = homeItems.filter(
    (_item, index) =>
      markers.filter((marker) => marker === markers[index]).length === 1,
  )
  return marked.length === 1 ? marked[0] : undefined
}

/**
 * Opens `item`'s casting screen: through Home's menu, or by the run its
 * own command calls, with the options Home would pass it, and typed input
 * for the two casting items with a slider when `typed`.
 */
function open(
  origin: Origin,
  item: CastingItem,
  options: { readonly ports: CommandPorts; readonly typed?: boolean },
): Promise<Opened> {
  const typed = options.typed ?? false
  const castingMode = typed ? 'full-screen, typed input' : 'full-screen'
  const ownRun = (io: CommandIo): Promise<FullScreenOutcome> => {
    switch (item) {
      case 'automatic':
        return randomFullScreenRun(
          io,
          options.ports,
          defaultReadingPreference,
          {
            mode: castingMode,
            wrapWidth: homeOptions.wrapWidth,
            pace: homeOptions.automaticPace,
          },
        )
      case 'virtual':
        return interactiveFullScreenRun(
          io,
          options.ports,
          defaultReadingPreference,
          {
            mode: castingMode,
            wrapWidth: homeOptions.wrapWidth,
            pace: homeOptions.virtualPace,
          },
        )
      case 'physical':
        return manualFullScreenRun(
          io,
          options.ports,
          defaultReadingPreference,
          {
            mode: homeOptions.mode,
            wrapWidth: homeOptions.wrapWidth,
            pace: homeOptions.physicalPace,
          },
        )
    }
  }
  return openThrough(origin, item, ownRun, {
    ports: options.ports,
    numericInput: typed,
  })
}

/**
 * Opens `item` through Home's menu, Home's numeric input as given, or by
 * `ownRun`, the run its own command calls, on a terminal of 220×40.
 */
async function openThrough(
  origin: Origin,
  item: HomeItem,
  ownRun: (io: CommandIo) => Promise<FullScreenOutcome>,
  options: { readonly ports: CommandPorts; readonly numericInput: boolean },
): Promise<Opened> {
  const log: string[] = []
  const screens = recordingMount({ columns: 220, rows: 40 }, log)
  recordingMounts.push(screens)
  const terminal = fullScreenTerminal({}, screens, log)
  const settled = Promise.allSettled([
    Promise.resolve().then(
      (): Promise<ExitCode | FullScreenOutcome> =>
        origin === 'Home'
          ? homeFullScreenRun(
              terminal.io,
              options.ports,
              defaultReadingPreference,
              { ...homeOptions, numericInput: options.numericInput },
            )
          : ownRun(terminal.io),
    ),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  const opening = { screens, settled, terminal }
  if (origin === 'Home') {
    const home = await screenAt(opening, 0)
    const downs = homeItems.indexOf(item)
    for (let down = 0; down < downs; down += 1) {
      home.stdin.write(ARROW_DOWN)
      await yieldMacrotask()
    }
    await waitFor(() => expect(focusedIn(home.plain())).toBe(item))
    home.stdin.write(ENTER)
  }
  const screen = await screenAt(opening, origin === 'Home' ? 1 : 0)
  return { origin, item, terminal, screens, screen, settled }
}

/**
 * The run's outcome once it ends, having left no listener, heard every
 * stream error and taken every screen down.
 */
async function outcomeOf(
  opened: Opened,
): Promise<ExitCode | FullScreenOutcome> {
  const outcome = await opened.settled
  expect(opened.terminal.listening()).toEqual({
    stdinData: 0,
    stdinEnd: 0,
    stdinError: 0,
    stdoutError: 0,
    stdoutResize: 0,
    stderrError: 0,
    stderrResize: 0,
    interrupt: 0,
  })
  expect(opened.terminal.unheardErrors()).toBe(0)
  expect(opened.screens.screens.every((each) => each.unmounted())).toBe(true)
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

/**
 * After `Escape` left the casting screen: from Home, Home's menu again
 * with the item focused, then quit by `Escape`, exit 0; on its own, the
 * run quit by `Escape`.
 */
async function leftByEscape(opened: Opened): Promise<void> {
  if (opened.origin === 'Home') {
    const again = await screenAt(opened, 2)
    expect(opened.screen.unmounted()).toBe(true)
    expect(focusedIn(again.plain())).toBe(opened.item)
    again.stdin.write(ESCAPE)
    expect(await outcomeOf(opened)).toBe(0)
  } else
    expect(await outcomeOf(opened)).toEqual({
      exitCode: 0,
      interrupted: false,
    })
}

/** After `Ctrl+C` or a SIGINT, from Home: Home quits too, never drawn again. */
async function homeQuit(opened: Opened): Promise<void> {
  expect(await outcomeOf(opened)).toBe(0)
  expect(opened.screens.screens).toHaveLength(2)
  expect(opened.terminal.stderr()).toBe('')
}

/** Answers `Y` to the confirmation open now, whatever its wording. */
async function confirmed(
  screen: MountedScreen,
  wording: ConfirmationWording,
): Promise<void> {
  await waitFor(() => expect(screen.plain()).toContain(wording.title))
  await waitFor(() =>
    expect(screen.onConfirmationReady.mock.calls.length).toBeGreaterThan(0),
  )
  screen.stdin.write('y')
}

// --- Driving a Casting ------------------------------------------------------

async function typeQuery(screen: MountedScreen, query: string): Promise<void> {
  screen.stdin.write(query)
  await waitFor(() => expect(screen.plain()).toContain(query))
}

/** Waits for Physical Division's form for a Round, nothing typed. */
async function formAwaited(
  screen: MountedScreen,
  line: 1 | 2,
  round: 1 | 2 | 3,
): Promise<void> {
  await waitFor(() => {
    expect(screen.plain()).toContain(transcriptionTitle(line, round))
    expect(screen.plain()).toContain(stripText({ strip: 'complete' }))
  })
  // Ink binds the newly drawn form's keys in a passive effect.
  await yieldMacrotask()
}

/** Types X之X's Query and enters it, then waits for the first Round. */
async function begin(opened: Opened): Promise<void> {
  await typeQuery(opened.screen, xZhiX.query)
  opened.screen.stdin.write(ENTER)
  await (opened.item === 'physical'
    ? formAwaited(opened.screen, 1, 1)
    : waitForReady(opened.screen.onRoundReady))
}

async function typeCounts(
  screen: MountedScreen,
  counts: TypedCounts,
): Promise<void> {
  const typed = [
    counts.pilesLeft,
    counts.remainderLeft,
    counts.pilesRight,
    counts.remainderRight,
  ]
  for (const [index, count] of typed.entries()) {
    if (index > 0) {
      screen.stdin.write(TAB)
      await yieldMacrotask()
    }
    screen.stdin.write(count)
    await yieldMacrotask()
  }
  await waitFor(() =>
    expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
  )
}

/** Automatic Division with typed input: cast, then skip to the keep. */
async function castAndSkip(opened: Opened): Promise<void> {
  await begin(opened)
  opened.screen.stdin.write(SPACE)
}

// --- The key lines -----------------------------------------------------------

describe.each(origins)('opened from %s: the key lines', (origin) => {
  const wording = wordingFrom[origin]

  it.each(castingItems)(
    '%s: the Query box’s key line; Escape on an empty Query leaves at once',
    async (item) => {
      const opened = await open(origin, item, {
        ports: portsOver(await temporaryJournal()),
      })
      await keyLineShown(opened.screen, origin, wording.query)
      opened.screen.stdin.write(ESCAPE)
      await leftByEscape(opened)
    },
  )

  it.each([
    { typed: false, line: wording.automaticSlider, shown: 'the slider' },
    { typed: true, line: wording.automaticTyped, shown: 'typed input' },
  ])(
    'automatic, with $shown: the key line while the Casting plays back',
    async ({ typed, line }) => {
      const opened = await open(origin, 'automatic', {
        ports: portsOver(await temporaryJournal()),
        typed,
      })
      await begin(opened)
      await keyLineShown(opened.screen, origin, line)
      opened.screen.stdin.write(ESCAPE)
      await confirmed(opened.screen, wording.abandonCasting)
      await leftByEscape(opened)
    },
  )

  it.each([
    { typed: false, line: wording.virtualSlider, shown: 'the slider' },
    { typed: true, line: wording.virtualTyped, shown: 'typed input' },
  ])(
    'virtual, with $shown: the key line while the user divides',
    async ({ typed, line }) => {
      const opened = await open(origin, 'virtual', {
        ports: portsOver(await temporaryJournal()),
        typed,
      })
      await begin(opened)
      await keyLineShown(opened.screen, origin, line)
      opened.screen.stdin.write(ESCAPE)
      await confirmed(opened.screen, wording.abandonCasting)
      await leftByEscape(opened)
    },
  )

  it('physical: transcribing, a resolved Round, then a Line that can be retracted', async () => {
    const opened = await open(origin, 'physical', {
      ports: portsOver(await temporaryJournal()),
    })
    await begin(opened)
    await keyLineShown(opened.screen, origin, wording.physicalTranscribing)

    await typeCounts(opened.screen, xZhiXCounts(1))
    opened.screen.stdin.write(ENTER)
    await keyLineShown(opened.screen, origin, wording.physicalResolved)

    await yieldMacrotask()
    opened.screen.stdin.write(ENTER)
    await formAwaited(opened.screen, 1, 2)
    await keyLineShown(opened.screen, origin, wording.physicalRetractable)

    opened.screen.stdin.write(ESCAPE)
    await confirmed(opened.screen, wording.abandonCasting)
    await leftByEscape(opened)
  })

  it('physical: the notice that the terminal is too short', async () => {
    const opened = await open(origin, 'physical', {
      ports: portsOver(await temporaryJournal()),
    })
    await begin(opened)
    opened.screen.resizeTo(220, 28)
    await waitFor(() => {
      for (const row of tooShortNotice(28))
        expect(opened.screen.plain()).toContain(row)
    })
    await keyLineShown(opened.screen, origin, wording.physicalTooShort)

    opened.screen.stdin.write(ESCAPE)
    await confirmed(opened.screen, wording.abandonCasting)
    await leftByEscape(opened)
  })

  it('automatic: the Readout’s key line once kept; Escape leaves at once', async () => {
    const opened = await open(origin, 'automatic', {
      ports: portsOver(await temporaryJournal()),
      typed: true,
    })
    await castAndSkip(opened)
    await keyLineShown(opened.screen, origin, wording.readout)
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('automatic: no key line while the Consultation is kept', async () => {
    const held = withKeepHeld(portsOver(await temporaryJournal()))
    const opened = await open(origin, 'automatic', {
      ports: held.ports,
      typed: true,
    })
    await castAndSkip(opened)
    await held.started
    await waitFor(() => expect(opened.screen.plain()).toContain(keepingLine))
    expect(opened.screen.plain()).not.toContain('Esc')
    held.release()
    await waitFor(() =>
      expect(opened.screen.plain()).toContain(wording.readout),
    )
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('automatic: the failed keep’s key line, unchanged', async () => {
    const opened = await open(origin, 'automatic', {
      ports: portsOver(await unwritableJournal()),
      typed: true,
    })
    await castAndSkip(opened)
    await waitFor(() => expect(opened.screen.plain()).toContain(keepFailedLine))
    await keyLineShown(opened.screen, origin, wording.keepFailed)
    opened.screen.stdin.write(ESCAPE)
    await confirmed(opened.screen, wording.discardConsultation)
    await leftByEscape(opened)
  })
})

// --- The confirmations `Escape` opens -----------------------------------------

describe.each(origins)(
  'opened from %s: each confirmation Escape opens',
  (origin) => {
    const wording = wordingFrom[origin]
    const other = wordingFrom[origin === 'Home' ? 'its own command' : 'Home']

    it.each(castingItems)(
      '%s: a typed Query asks first (leaveQuery); Y leaves',
      async (item) => {
        const opened = await open(origin, item, {
          ports: portsOver(await temporaryJournal()),
        })
        await typeQuery(
          opened.screen,
          'Will the invented mill at Harrowby turn?',
        )
        opened.screen.stdin.write(ESCAPE)
        await boxShown(opened.screen, wording.leaveQuery, other.leaveQuery)
        opened.screen.stdin.write('y')
        await leftByEscape(opened)
      },
    )

    it.each(castingItems)(
      '%s: a Casting in progress asks first (abandonCasting); Y leaves',
      async (item) => {
        const opened = await open(origin, item, {
          ports: portsOver(await temporaryJournal()),
          typed: true,
        })
        await begin(opened)
        opened.screen.stdin.write(ESCAPE)
        await boxShown(
          opened.screen,
          wording.abandonCasting,
          other.abandonCasting,
        )
        opened.screen.stdin.write('y')
        await leftByEscape(opened)
      },
    )

    it('automatic: a failed keep asks first (discardConsultation); Y leaves', async () => {
      const opened = await open(origin, 'automatic', {
        ports: portsOver(await unwritableJournal()),
        typed: true,
      })
      await castAndSkip(opened)
      await waitFor(() =>
        expect(opened.screen.plain()).toContain(keepFailedLine),
      )
      opened.screen.stdin.write(ESCAPE)
      await boxShown(
        opened.screen,
        wording.discardConsultation,
        other.discardConsultation,
      )
      opened.screen.stdin.write('y')
      await leftByEscape(opened)
    })
  },
)

// --- From Home, `Ctrl+C` and a SIGINT ------------------------------------------

const interrupting = [
  {
    key: 'Ctrl+C',
    act: (opened: Opened) => {
      opened.screen.stdin.write(CTRL_C)
    },
  },
  {
    key: 'a SIGINT',
    act: (opened: Opened) => {
      opened.terminal.interrupt()
    },
  },
] as const

describe('opened from Home: Ctrl+C and a SIGINT', () => {
  it.each(interrupting)(
    '$key on an empty Query quits Home too: exit 0, nothing written, Home not drawn again',
    async ({ act }) => {
      const opened = await open('Home', 'automatic', {
        ports: portsOver(await temporaryJournal()),
      })
      act(opened)
      await homeQuit(opened)
    },
  )

  it.each(
    castingItems.flatMap((item) =>
      interrupting.map((each) => ({ item, ...each })),
    ),
  )(
    '$item: $key on a typed Query asks today’s leaveQuery; Y quits Home too',
    async ({ item, act }) => {
      const opened = await open('Home', item, {
        ports: portsOver(await temporaryJournal()),
      })
      await typeQuery(opened.screen, 'Will the invented mill at Harrowby turn?')
      act(opened)
      await boxShown(opened.screen, standalone.leaveQuery, fromHome.leaveQuery)
      opened.screen.stdin.write('y')
      await homeQuit(opened)
    },
  )

  it.each(
    castingItems.flatMap((item) =>
      interrupting.map((each) => ({ item, ...each })),
    ),
  )(
    '$item: $key during a Casting asks today’s abandonCasting; Y quits Home too',
    async ({ item, act }) => {
      const opened = await open('Home', item, {
        ports: portsOver(await temporaryJournal()),
        typed: true,
      })
      await begin(opened)
      act(opened)
      await boxShown(
        opened.screen,
        standalone.abandonCasting,
        fromHome.abandonCasting,
      )
      opened.screen.stdin.write('y')
      await homeQuit(opened)
    },
  )

  it.each(interrupting)(
    'automatic: $key on a failed keep asks today’s discardConsultation; Y quits Home too',
    async ({ act }) => {
      const opened = await open('Home', 'automatic', {
        ports: portsOver(await unwritableJournal()),
        typed: true,
      })
      await castAndSkip(opened)
      await waitFor(() =>
        expect(opened.screen.plain()).toContain(keepFailedLine),
      )
      act(opened)
      await boxShown(
        opened.screen,
        standalone.discardConsultation,
        fromHome.discardConsultation,
      )
      opened.screen.stdin.write('y')
      await homeQuit(opened)
    },
  )

  it('the box says what the key that opened it does: Escape, N, then Ctrl+C, N, then Escape', async () => {
    const opened = await open('Home', 'automatic', {
      ports: portsOver(await temporaryJournal()),
    })
    await typeQuery(opened.screen, 'Will the invented mill at Harrowby turn?')
    opened.screen.stdin.write(ESCAPE)
    await boxShown(opened.screen, fromHome.leaveQuery, standalone.leaveQuery)

    opened.screen.stdin.write('n')
    await waitFor(() =>
      expect(opened.screen.plain()).not.toContain(fromHome.leaveQuery.title),
    )
    await yieldMacrotask()
    opened.screen.stdin.write(CTRL_C)
    await waitFor(() =>
      expect(opened.screen.onConfirmationReady).toHaveBeenCalledTimes(2),
    )
    await boxShown(opened.screen, standalone.leaveQuery, fromHome.leaveQuery)

    opened.screen.stdin.write('n')
    await waitFor(() =>
      expect(opened.screen.plain()).not.toContain(fromHome.leaveQuery.title),
    )
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(opened.screen.onConfirmationReady).toHaveBeenCalledTimes(3),
    )
    await boxShown(opened.screen, fromHome.leaveQuery, standalone.leaveQuery)
    opened.screen.stdin.write('y')
    await leftByEscape(opened)
  })
})

// --- The Journal, Record and the Playground ----------------------------------

/** What the Journal, Record and the Playground say, by where they were opened from. */
interface ItemWording {
  readonly journalList: string
  readonly journalEmpty: string
  readonly playgroundLines: string
  readonly playgroundReadout: string
  readonly playgroundTooShort: string
}

/** Today's wording, kept by `hexagram-history` and `hexagram-playground`. */
const itemsStandalone: ItemWording = {
  journalList:
    '↑/↓ nav · PgUp/PgDn page · g/G first/last · Enter load · / filter · r record · ^D delete · Esc quit',
  journalEmpty: 'r record · Esc quit',
  playgroundLines:
    '↑↓ focus · Space flip · ←/→ cycle · 6-9 type · Del erase · r reset · Esc quit',
  playgroundReadout: 'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc quit',
  playgroundTooShort: 'Esc: quit   Ctrl+C: quit',
}

/** From Home: `Esc` named `Home` in each line's own layout. */
const itemsFromHome: ItemWording = {
  journalList:
    '↑/↓ nav · PgUp/PgDn page · g/G first/last · Enter load · / filter · r record · ^D delete · Esc Home',
  journalEmpty: 'r record · Esc Home',
  playgroundLines:
    '↑↓ focus · Space flip · ←/→ cycle · 6-9 type · Del erase · r reset · Esc Home',
  playgroundReadout: 'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc Home',
  playgroundTooShort: 'Esc: Home   Ctrl+C: quit',
}

const itemWordingFrom: Record<Origin, ItemWording> = {
  Home: itemsFromHome,
  'its own command': itemsStandalone,
}

/**
 * Where `Escape` goes back to a parent screen, from either origin: the
 * Journal's filter and its opened Readout, and the Record form the
 * Journal reaches by `r`, its kept Readout and its two boxes.
 */
const backToParent = {
  journalFiltering: 'Esc close filter · Enter load · ^D delete',
  journalReadout:
    'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc back to the Journal',
  recordForm: 'Enter: record   Tab/Shift+Tab: field   Esc: back   Ctrl+C: quit',
  recordReadout:
    'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc back to the Journal',
  discardRecord: {
    title: 'Leave without recording?',
    body: [
      'What is typed has not been kept.',
      'Confirming leaves the form and keeps nothing.',
    ],
    prompt: 'Press Y to discard · N to go on',
  },
  discardRecorded: {
    title: 'Discard this Consultation?',
    body: [
      'It could not be kept in the Journal.',
      'Confirming leaves it without keeping it.',
    ],
    prompt: 'Press Y to discard · N to go back',
  },
} as const satisfies Record<string, string | ConfirmationWording>

/**
 * Record opened from Home: `Esc` named `Home`, its kept Readout's line
 * its own, no longer the Journal's, and in each box `Escape` opens only
 * the line saying where `Y` goes changes. The failed keep's `Esc discard`
 * names the box it opens, so it stays.
 */
const recordFromHome = {
  form: 'Enter: record   Tab/Shift+Tab: field   Esc: Home   Ctrl+C: quit',
  readout: 'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc Home',
  keepFailed: 'r retry · Tab switch · ↑↓ scroll · </> pan · Esc discard',
  discardRecord: {
    title: 'Leave without recording?',
    body: [
      'What is typed has not been kept.',
      'Confirming returns to Home and keeps nothing.',
    ],
    prompt: 'Press Y to discard · N to go on',
  },
  discardRecorded: {
    title: 'Discard this Consultation?',
    body: [
      'It could not be kept in the Journal.',
      'Confirming returns to Home without keeping it.',
    ],
    prompt: 'Press Y to discard · N to go back',
  },
} as const satisfies Record<string, string | ConfirmationWording>

/** The ports the Journal and Record runs take, a Consultation Id's draws enough for each keep. */
function journalPortsOver(
  journalFolder: string,
  keep?: ConsultationStore['keep'],
): CommandPorts {
  const ports = recordingPorts(
    { journalFolder, draws: [...idDraws, ...idDraws] },
    { moment: xZhiX.divinedAt, draws: idDraws },
    [],
  )
  return keep === undefined
    ? ports
    : {
        ...ports,
        consultationStore: { ...ports.consultationStore, keep },
      }
}

const failingKeep: ConsultationStore['keep'] = () =>
  Promise.reject(new Error('an invented write failure'))

const granaryQuery =
  'Should the invented granary at Greyfen Hold be rebuilt before winter?'

/** A Journal holding one invented Recorded Consultation, its Query `granaryQuery`. */
async function journalOfOne(): Promise<string> {
  const journalFolder = await temporaryJournal()
  const id = '01M6E6AHA84T7V2M5N6P0R0003'
  const divinedAt = {
    precision: 'day',
    year: 2026,
    month: 10,
    day: 28,
  } as const
  if (!isConsultationId(id) || !isDay(divinedAt) || !isQuery(granaryQuery))
    throw new Error('an invented Consultation that does not check')
  const granary: RecordedConsultation = {
    origin: 'recorded',
    id,
    query: granaryQuery,
    divinedAt,
    transformation: [9, 7, 7, 7, 7, 7],
  }
  await journalPortsOver(journalFolder).consultationStore.keep(granary)
  return journalFolder
}

/** Opens the Journal through Home's menu or by `hexagram-history`'s run. */
function openJournal(origin: Origin, ports: CommandPorts): Promise<Opened> {
  return openThrough(
    origin,
    'browse',
    (io) =>
      historyFullScreenRun(io, ports, defaultReadingPreference, 'full-screen'),
    { ports, numericInput: false },
  )
}

/** Opens the Playground through Home's menu or by `hexagram-playground`'s run. */
function openPlayground(origin: Origin): Promise<Opened> {
  const ports = portsOver('/nowhere/the-playground-keeps-nothing')
  return openThrough(
    origin,
    'explore',
    (io) =>
      playgroundFullScreenRun(
        io,
        ports,
        defaultReadingPreference,
        'full-screen',
      ),
    { ports, numericInput: false },
  )
}

/** Opens Record through Home's menu: it has no command of its own. */
function openRecord(ports: CommandPorts): Promise<Opened> {
  return openThrough(
    'Home',
    'record',
    () => Promise.reject(new Error('Record has no command of its own')),
    { ports, numericInput: false },
  )
}

async function press(
  screen: MountedScreen,
  ...keys: readonly string[]
): Promise<void> {
  for (const key of keys) {
    screen.stdin.write(key)
    await yieldMacrotask()
  }
}

/** Waits for the Record form, drawn with its keys bound. */
async function recordFormShown(screen: MountedScreen): Promise<void> {
  await waitFor(() => expect(screen.plain()).toContain(recordTitle))
  await yieldMacrotask()
}

/**
 * The form filled, the Query focused, field by field in `Tab` order: an
 * invented Query, 2026-11-02 21:14 +08:00, Line 1 at 9 and the rest at 7.
 */
async function fillTheForm(screen: MountedScreen): Promise<void> {
  const query = 'Will the invented weir at Fallowmere hold?'
  await press(screen, ...query, TAB, ...'2026-11-02', TAB, ...'21:14', TAB)
  await press(screen, ...Array.from({ length: 6 }, () => BACKSPACE), '+08:00')
  await press(screen, TAB, '9', '7', '7', '7', '7', '7')
}

/** Enter on the filled form, then its Readout kept. */
async function recordedAndKept(screen: MountedScreen): Promise<void> {
  await fillTheForm(screen)
  screen.stdin.write(ENTER)
  await waitFor(() =>
    expect(screen.plain()).toContain(
      'Tab switch · ↑↓ scroll · </> pan · g/G ends',
    ),
  )
  await yieldMacrotask()
}

/** Enter on the filled form, then the keep failed. */
async function recordedAndNotKept(screen: MountedScreen): Promise<void> {
  await fillTheForm(screen)
  screen.stdin.write(ENTER)
  await waitFor(() => expect(screen.plain()).toContain(keepFailedLine))
  await yieldMacrotask()
}

/** From the Journal's list, `r`: the Record form, its keys bound. */
async function recordFromTheJournal(screen: MountedScreen): Promise<void> {
  const before = screen.onScreenReady.mock.calls.length
  screen.stdin.write('r')
  await waitFor(() => {
    expect(screen.plain()).toContain(recordTitle)
    expect(screen.onScreenReady.mock.calls.length).toBeGreaterThan(before)
  })
  await yieldMacrotask()
}

/** `Escape` here leaves nothing behind: back to the Journal's list. */
async function backOnTheList(
  screen: MountedScreen,
  origin: Origin,
): Promise<void> {
  await keyLineShown(screen, origin, itemWordingFrom[origin].journalList)
  await yieldMacrotask()
}

/** The Line row `position` of the Lines pane. */
const linesRow = (screen: MountedScreen, position: 1 | 2): string =>
  lineRowIn(screen.plain().split('\n'), position)

describe.each(origins)('the Journal, opened from %s', (origin) => {
  const wording = itemWordingFrom[origin]

  it('the list’s key line; Escape leaves', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await journalOfOne()),
    )
    await waitFor(() => expect(opened.screen.plain()).toContain(granaryQuery))
    await keyLineShown(opened.screen, origin, wording.journalList)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the empty list’s key line; Escape leaves', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await temporaryJournal()),
    )
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the filter’s key line, unchanged; Escape closes the filter, then Escape leaves', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await journalOfOne()),
    )
    await keyLineShown(opened.screen, origin, wording.journalList)
    await press(opened.screen, '/')
    await keyLineShown(opened.screen, origin, backToParent.journalFiltering)
    expect(opened.screen.plain()).not.toContain(wording.journalList)
    opened.screen.stdin.write(ESCAPE)
    await backOnTheList(opened.screen, origin)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('an opened Readout’s key line, unchanged; Escape goes back to the list, then Escape leaves', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await journalOfOne()),
    )
    await keyLineShown(opened.screen, origin, wording.journalList)
    opened.screen.stdin.write(ENTER)
    await keyLineShown(opened.screen, origin, backToParent.journalReadout)
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await backOnTheList(opened.screen, origin)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the Record form reached by r: its key line, unchanged; Escape on it empty goes back to the list', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await temporaryJournal()),
    )
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    await recordFromTheJournal(opened.screen)
    await keyLineShown(opened.screen, origin, backToParent.recordForm)
    opened.screen.stdin.write(ESCAPE)
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the Record form reached by r: Escape with something typed asks today’s discardRecord; Y goes back to the list', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await temporaryJournal()),
    )
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    await recordFromTheJournal(opened.screen)
    await press(opened.screen, 'W')
    opened.screen.stdin.write(ESCAPE)
    await boxShown(
      opened.screen,
      backToParent.discardRecord,
      recordFromHome.discardRecord,
    )
    opened.screen.stdin.write('y')
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the Record form reached by r: its kept Readout’s key line, unchanged; Escape goes back to the list', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await temporaryJournal()),
    )
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    await recordFromTheJournal(opened.screen)
    await recordedAndKept(opened.screen)
    await keyLineShown(opened.screen, origin, backToParent.recordReadout)
    opened.screen.stdin.write(ESCAPE)
    await backOnTheList(opened.screen, origin)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the Record form reached by r: Escape on a failed keep asks today’s discardRecorded; Y goes back to the list', async () => {
    const opened = await openJournal(
      origin,
      journalPortsOver(await temporaryJournal(), failingKeep),
    )
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    await recordFromTheJournal(opened.screen)
    await recordedAndNotKept(opened.screen)
    opened.screen.stdin.write(ESCAPE)
    await boxShown(
      opened.screen,
      backToParent.discardRecorded,
      recordFromHome.discardRecorded,
    )
    opened.screen.stdin.write('y')
    await keyLineShown(opened.screen, origin, wording.journalEmpty)
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })
})

describe('Record, opened from Home', () => {
  it('the form’s key line; Escape on it empty leaves at once', async () => {
    const opened = await openRecord(journalPortsOver(await temporaryJournal()))
    await recordFormShown(opened.screen)
    await keyLineShown(opened.screen, 'Home', recordFromHome.form)
    expect(opened.screen.plain()).not.toContain('Esc: back')
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the kept Readout’s key line, its own and not the Journal’s; Escape leaves', async () => {
    const opened = await openRecord(journalPortsOver(await temporaryJournal()))
    await recordFormShown(opened.screen)
    await recordedAndKept(opened.screen)
    await keyLineShown(opened.screen, 'Home', recordFromHome.readout)
    expect(opened.screen.plain()).not.toContain('Esc back')
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('Escape with something typed asks discardRecord, saying it returns to Home; Y leaves', async () => {
    const opened = await openRecord(journalPortsOver(await temporaryJournal()))
    await recordFormShown(opened.screen)
    await press(opened.screen, 'W')
    opened.screen.stdin.write(ESCAPE)
    await boxShown(
      opened.screen,
      recordFromHome.discardRecord,
      backToParent.discardRecord,
    )
    opened.screen.stdin.write('y')
    await leftByEscape(opened)
  })

  it('a failed keep’s key line, unchanged; Escape asks discardRecorded, saying it returns to Home; Y leaves', async () => {
    const opened = await openRecord(
      journalPortsOver(await temporaryJournal(), failingKeep),
    )
    await recordFormShown(opened.screen)
    await recordedAndNotKept(opened.screen)
    await keyLineShown(opened.screen, 'Home', recordFromHome.keepFailed)
    opened.screen.stdin.write(ESCAPE)
    await boxShown(
      opened.screen,
      recordFromHome.discardRecorded,
      backToParent.discardRecorded,
    )
    opened.screen.stdin.write('y')
    await leftByEscape(opened)
  })

  it.each(interrupting)(
    '$key with something typed asks today’s discardRecord; Y quits Home too',
    async ({ act }) => {
      const opened = await openRecord(
        journalPortsOver(await temporaryJournal()),
      )
      await recordFormShown(opened.screen)
      await press(opened.screen, 'W')
      act(opened)
      await boxShown(
        opened.screen,
        backToParent.discardRecord,
        recordFromHome.discardRecord,
      )
      opened.screen.stdin.write('y')
      await homeQuit(opened)
    },
  )

  it.each(interrupting)(
    '$key on a failed keep asks today’s discardRecorded; Y quits Home too',
    async ({ act }) => {
      const opened = await openRecord(
        journalPortsOver(await temporaryJournal(), failingKeep),
      )
      await recordFormShown(opened.screen)
      await recordedAndNotKept(opened.screen)
      act(opened)
      await boxShown(
        opened.screen,
        backToParent.discardRecorded,
        recordFromHome.discardRecorded,
      )
      opened.screen.stdin.write('y')
      await homeQuit(opened)
    },
  )

  it('the box says what the key that opened it does: Escape, N, then Ctrl+C, N, then Escape', async () => {
    const opened = await openRecord(journalPortsOver(await temporaryJournal()))
    await recordFormShown(opened.screen)
    await press(opened.screen, 'W')
    opened.screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(opened.screen.onConfirmationReady).toHaveBeenCalledTimes(1),
    )
    await boxShown(
      opened.screen,
      recordFromHome.discardRecord,
      backToParent.discardRecord,
    )

    opened.screen.stdin.write('n')
    await waitFor(() =>
      expect(opened.screen.plain()).not.toContain(
        recordFromHome.discardRecord.title,
      ),
    )
    await yieldMacrotask()
    opened.screen.stdin.write(CTRL_C)
    await waitFor(() =>
      expect(opened.screen.onConfirmationReady).toHaveBeenCalledTimes(2),
    )
    await boxShown(
      opened.screen,
      backToParent.discardRecord,
      recordFromHome.discardRecord,
    )

    opened.screen.stdin.write('n')
    await waitFor(() =>
      expect(opened.screen.plain()).not.toContain(
        recordFromHome.discardRecord.title,
      ),
    )
    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(opened.screen.onConfirmationReady).toHaveBeenCalledTimes(3),
    )
    await boxShown(
      opened.screen,
      recordFromHome.discardRecord,
      backToParent.discardRecord,
    )
    opened.screen.stdin.write('y')
    await leftByEscape(opened)
  })
})

describe.each(origins)('the Playground, opened from %s', (origin) => {
  const wording = itemWordingFrom[origin]

  it('the Lines pane’s key line; Escape leaves', async () => {
    const opened = await openPlayground(origin)
    await keyLineShown(opened.screen, origin, wording.playgroundLines)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the Readout pane’s key line; Escape leaves', async () => {
    const opened = await openPlayground(origin)
    await keyLineShown(opened.screen, origin, wording.playgroundLines)
    await press(opened.screen, 'V')
    await keyLineShown(opened.screen, origin, wording.playgroundReadout)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('the key line while the terminal is too short; Escape leaves', async () => {
    const opened = await openPlayground(origin)
    await keyLineShown(opened.screen, origin, wording.playgroundLines)
    opened.screen.resizeTo(220, 10)
    await keyLineShown(opened.screen, origin, wording.playgroundTooShort)
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })

  it('during a typing run the key line is the same; Escape reverts the run and stays, then Escape leaves', async () => {
    const opened = await openPlayground(origin)
    await keyLineShown(opened.screen, origin, wording.playgroundLines)
    await press(opened.screen, '9')
    await waitFor(() =>
      expect(linesRow(opened.screen, 1)).toContain(lineCell(1, 9)),
    )
    await keyLineShown(opened.screen, origin, wording.playgroundLines)

    opened.screen.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(linesRow(opened.screen, 1)).toContain(lineCell(1, 7))
      expect(linesRow(opened.screen, 1)).not.toContain(lineCell(1, 9))
    })
    await keyLineShown(opened.screen, origin, wording.playgroundLines)
    expect(opened.screen.unmounted()).toBe(false)
    expect(opened.screens.screens).toHaveLength(origin === 'Home' ? 2 : 1)

    await yieldMacrotask()
    opened.screen.stdin.write(ESCAPE)
    await leftByEscape(opened)
  })
})

describe('the Journal and the Playground, opened from Home: Ctrl+C and a SIGINT', () => {
  it.each(interrupting)(
    'the Journal’s list: $key quits Home too',
    async ({ act }) => {
      const opened = await openJournal(
        'Home',
        journalPortsOver(await journalOfOne()),
      )
      await waitFor(() => expect(opened.screen.plain()).toContain(granaryQuery))
      act(opened)
      await homeQuit(opened)
    },
  )

  it.each(interrupting)(
    'the Playground’s Lines pane: $key quits Home too',
    async ({ act }) => {
      const opened = await openPlayground('Home')
      await waitFor(() =>
        expect(opened.screen.plain()).toContain('↑↓ focus · Space flip'),
      )
      act(opened)
      await homeQuit(opened)
    },
  )
})
