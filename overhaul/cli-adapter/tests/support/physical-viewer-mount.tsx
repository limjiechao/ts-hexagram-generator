import { nextRound, transcribe } from '@hexagram/oracle/division'
import { expect, vi, type Mock } from 'vitest'

import type {
  PhysicalDivisionSteps,
  PhysicalEnding,
} from '#src/viewer/physical-flow.js'
import {
  PhysicalViewer,
  type PhysicalViewerProps,
} from '#src/viewer/physical-viewer.js'
import { defaultPhysicalPace } from '#src/viewer/playback-pace.js'
import { stripText, transcriptionTitle } from '#src/viewer/viewer-wording.js'

import { plainFrame, renderAt } from './ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from './ink-waits.js'
import { ENTER, TAB } from './keystrokes.js'
import { physicalConsultation, type TypedCounts } from './physical-casting.js'
import { inkSectionsFixture } from './readout-cases.js'
import { opening, type Awaiting } from './virtual-casting.js'
import { fakeSignals } from './virtual-viewer-mount.js'

// `hexagram-manual`'s Viewer mounted in process over fake steps: no port,
// no Journal, no bin. Its Transcriptions go through the Oracle's checks
// themselves, so every strip state and every Casting it shows is one the
// Oracle gave; the Readout is X之X's approved Ink sections whatever was
// transcribed. The Viewer is mounted at a size, its `onReady` firing once
// it is drawn there, and each Round's form and each confirmation give
// their own witness (ADR-0012).

const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')

/** Physical Division's steps, each a spy a row can read or replace. */
export interface FakePhysicalSteps extends PhysicalDivisionSteps {
  readonly begin: Mock<PhysicalDivisionSteps['begin']>
  readonly transcribe: Mock<PhysicalDivisionSteps['transcribe']>
  readonly roundAwaited: Mock<PhysicalDivisionSteps['roundAwaited']>
  readonly build: Mock<PhysicalDivisionSteps['build']>
  readonly readout: Mock<PhysicalDivisionSteps['readout']>
  readonly keep: Mock<PhysicalDivisionSteps['keep']>
}

/**
 * Steps that begin at `start`, the Empty Casting unless a row begins
 * nearer the end, transcribe through the Oracle, and build, read out and
 * keep without a port.
 */
export function fakePhysicalSteps(
  start: Awaiting = opening(),
): FakePhysicalSteps {
  return {
    begin: vi.fn<PhysicalDivisionSteps['begin']>(() => start),
    transcribe: vi.fn<PhysicalDivisionSteps['transcribe']>(
      (casting, transcription) => {
        const result = transcribe(casting, transcription)
        if (result.outcome === 'refused') {
          const { rule } = result.refusal
          if (rule === 'valid-pick' || rule === 'replay')
            throw new Error(`the Oracle refused by ${rule}`)
          return { outcome: 'refused', rule }
        }
        const taken = result.casting.rounds.flat().at(-1)
        if (taken === undefined) throw new Error('no Round was taken')
        if (result.casting.state === 'complete')
          return { outcome: 'complete', taken, casting: result.casting }
        const next = nextRound(result.casting)
        if (next.outcome !== 'next')
          throw new Error('the Casting did not replay')
        return {
          outcome: 'next',
          taken,
          casting: result.casting,
          round: next.round,
        }
      },
    ),
    roundAwaited: vi.fn<PhysicalDivisionSteps['roundAwaited']>((casting) => {
      const next = nextRound(casting)
      if (next.outcome !== 'next') throw new Error('the Casting did not replay')
      return next.round
    }),
    build: vi.fn<PhysicalDivisionSteps['build']>((query, casting) => ({
      outcome: 'built',
      consultation: physicalConsultation(query, casting),
    })),
    readout: vi.fn<PhysicalDivisionSteps['readout']>(() =>
      Promise.resolve({ outcome: 'built', sections }),
    ),
    keep: vi.fn<PhysicalDivisionSteps['keep']>(() =>
      Promise.resolve({ outcome: 'kept', file: 'journal/a.md' }),
    ),
  }
}

const mounted: { unmount: () => void }[] = []

/** Takes down every Viewer mounted since the last call. */
export function unmountAllPhysical(): void {
  for (const each of mounted.splice(0)) each.unmount()
}

/** What a row may set; the witnesses, `onEnd` and the signals are the mount's. */
export type PhysicalViewerOptions = Partial<
  Pick<PhysicalViewerProps, 'colour' | 'wrapWidth' | 'pace' | 'escapeTo'>
