import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type {
  AutomaticDivisionSteps,
  AutomaticEnding,
} from '#src/viewer/automatic-flow.js'
import {
  AutomaticViewer,
  type AutomaticViewerProps,
} from '#src/viewer/automatic-viewer.js'
import { defaultPace } from '#src/viewer/playback-pace.js'
import {
  automaticViewerTitle,
  blankQueryLine,
  keepingLine,
  keyHints,
  leaveQuery,
  queryHint,
  queryPlaceholder,
  sliderTitle,
} from '#src/viewer/viewer-wording.js'

import { plainFrame, renderAt } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  ARROW_UP,
  BACKSPACE,
  CTRL_C,
  ENTER,
  ESCAPE,
  SPACE,
  TAB,
} from '../support/keystrokes.js'
import { inkSectionsFixture, readoutCases } from '../support/readout-cases.js'

// `hexagram-random`'s Viewer at its Query box (CLI manual, sections 6.1
// and 6.3): the Query typed, a blank one refused with plain casting's
// line, every key held by the box while it is open, the tabs behind it
// unmoved, and quitting with a Query typed asking first. The Viewer is
// mounted at a size, so its `onReady` fires once it is drawn at that
// size, and runs over fake steps: no port, no Journal, no bin.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const PAGE_DOWN = '\u001B[6~'
const PAGE_UP = '\u001B[5~'
const HOME = '\u001B[H'
const END = '\u001B[F'

const cast = readoutCases.find((each) => each.name === 'cast-x-zhi-x')
if (cast?.consultation.origin !== 'cast') throw new Error('no cast case')
const consultation = cast.consultation
const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')

/** A SIGINT the test sends, as from outside the terminal's keys. */
function fakeSignals() {
  const listeners = new Set<() => void>()
  const signals = {
    on: vi.fn((_event: 'SIGINT', listener: () => void) => {
      listeners.add(listener)
    }),
    off: vi.fn((_event: 'SIGINT', listener: () => void) => {
      listeners.delete(listener)
    }),
  } satisfies CommandSignals
  return {
    signals,
    listeners,
    interrupt: () => {
      for (const listener of listeners) listener()
    },
  }
}

function fakeSteps() {
  return {
    cast: vi.fn<AutomaticDivisionSteps['cast']>(() => ({
      outcome: 'cast',
      consultation,
    })),
    readout: vi.fn<AutomaticDivisionSteps['readout']>(() =>
      Promise.resolve({ outcome: 'built', sections }),
    ),
    keep: vi.fn<AutomaticDivisionSteps['keep']>(() =>
      Promise.resolve({ outcome: 'kept', file: 'journal/a.md' }),
    ),
  } satisfies AutomaticDivisionSteps
}

const mounted: { unmount: () => void }[] = []

afterEach(() => {
  for (const each of mounted.splice(0)) each.unmount()
})

async function viewer(
  overrides: Partial<AutomaticViewerProps> = {},
  columns = 80,
  rows = 20,
) {
  const steps = fakeSteps()
  const { signals, listeners, interrupt } = fakeSignals()
  const onEnd = vi.fn<(ending: AutomaticEnding) => void>()
  const onReady = vi.fn()
  const onConfirmationReady = vi.fn()
  // `onConfirmationReady` is the optional prop the props gain for the
  // confirmation's own witness (ADR-0012).
  const props: AutomaticViewerProps & {
    readonly onConfirmationReady?: () => void
  } = {
    steps,
    typedInput: true,
    colour: true,
    wrapWidth: 120,
    pace: defaultPace,
    signals,
    onEnd,
    onReady,
    onConfirmationReady,
    ...overrides,
  }
  const screen = await renderAt(<AutomaticViewer {...props} />, columns, rows)
  mounted.push(screen)
  await waitForReady(onReady)
  const plain = (): string => plainFrame(screen.lastFrame() ?? '')
  return {
    ...screen,
    props,
    steps,
    signals,
    listeners,
    interrupt,
    onEnd,
    onConfirmationReady,
    plain,
  }
}

