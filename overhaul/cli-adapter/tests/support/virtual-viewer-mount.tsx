import { divide, nextRound } from '@hexagram/oracle/division'
import { expect, vi, type Mock } from 'vitest'

import type { CommandSignals } from '#src/commands/entry-point.js'
import { defaultVirtualPace } from '#src/viewer/playback-pace.js'
import type {
  VirtualDivisionSteps,
  VirtualEnding,
} from '#src/viewer/virtual-flow.js'
import {
  VirtualViewer,
  type VirtualViewerProps,
} from '#src/viewer/virtual-viewer.js'

import { plainFrame, renderAt } from './ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from './ink-waits.js'
import { ENTER } from './keystrokes.js'
import { inkSectionsFixture } from './readout-cases.js'
import {
  opening,
  virtualConsultation,
  type Awaiting,
} from './virtual-casting.js'

// `hexagram-interactive`'s Viewer mounted in process over fake steps: no
// port, no Journal, no bin. Its Divisions go through the Oracle itself,
// so every Casting it shows is one the Oracle made; the Readout is X之X's
// approved Ink sections whatever was divided. The Viewer is mounted at a
// size, its `onReady` firing once it is drawn there, and each Round's box
// and each confirmation give their own witness (ADR-0012).

const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')

/** The run's interrupt as a test drives it. */
export interface FakeSignals {
  readonly signals: CommandSignals
  /** The listeners the Viewer has added and not removed. */
  readonly listeners: ReadonlySet<() => void>
  /** A SIGINT the test sends, as from outside the terminal's keys. */
  readonly interrupt: () => void
}

export function fakeSignals(): FakeSignals {
  const listeners = new Set<() => void>()
  return {
    signals: {
      on: (_event, listener) => {
        listeners.add(listener)
      },
      off: (_event, listener) => {
        listeners.delete(listener)
      },
    },
    listeners,
    interrupt: () => {
      for (const listener of listeners) listener()
    },
  }
}

/** Virtual Division's steps, each a spy a row can read or replace. */
export interface FakeVirtualSteps extends VirtualDivisionSteps {
  readonly begin: Mock<VirtualDivisionSteps['begin']>
  readonly divide: Mock<VirtualDivisionSteps['divide']>
  readonly build: Mock<VirtualDivisionSteps['build']>
  readonly readout: Mock<VirtualDivisionSteps['readout']>
  readonly keep: Mock<VirtualDivisionSteps['keep']>
}

/**
 * Steps that begin at `start`, the Empty Casting unless a row begins
 * nearer the end, divide through the Oracle, and build, read out and keep
 * without a port.
 */
export function fakeVirtualSteps(
  start: Awaiting = opening(),
): FakeVirtualSteps {
  return {
    begin: vi.fn<VirtualDivisionSteps['begin']>(() => start),
    divide: vi.fn<VirtualDivisionSteps['divide']>((casting, pick) => {
      const divided = divide(casting, pick)
      if (divided.outcome !== 'divided')
        throw new Error(`the Oracle refused Pick ${String(pick)}`)
      if (divided.casting.state === 'complete')
        return { outcome: 'complete', casting: divided.casting }
      const next = nextRound(divided.casting)
      if (next.outcome !== 'next') throw new Error('the Casting did not replay')
      return { outcome: 'next', casting: divided.casting, round: next.round }
    }),
    build: vi.fn<VirtualDivisionSteps['build']>((query, casting) => ({
      outcome: 'built',
      consultation: virtualConsultation(query, casting),
    })),
    readout: vi.fn<VirtualDivisionSteps['readout']>(() =>
      Promise.resolve({ outcome: 'built', sections }),
    ),
    keep: vi.fn<VirtualDivisionSteps['keep']>(() =>
      Promise.resolve({ outcome: 'kept', file: 'journal/a.md' }),
    ),
  }
}

const mounted: { unmount: () => void }[] = []

/** Takes down every Viewer mounted since the last call. */
export function unmountAll(): void {
  for (const each of mounted.splice(0)) each.unmount()
}

/** What a row may set; the witnesses, `onEnd` and the signals are the mount's. */
export type VirtualViewerOptions = Partial<
  Pick<VirtualViewerProps, 'typedInput' | 'colour' | 'wrapWidth' | 'pace'>
> & { readonly steps?: FakeVirtualSteps }