> & { readonly steps?: FakePhysicalSteps }

/** The Viewer as mounted, with its steps, its witnesses and its frame. */
export interface MountedPhysicalViewer {
  readonly stdin: { readonly write: (data: string) => void }
  readonly unmount: () => void
  readonly steps: FakePhysicalSteps
  readonly interrupt: () => void
  readonly onEnd: Mock<(ending: PhysicalEnding) => void>
  readonly onRoundReady: Mock<() => void>
  readonly onConfirmationReady: Mock<() => void>
  readonly onHelpReady: Mock<() => void>
  /** Gives the terminal `columns` and `rows`, as a person resizes it. */
  readonly resizeTo: (columns: number, rows: number) => void
  /** The last frame, without its escape codes. */
  readonly plain: () => string
  /** The last frame as drawn, escape codes and all. */
  readonly frame: () => string
}

/**
 * Mounts the Viewer at `columns` by `rows`, tall enough by default for the
 * Transcription form, and waits for its `onReady`.
 */
export async function mountPhysicalViewer(
  options: PhysicalViewerOptions = {},
  columns = 100,
  rows = 40,
): Promise<MountedPhysicalViewer> {
  const steps = options.steps ?? fakePhysicalSteps()
  const { signals, interrupt } = fakeSignals()
  const onEnd = vi.fn<(ending: PhysicalEnding) => void>()
  const onReady = vi.fn<() => void>()
  const onRoundReady = vi.fn<() => void>()
  const onConfirmationReady = vi.fn<() => void>()
  const onHelpReady = vi.fn<() => void>()
  const props: PhysicalViewerProps = {
    colour: true,
    wrapWidth: 120,
    pace: defaultPhysicalPace,
    ...options,
    steps,
    signals,
    onEnd,
    onReady,
    onRoundReady,
    onConfirmationReady,
    onHelpReady,
  }
  const screen = await renderAt(<PhysicalViewer {...props} />, columns, rows)
  mounted.push(screen)
  await waitForReady(onReady)
  return {
    stdin: screen.stdin,
    unmount: screen.unmount,
    steps,
    interrupt,
    onEnd,
    onRoundReady,
    onConfirmationReady,
    onHelpReady,
    resizeTo: screen.resizeTo,
    plain: () => plainFrame(screen.lastFrame() ?? ''),
    frame: () => screen.lastFrame() ?? '',
  }
}

/** Waits until `count` Round forms have had their key handler bound. */
export async function formsReady(
  screen: MountedPhysicalViewer,
  count: number,
): Promise<void> {
  await waitFor(() =>
    expect(screen.onRoundReady.mock.calls.length).toBeGreaterThanOrEqual(count),
  )
}

/** Types a Query, enters it, and waits for the first Round's form. */
export async function beginTranscribing(
  screen: MountedPhysicalViewer,
  query = 'Will the ford hold?',
): Promise<void> {
  screen.stdin.write(query)
  await waitFor(() => expect(screen.plain()).toContain(query))
  screen.stdin.write(ENTER)
  await formsReady(screen, 1)
}

/**
 * Types the four counts from the first, each count's digits as one chunk
 * and `Tab` between them, leaving the last count focused. An empty count
 * is passed over.
 */
export async function typeCounts(
  screen: MountedPhysicalViewer,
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
    if (count !== '') {
      screen.stdin.write(count)
      await yieldMacrotask()
    }
  }
}

/** Waits for a confirmation's title and for its key handler's witness. */
export async function physicalConfirmationShown(
  screen: MountedPhysicalViewer,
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

/**
 * Waits for the form of Line `line`'s Round `round` to be drawn awaiting
 * its counts, nothing typed, then a macrotask, as Ink binds the newly
 * drawn form's keys in a passive effect.
 */
export async function roundAwaitedShown(
  screen: MountedPhysicalViewer,
  line: 1 | 2 | 3 | 4 | 5 | 6,
  round: 1 | 2 | 3,
): Promise<void> {
  await waitFor(() => {
    expect(screen.plain()).toContain(transcriptionTitle(line, round))
    expect(screen.plain()).toContain(stripText({ strip: 'complete' }))
  })
  await yieldMacrotask()
}

/** Types counts that pass every check, waits for the strip to say so, then Enter. */
export async function commitRound(
  screen: MountedPhysicalViewer,
  counts: TypedCounts,
): Promise<void> {
  await typeCounts(screen, counts)
  await waitFor(() =>
    expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
  )
  screen.stdin.write(ENTER)
}