/** Writes each key alone, as a person types. */
async function type(
  stdin: { readonly write: (data: string) => void },
  keys: readonly string[],
): Promise<void> {
  for (const key of keys) {
    stdin.write(key)
    await yieldMacrotask()
  }
}

/** The frame's rows but the Query box's, whose rows start with its bar. */
const behindTheQuery = (plain: string): readonly string[] =>
  plain.split('\n').filter((row) => !row.includes('▌'))

/** Waits for a confirmation's wording and for its key handler's witness. */
async function confirmationShown(screen: {
  readonly plain: () => string
  readonly onConfirmationReady: {
    readonly mock: { readonly calls: readonly unknown[] }
  }
}): Promise<void> {
  await waitFor(() => {
    expect(screen.plain()).toContain(leaveQuery.title)
    for (const line of leaveQuery.body) expect(screen.plain()).toContain(line)
    expect(screen.plain()).toContain(leaveQuery.prompt)
  })
  await waitForReady(screen.onConfirmationReady)
}

describe('the Viewer as it opens', () => {
  it('shows its title, the empty Query box and the Query hint', async () => {
    const screen = await viewer()
    const plain = screen.plain()
    expect(plain).toContain(automaticViewerTitle)
    expect(plain).toContain('▌')
    expect(plain).toContain(queryPlaceholder)
    expect(plain).toContain(queryHint)
    expect(plain).toContain(keyHints.query)
  })

  it('shows the Casting tab’s ledger with every Round to come', async () => {
    const screen = await viewer()
    expect(screen.plain()).toMatch(/│\s*·\s*│/u)
  })

  it('casts nothing before Enter', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l'])
    await waitFor(() => expect(screen.plain()).toContain('Will'))
    expect(screen.steps.cast).not.toHaveBeenCalled()
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('listens for a SIGINT from outside the terminal', async () => {
    const screen = await viewer()
    expect(screen.listeners.size).toBe(1)
  })
})

describe('typing the Query', () => {
  it('types q and Space as text, never quitting or skipping', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['q', ' ', 'q'])
    await waitFor(() => expect(screen.plain()).toContain('q q'))
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('takes a character off the end on Backspace', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l', BACKSPACE])
    await waitFor(() => {
      expect(screen.plain()).toContain('Wil')
      expect(screen.plain()).not.toContain('Will')
    })
  })
})

describe('while the Query box is open it holds every key', () => {
  it('leaves the Casting tab where it was and the Query exactly as typed', async () => {
    const screen = await viewer()
    const before = behindTheQuery(screen.plain())
    await type(screen.stdin, [
      'G',
      'o',
      'i',
      'n',
      'g',
      ' ',
      'G',
      '4',
      TAB,
      PAGE_DOWN,
      END,
      ARROW_DOWN,
      ARROW_UP,
      PAGE_UP,
      HOME,
    ])
    await waitFor(() => expect(screen.plain()).toContain('Going G4'))
    expect(behindTheQuery(screen.plain())).toEqual(before)
  })

  it('scrolls nothing on Home, ↑ and PgUp, which would move a followed ledger', async () => {
    const screen = await viewer()
    const before = behindTheQuery(screen.plain())
    await type(screen.stdin, [HOME, ARROW_UP, PAGE_UP, 'g'])
    await waitFor(() => expect(screen.plain()).toMatch(/▌.*g/u))
    expect(behindTheQuery(screen.plain())).toEqual(before)
  })
})

describe('a blank Query', () => {
  it('is refused on Enter with plain casting’s line in the footer', async () => {
    const screen = await viewer()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain(blankQueryLine))
    expect(screen.steps.cast).not.toHaveBeenCalled()
  })

  it('is refused when it holds spaces alone', async () => {
    const screen = await viewer()
    await type(screen.stdin, [' ', ' ', ENTER])
    await waitFor(() => expect(screen.plain()).toContain(blankQueryLine))
    expect(screen.steps.cast).not.toHaveBeenCalled()
  })

  it('shows the line only until the next key', async () => {
    const screen = await viewer()
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.plain()).toContain(blankQueryLine))
    screen.stdin.write('W')
    await waitFor(() => {
      expect(screen.plain()).not.toContain(blankQueryLine)
      expect(screen.plain()).toContain(queryHint)
    })
  })
})