/** The Viewer as mounted, with its steps, its witnesses and its frame. */
export interface MountedVirtualViewer {
  readonly stdin: { readonly write: (data: string) => void }
  readonly unmount: () => void
  readonly props: VirtualViewerProps
  readonly steps: FakeVirtualSteps
  readonly listeners: ReadonlySet<() => void>
  readonly interrupt: () => void
  readonly onEnd: Mock<(ending: VirtualEnding) => void>
  readonly onRoundReady: Mock<() => void>
  readonly onConfirmationReady: Mock<() => void>
  /** The last frame, without its escape codes. */
  readonly plain: () => string
  /** The last frame as drawn, escape codes and all. */
  readonly frame: () => string
  /** Draws the Viewer again with these props over its own. */
  readonly rerenderWith: (changes: Partial<VirtualViewerProps>) => void
}

/** Mounts the Viewer at `columns` by `rows` and waits for its `onReady`. */
export async function mountVirtualViewer(
  options: VirtualViewerOptions = {},
  columns = 80,
  rows = 20,
): Promise<MountedVirtualViewer> {
  const steps = options.steps ?? fakeVirtualSteps()
  const { signals, listeners, interrupt } = fakeSignals()
  const onEnd = vi.fn<(ending: VirtualEnding) => void>()
  const onReady = vi.fn<() => void>()
  const onRoundReady = vi.fn<() => void>()
  const onConfirmationReady = vi.fn<() => void>()
  const props: VirtualViewerProps = {
    typedInput: true,
    colour: true,
    wrapWidth: 120,
    pace: defaultVirtualPace,
    ...options,
    steps,
    signals,
    onEnd,
    onReady,
    onRoundReady,
    onConfirmationReady,
  }
  const screen = await renderAt(<VirtualViewer {...props} />, columns, rows)
  mounted.push(screen)
  await waitForReady(onReady)
  return {
    stdin: screen.stdin,
    unmount: screen.unmount,
    props,
    steps,
    listeners,
    interrupt,
    onEnd,
    onRoundReady,
    onConfirmationReady,
    plain: () => plainFrame(screen.lastFrame() ?? ''),
    frame: () => screen.lastFrame() ?? '',
    rerenderWith: (changes) => {
      screen.rerender(<VirtualViewer {...props} {...changes} />)
    },
  }
}

/** Writes each key alone, as a person types. */
export async function typeKeys(
  stdin: { readonly write: (data: string) => void },
  keys: readonly string[],
): Promise<void> {
  for (const key of keys) {
    stdin.write(key)
    await yieldMacrotask()
  }
}

/** Waits until `count` Round boxes have had their key handler bound. */
export async function roundsReady(
  screen: MountedVirtualViewer,
  count: number,
): Promise<void> {
  await waitFor(() =>
    expect(screen.onRoundReady.mock.calls.length).toBeGreaterThanOrEqual(count),
  )
}

/** Types a Query, enters it, and waits for the first Round's box. */
export async function beginCasting(
  screen: MountedVirtualViewer,
  query = 'Will the ford hold?',
): Promise<void> {
  screen.stdin.write(query)
  await waitFor(() => expect(screen.plain()).toContain(query))
  screen.stdin.write(ENTER)
  await roundsReady(screen, 1)
}

/** Types a Pick a key at a time, then Enter. */
export async function enterPick(
  screen: MountedVirtualViewer,
  typed: string,
): Promise<void> {
  await typeKeys(screen.stdin, [...typed])
  screen.stdin.write(ENTER)
}

/** A step's outcome the test settles when it chooses. */
export interface Deferred<T> {
  readonly promise: Promise<T>
  readonly settle: (value: T) => void
  readonly fail: (error: Error) => void
}

export function deferred<T>(): Deferred<T> {
  let settle: (value: T) => void = () => {}
  let fail: (error: Error) => void = () => {}
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve
    fail = reject
  })
  return { promise, settle, fail }
}

/** Waits for a confirmation's title and for its key handler's witness. */
export async function confirmationShown(
  screen: MountedVirtualViewer,
  title: string,
  count = 1,
): Promise<void> {
  await waitFor(() => expect(screen.plain()).toContain(title))
  await waitFor(() =>
    expect(screen.onConfirmationReady.mock.calls.length).toBeGreaterThanOrEqual(
      count,
    ),
  )
}
