import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CommandPorts, ExitCode } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import {
  homeFullScreenRun,
  type HomeOptions,
} from '#src/commands/home-full-screen.js'
import { interactiveFullScreenRun } from '#src/commands/interactive-full-screen.js'
import { manualFullScreenRun } from '#src/commands/manual-full-screen.js'
import { randomFullScreenRun } from '#src/commands/random-full-screen.js'
import { homeItems, type HomeItem } from '#src/viewer/home-flow.js'
import { homeItemLabels } from '#src/viewer/home-wording.js'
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
  CTRL_C,
  ENTER,
  ESCAPE,
  SPACE,
  TAB,
} from '../support/keystrokes.js'
import { xZhiXCounts, type TypedCounts } from '../support/physical-casting.js'
import {
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
  unwritableJournal as unwritableJournalIn,
} from '../support/plain-casting-ports.js'
import { allDraws, xZhiX } from '../support/x-zhi-x-cast.js'

// `Esc` named by where it goes (CLI manual, sections 6.1 and 6.2): on a
// casting screen opened from Home, `Escape` returns to Home wherever it
// would otherwise quit, so the key line names it `Home`, the kept
// Readout's line included, and a confirmation `Escape` opens says that
// confirming returns to Home. One that `Ctrl+C` or a SIGINT opens keeps
// its own wording, as `Ctrl+C` quits Home too. The same Viewer opened by
// its own command's run says what it says today, byte for byte.
//
// Each row opens Automatic, Virtual or Physical Division one of two ways:
// through `homeFullScreenRun`, its menu's item chosen, or through the
// item's own full-screen run, called as its command calls it. The ports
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
    title: 'Leave this Query?',
    body: [
      'The Query typed has not been cast.',
      'Confirming quits and keeps nothing.',
    ],
    prompt: 'Press Y to quit · N to go on typing',
  },
  abandonCasting: {
    title: 'Abandon this Casting?',
    body: [
      'The Casting in progress will not be kept.',
      'Confirming quits and keeps nothing.',
    ],
    prompt: 'Press Y to quit · N to go on',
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
 * `Escape` opens, only the line saying where `Y` goes and a prompt's
 * `quit` change. The failed keep's `Esc discard` names the box it opens,
 * so it stays.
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
    title: 'Leave this Query?',
    body: [
      'The Query typed has not been cast.',
      'Confirming returns to Home and keeps nothing.',
    ],
    prompt: 'Press Y to leave · N to go on typing',
  },
  abandonCasting: {
    title: 'Abandon this Casting?',
    body: [
      'The Casting in progress will not be kept.',
      'Confirming returns to Home and keeps nothing.',
    ],
    prompt: 'Press Y to leave · N to go on',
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
  readonly item: CastingItem
  readonly terminal: Terminal
  readonly screens: RecordingMount
  /** The casting screen. */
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
async function open(
  origin: Origin,
  item: CastingItem,
  options: { readonly ports: CommandPorts; readonly typed?: boolean },
): Promise<Opened> {
  const log: string[] = []
  const screens = recordingMount({ columns: 220, rows: 40 }, log)
  recordingMounts.push(screens)
  const terminal = fullScreenTerminal({}, screens, log)
  const typed = options.typed ?? false
  const castingMode = typed ? 'full-screen, typed input' : 'full-screen'
  const ownRun = (): Promise<FullScreenOutcome> => {
    switch (item) {
      case 'automatic':
        return randomFullScreenRun(
          terminal.io,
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
          terminal.io,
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
          terminal.io,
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
  const settled = Promise.allSettled([
    Promise.resolve().then(
      (): Promise<ExitCode | FullScreenOutcome> =>
        origin === 'Home'
          ? homeFullScreenRun(
              terminal.io,
              options.ports,
              defaultReadingPreference,
              { ...homeOptions, numericInput: typed },
            )
          : ownRun(),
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