describe('Enter on a Query', () => {
  it('casts once, with the Query typed', async () => {
    const screen = await viewer()
    await type(screen.stdin, [...'Will the ford hold?'])
    await waitFor(() => expect(screen.plain()).toContain('Will the ford hold?'))
    screen.stdin.write(ENTER)
    await waitFor(() => expect(screen.steps.cast).toHaveBeenCalledTimes(1))
    expect(screen.steps.cast).toHaveBeenCalledWith('Will the ford hold?')
  })
})

describe('quitting at the Query box (CLI manual, section 6.1)', () => {
  it('quits at once on Escape with nothing typed, keeping nothing', async () => {
    const screen = await viewer()
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
    expect(screen.plain()).not.toContain(leaveQuery.title)
    expect(screen.steps.cast).not.toHaveBeenCalled()
  })

  it('quits at once on Ctrl+C with nothing typed', async () => {
    const screen = await viewer()
    screen.stdin.write(CTRL_C)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'quit',
        by: 'interrupt',
      }),
    )
  })

  it('quits at once when the Query holds spaces alone', async () => {
    const screen = await viewer()
    await type(screen.stdin, [' ', ' '])
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
  })

  it('asks before leaving a typed Query on Escape', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l'])
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('asks before leaving a typed Query on Ctrl+C', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l'])
    screen.stdin.write(CTRL_C)
    await confirmationShown(screen)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('asks before leaving a typed Query on a SIGINT from outside', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l'])
    await waitFor(() => expect(screen.plain()).toContain('Will'))
    screen.interrupt()
    await confirmationShown(screen)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('quits keeping nothing once confirmed', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l'])
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen)
    screen.stdin.write('y')
    await waitFor(() =>
      expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
        ending: 'quit',
        by: 'escape',
      }),
    )
    expect(screen.steps.cast).not.toHaveBeenCalled()
  })

  it('goes back to the Query as typed on N, and typing goes on', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l'])
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen)
    screen.stdin.write('n')
    await waitFor(() => expect(screen.plain()).not.toContain(leaveQuery.title))
    await yieldMacrotask()
    screen.stdin.write('s')
    await waitFor(() => expect(screen.plain()).toContain('Wills'))
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('types nothing into the Query while the confirmation is open', async () => {
    const screen = await viewer()
    await type(screen.stdin, ['W', 'i', 'l', 'l'])
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen)
    await type(screen.stdin, ['x', ENTER])
    expect(screen.plain()).not.toContain('Willx')
    expect(screen.steps.cast).not.toHaveBeenCalled()
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('stops listening for a SIGINT once it has ended and closed', async () => {
    const screen = await viewer()
    screen.stdin.write(ESCAPE)
    await waitFor(() => expect(screen.onEnd).toHaveBeenCalled())
    screen.unmount()
    await waitFor(() => expect(screen.listeners.size).toBe(0))
  })
})

/** A step's outcome the test settles when it chooses. */
function deferred<T>() {
  let settle: (value: T) => void = () => {}
  let fail: (error: Error) => void = () => {}
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve
    fail = reject
  })
  return { promise, settle, fail }
}

/** A row's cells, without their padding. */
const cellsOf = (row: string): readonly string[] =>
  row.split('│').map((cell) => cell.trim())

/**
 * The 左 Heap cell, the Pick, of Line 1's first Round: the lowest ledger
 * row in view whose Round cell is 1, while the tab follows Line 1. A
 * narrow terminal shows only the ledger's first columns.
 */
function lineOneFirstPick(plain: string): string | undefined {
  const rows = plain
    .split('\n')
    .map(cellsOf)
    .filter((cells) => cells.length >= 4 && cells[1] === '1')
  return rows.at(-1)?.[3]
}

describe('keys that arrive together at the Query box', () => {
  it('takes Backspace in the same chunk as the text it follows', async () => {
    const screen = await viewer()
    screen.stdin.write('abc\u007F')
    await waitFor(() => {
      expect(screen.plain()).toMatch(/▌.*ab/u)
      expect(screen.plain()).not.toContain('abc')
    })
  })

  it('takes two Backspaces in one chunk as two', async () => {
    const screen = await viewer()
    screen.stdin.write('xyz\u007F\u007F')
    await waitFor(() => {
      expect(screen.plain()).toMatch(/▌.*x/u)
      expect(screen.plain()).not.toMatch(/xy/u)
    })
  })

  it('keeps every key written back to back', async () => {
    const screen = await viewer()
    screen.stdin.write('a')
    screen.stdin.write('b')
    screen.stdin.write('c')
    await waitFor(() => expect(screen.plain()).toContain('abc'))
  })

  it('types a pasted chunk’s line breaks and tab as spaces, never as Enter', async () => {
    const screen = await viewer()
    screen.stdin.write('one\r\ntwo\tthree\u0007')
    await waitFor(() => expect(screen.plain()).toContain('one two three'))
    expect(screen.steps.cast).not.toHaveBeenCalled()
  })

  it('still casts on a chunk that is exactly Enter', async () => {
    const screen = await viewer()
    screen.stdin.write('Will the ford hold?')
    await waitFor(() => expect(screen.plain()).toContain('Will the ford hold?'))
    screen.stdin.write(ENTER)
    await waitFor(() =>
      expect(screen.steps.cast).toHaveBeenCalledExactlyOnceWith(
        'Will the ford hold?',
      ),
    )
  })
})

describe('the typed reveal’s Pick, on the ledger', () => {
  it('fills the Round’s Pick cell only once the pause is over', async () => {
    const onRoundReady = vi.fn()
    const screen = await viewer({ onRoundReady })
    screen.stdin.write('Will the ford hold?')
    await waitFor(() => expect(screen.plain()).toContain('Will the ford hold?'))
    // Only the timers: `waitFor` reads the real clock for its deadline.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    })
    try {
      screen.stdin.write(ENTER)
      await waitForReady(onRoundReady)
      await waitFor(() => expect(lineOneFirstPick(screen.plain())).toBe('·'))
      vi.advanceTimersByTime(defaultPace.castRevealMs - 1)
      await yieldMacrotask()
      expect(lineOneFirstPick(screen.plain())).toBe('·')
      vi.advanceTimersByTime(1)
      // X之X's first Round: Pick 1.
      await waitFor(() => expect(lineOneFirstPick(screen.plain())).toBe('1'))
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a bounce longer than any timer Node keeps', () => {
  it(
    'draws the slider and settles on no Pick after seconds',
    { timeout: 15_000 },
    async () => {
      const onRoundReady = vi.fn()
      const screen = await viewer({
        onRoundReady,
        typedInput: false,
        pace: { ...defaultPace, castBounceMs: Number.MAX_VALUE },
      })
      screen.stdin.write('Will the ford hold?')
      await waitFor(() =>
        expect(screen.plain()).toContain('Will the ford hold?'),
      )
      // Only the timers: `waitFor` reads the real clock for its deadline.
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      })
      try {
        screen.stdin.write(ENTER)
        await waitForReady(onRoundReady)
        await waitFor(() => expect(screen.plain()).toContain(sliderTitle(1, 1)))
        vi.advanceTimersByTime(5000)
        await yieldMacrotask()
        expect(lineOneFirstPick(screen.plain())).toBe('·')
        expect(screen.onEnd).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    },
  )
})

/** Casts, then skips the playback, so the Readout is built and kept. */
async function castAndSkip(
  screen: Awaited<ReturnType<typeof viewer>>,
  onRoundReady: { readonly mock: { readonly calls: readonly unknown[] } },
): Promise<void> {
  screen.stdin.write('Will the ford hold?')
  await waitFor(() => expect(screen.plain()).toContain('Will the ford hold?'))
  screen.stdin.write(ENTER)
  await waitForReady(onRoundReady)
  screen.stdin.write(SPACE)
}

describe('while the Readout is built and the Consultation kept', () => {
  it('keeps once, though the Viewer is given a new onEnd meanwhile', async () => {
    const onRoundReady = vi.fn()
    const keep = deferred<{ readonly outcome: 'kept'; readonly file: string }>()
    const steps = fakeSteps()
    steps.keep.mockImplementation(() => keep.promise)
    const screen = await viewer({ steps, onRoundReady })
    await castAndSkip(screen, onRoundReady)
    await waitFor(() => expect(steps.keep).toHaveBeenCalledTimes(1))
    screen.rerender(<AutomaticViewer {...screen.props} onEnd={vi.fn()} />)
    await yieldMacrotask()
    screen.rerender(<AutomaticViewer {...screen.props} onEnd={vi.fn()} />)
    await yieldMacrotask()
    expect(steps.keep).toHaveBeenCalledTimes(1)
    keep.settle({ outcome: 'kept', file: 'journal/a.md' })
  })

  it('shows no key hints while the Readout is built, only the keeping line', async () => {
    const onRoundReady = vi.fn()
    const readout =
      deferred<Awaited<ReturnType<AutomaticDivisionSteps['readout']>>>()
    const steps = fakeSteps()
    steps.readout.mockImplementation(() => readout.promise)
    const screen = await viewer({ steps, onRoundReady })
    await castAndSkip(screen, onRoundReady)
    await waitFor(() => expect(steps.readout).toHaveBeenCalled())
    await waitFor(() => expect(screen.plain()).toContain(keepingLine))
    expect(screen.plain()).not.toContain(keyHints.query)
    expect(screen.plain()).not.toContain('quit')
    readout.settle({ outcome: 'built', sections })
  })

  it('shows no key hints while the keep runs, only the keeping line', async () => {
    const onRoundReady = vi.fn()
    const keep = deferred<{ readonly outcome: 'kept'; readonly file: string }>()
    const steps = fakeSteps()
    steps.keep.mockImplementation(() => keep.promise)
    const screen = await viewer({ steps, onRoundReady })
    await castAndSkip(screen, onRoundReady)
    await waitFor(() => expect(steps.keep).toHaveBeenCalled())
    await waitFor(() => expect(screen.plain()).toContain(keepingLine))
    expect(screen.plain()).not.toContain(keyHints.query)
    expect(screen.plain()).not.toContain('quit')
    keep.settle({ outcome: 'kept', file: 'journal/a.md' })
  })
})

describe('once the Viewer has failed as it was drawn', () => {
  type Readout = Awaited<ReturnType<AutomaticDivisionSteps['readout']>>
  const finishes: readonly {
    readonly shown: string
    readonly finish: (readout: ReturnType<typeof deferred<Readout>>) => void
  }[] = [
    {
      shown: 'the Catalogue then fails',
      finish: (readout) => {
        readout.settle({ outcome: 'failed' })
      },
    },
    {
      shown:
        'building the Readout then meets an error that is no port’s failure',
      finish: (readout) => {
        readout.fail(new Error('bug'))
      },
    },
    {
      shown: 'the Readout is then built',
      finish: (readout) => {
        readout.settle({ outcome: 'built', sections })
      },
    },
  ]

  it.each(finishes)(
    'while the Readout is built, and $shown: it ends once with screen failed, carrying no error, and no keep starts',
    async ({ finish }) => {
      // React reports the error the boundary catches on the console.
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        const onRoundReady = vi.fn()
        const readout = deferred<Readout>()
        const steps = fakeSteps()
        steps.readout.mockImplementation(() => readout.promise)
        const screen = await viewer({ steps, onRoundReady })
        await castAndSkip(screen, onRoundReady)
        await waitFor(() => expect(screen.plain()).toContain(keepingLine))

        // An effect that throws, which the Viewer's boundary catches.
        const failing: CommandSignals = {
          on: () => {
            throw new Error('render boom')
          },
          off: () => {},
        }
        screen.rerender(<AutomaticViewer {...screen.props} signals={failing} />)
        await waitFor(() => expect(screen.onEnd).toHaveBeenCalledTimes(1))
        expect(screen.onEnd.mock.calls[0]?.[0]).toEqual({
          ending: 'screen failed',
        })

        finish(readout)
        await yieldMacrotask(200)
        expect(steps.keep).toHaveBeenCalledTimes(0)
        expect(screen.onEnd).toHaveBeenCalledTimes(1)
      } finally {
        quiet.mockRestore()
      }
    },
  )
})
