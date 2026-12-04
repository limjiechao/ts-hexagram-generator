import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { emptyCasting } from '@hexagram/oracle/division'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { lineRetraction } from '#src/viewer/line-retraction.js'
import {
  nextPhysicalState,
  type PhysicalEvent,
  type PhysicalState,
  type TranscriptionDraft,
} from '#src/viewer/physical-flow.js'
import { defaultPhysicalPace } from '#src/viewer/playback-pace.js'
import {
  physicalKeyHints,
  progressLine,
  roundResolvedLines,
  stripText,
  transcriptionTitle,
} from '#src/viewer/viewer-wording.js'

import { waitFor, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_R, ENTER, TAB } from '../support/keystrokes.js'
import {
  physicalConsultation,
  xZhiXCounts,
  xZhiXRound,
  type TypedCounts,
} from '../support/physical-casting.js'
import {
  beginTranscribing,
  commitRound,
  fakePhysicalSteps,
  formsReady,
  mountPhysicalViewer,
  roundAwaitedShown,
  typeCounts,
  unmountAllPhysical,
  type MountedPhysicalViewer,
} from '../support/physical-viewer-mount.js'
import { xZhiXAfter } from '../support/virtual-casting.js'
import { typeKeys } from '../support/virtual-viewer-mount.js'
import { xZhiX } from '../support/x-zhi-x-cast.js'

// Line Retraction (CONTEXT.md; ADR-0038, a client policy; CLI manual,
// section 6.5): `Ctrl+R` silently discards the Picks of the incomplete
// Line, or of the Line just completed before the next Line's first Pick,
// so its Rounds can be transcribed again. The window reaches back at most
// one finished Line; it closes at the next Line's first Pick and does not
// reopen when that Round is retracted; the sixth Line is never retractable
// once the eighteenth Round is committed; and nothing is retracted while a
// resolved Round is shown. Tested as the pure window, as the flow's event,
// and in the Viewer over fake steps: no port, no Journal, no bin.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const asQuery = (text: string): Query => {
  if (!isQuery(text)) throw new Error('a blank Query')
  return text
}

const query = asQuery('Will the ford hold?')

afterEach(() => {
  vi.useRealTimers()
  unmountAllPhysical()
})

/** Only the timers: `waitFor` reads the real clock for its deadline. */
function fakeTimers(): void {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
}

describe('lineRetraction: the window', () => {
  it.each([false, true])(
    'retracts nothing at the Empty Casting (Line just completed: %s)',
    (lineJustCompleted) => {
      expect(lineRetraction(emptyCasting, lineJustCompleted)).toBeUndefined()
    },
  )

  it.each([
    [1, 1, 0],
    [2, 1, 0],
    [4, 2, 3],
    [5, 2, 3],
    [13, 5, 12],
    [16, 6, 15],
    [17, 6, 15],
  ] as const)(
    'after %i Picks retracts the incomplete Line %i, leaving the %i Picks of the finished Lines',
    (taken, line, left) => {
      expect(lineRetraction(xZhiXAfter(taken).casting, false)).toEqual({
        line,
        casting: xZhiXAfter(left).casting,
      })
    },
  )

  it('retracts the incomplete Line, not the one below it, whatever the caller says of a Line just completed', () => {
    expect(lineRetraction(xZhiXAfter(4).casting, true)).toEqual({
      line: 2,
      casting: xZhiXAfter(3).casting,
    })
  })

  it.each([
    [3, 1, 0],
    [6, 2, 3],
    [9, 3, 6],
    [15, 5, 12],
  ] as const)(
    'after %i Picks, the Line just completed, retracts Line %i, leaving %i Picks',
    (taken, line, left) => {
      expect(lineRetraction(xZhiXAfter(taken).casting, true)).toEqual({
        line,
        casting: xZhiXAfter(left).casting,
      })
    },
  )

  it.each([3, 6, 9, 12, 15])(
    'after %i Picks, no Line just completed, retracts nothing',
    (taken) => {
      expect(lineRetraction(xZhiXAfter(taken).casting, false)).toBeUndefined()
    },
  )
})

const noCounts: TypedCounts = {
  pilesLeft: '',
  remainderLeft: '',
  pilesRight: '',
  remainderRight: '',
}

const draftOf = (
  counts: Partial<TypedCounts> = {},
  focus: TranscriptionDraft['focus'] = 'pilesLeft',
): TranscriptionDraft => ({ counts: { ...noCounts, ...counts }, focus })

const transcribing = (
  taken: number,
  draft: TranscriptionDraft = draftOf(),
  lineJustCompleted = false,
): PhysicalState => ({
  stage: {
    stage: 'transcribing',
    query,
    ...xZhiXAfter(taken),
    draft,
    lineJustCompleted,
    helpOpen: false,
  },
  confirming: 'none',
})

/** `Ctrl+R` with the window giving Line `line`, leaving `left` Picks. */
const retracted = (
  line: 1 | 2 | 3 | 4 | 5 | 6,
  left: number,
): PhysicalEvent => ({
  event: 'line retracted',
  line,
  ...xZhiXAfter(left),
})

describe('the flow’s line retracted event', () => {
  it('awaits the retracted Line’s first Round, its typed counts cleared', () => {
    expect(
      nextPhysicalState(
        transcribing(
          4,
          draftOf({ pilesLeft: '5', remainderLeft: '2' }, 'pilesRight'),
        ),
        retracted(2, 3),
      ),
    ).toEqual(transcribing(3))
  })

  it('leaves no Line just completed after retracting the one that was', () => {
    expect(
      nextPhysicalState(transcribing(6, draftOf(), true), retracted(2, 3)),
    ).toEqual(transcribing(3, draftOf(), false))
  })

  it('changes nothing while a resolved Round is shown', () => {
    const resolved: PhysicalState = {
      stage: {
        stage: 'round resolved',
        query,
        resolved: {
          line: 2,
          round: 2,
          stalks: xZhiXAfter(4).round.stalks,
          taken: xZhiXRound(5),
          draft: draftOf(xZhiXCounts(5), 'remainderRight'),
        },
        after: { next: 'round', ...xZhiXAfter(5) },
      },
      confirming: 'none',
    }
    expect(nextPhysicalState(resolved, retracted(2, 3))).toEqual(resolved)
  })

  it('changes nothing while a confirmation is open', () => {
    const open: PhysicalState = {
      ...transcribing(4, draftOf({ pilesLeft: '5' })),
      confirming: 'abandon casting',
    }
    expect(nextPhysicalState(open, retracted(2, 3))).toEqual(open)
  })

  it('changes nothing at the Query box', () => {
    const querying: PhysicalState = {
      stage: { stage: 'query', draft: 'Will', blankRefused: false },
      confirming: 'none',
    }
    expect(nextPhysicalState(querying, retracted(1, 0))).toEqual(querying)
  })
})

/** Mounts wide enough for the longest key hints, Transcriptions shown for no time. */
async function transcribingFrom(taken: number): Promise<MountedPhysicalViewer> {
  const steps = fakePhysicalSteps(xZhiXAfter(taken))
  const screen = await mountPhysicalViewer(
    { steps, pace: { revealMs: 0 } },
    140,
    40,
  )
  await beginTranscribing(screen)
  return screen
}

describe('Ctrl+R at Line 1’s first Round', () => {
  it('does nothing with nothing typed', async () => {
    const screen = await transcribingFrom(0)
    await roundAwaitedShown(screen, 1, 1)
    const before = screen.plain()
    screen.stdin.write(CTRL_R)
    await yieldMacrotask()
    expect(screen.plain()).toBe(before)
    expect(screen.steps.roundAwaited).not.toHaveBeenCalled()
  })

  it('does nothing with counts typed, which stay', async () => {
    const screen = await transcribingFrom(0)
    await typeCounts(screen, xZhiXCounts(1))
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    screen.stdin.write(CTRL_R)
    await yieldMacrotask()
    expect(screen.plain()).toContain(stripText({ strip: 'passes' }))
    expect(screen.plain()).toContain(transcriptionTitle(1, 1))
    expect(screen.steps.roundAwaited).not.toHaveBeenCalled()
  })
})

describe('Ctrl+R mid-Line', () => {
  it('retracts the incomplete Line silently: its first Round awaited again, the counts cleared, the placeholder shown', async () => {
    const screen = await transcribingFrom(0)
    await commitRound(screen, xZhiXCounts(1))
    await roundAwaitedShown(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
    await typeKeys(screen.stdin, ['5', TAB, '2'])
    screen.stdin.write(CTRL_R)
    await roundAwaitedShown(screen, 1, 1)
    expect(screen.plain()).toContain(progressLine(0))
    expect(screen.plain()).not.toMatch(/retract/iu)
    expect(screen.steps.roundAwaited).toHaveBeenCalledWith(emptyCasting)
    // The Line's Rounds are transcribed again.
    await commitRound(screen, xZhiXCounts(1))
    await roundAwaitedShown(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
  })

  it('retracts a Line holding two Rounds', async () => {
    const screen = await transcribingFrom(4)
    await commitRound(screen, xZhiXCounts(5))
    await roundAwaitedShown(screen, 2, 3)
    screen.stdin.write(CTRL_R)
    await roundAwaitedShown(screen, 2, 1)
    expect(screen.plain()).toContain(progressLine(3))
    expect(screen.steps.roundAwaited).toHaveBeenCalledWith(
      xZhiXAfter(3).casting,
    )
  })
})

describe('Ctrl+R on the Line just completed', () => {
  it('retracts it before the next Line’s first Pick, then never the Line before it', async () => {
    const screen = await transcribingFrom(5)
    await commitRound(screen, xZhiXCounts(6))
    await roundAwaitedShown(screen, 3, 1)
    expect(screen.plain()).toContain(progressLine(6))
    screen.stdin.write(CTRL_R)
    await roundAwaitedShown(screen, 2, 1)
    expect(screen.plain()).toContain(progressLine(3))
    expect(screen.steps.roundAwaited).toHaveBeenCalledWith(
      xZhiXAfter(3).casting,
    )
    // Never two finished Lines back.
    screen.stdin.write(CTRL_R)
    await yieldMacrotask()
    expect(screen.plain()).toContain(transcriptionTitle(2, 1))
    expect(screen.plain()).toContain(progressLine(3))
    expect(screen.steps.roundAwaited).toHaveBeenCalledTimes(1)
  })

  it('is closed by the next Line’s first Pick, and not reopened when that Round is retracted', async () => {
    const screen = await transcribingFrom(5)
    await commitRound(screen, xZhiXCounts(6))
    await roundAwaitedShown(screen, 3, 1)
    await commitRound(screen, xZhiXCounts(7))
    await roundAwaitedShown(screen, 3, 2)
    screen.stdin.write(CTRL_R)
    // The incomplete Line alone, not Line 2 below it.
    await roundAwaitedShown(screen, 3, 1)
    expect(screen.plain()).toContain(progressLine(6))
    screen.stdin.write(CTRL_R)
    await yieldMacrotask()
    expect(screen.plain()).toContain(transcriptionTitle(3, 1))
    expect(screen.plain()).toContain(progressLine(6))
    expect(screen.steps.roundAwaited).toHaveBeenCalledTimes(1)
  })
})

/** Begins under fake timers at `taken` Picks and commits the next Round. */
async function resolvedUnderFakeTimers(
  taken: number,
): Promise<MountedPhysicalViewer> {
  const steps = fakePhysicalSteps(xZhiXAfter(taken))
  const screen = await mountPhysicalViewer({ steps }, 140, 40)
  screen.stdin.write(query)
  await waitFor(() => expect(screen.plain()).toContain(query))
  fakeTimers()
  screen.stdin.write(ENTER)
  await formsReady(screen, 1)
  await commitRound(screen, xZhiXCounts(taken + 1))
  await waitFor(() => expect(screen.plain()).toContain(roundResolvedLines[0]))
  // Ink binds the newly drawn stage's keys in a passive effect.
  await yieldMacrotask()
  return screen
}

describe('Ctrl+R while a resolved Round is shown', () => {
  it('is ignored: the Round stays resolved and taken, then the next Round is awaited', async () => {
    const screen = await resolvedUnderFakeTimers(4)
    screen.stdin.write(CTRL_R)
    await yieldMacrotask()
    expect(screen.plain()).toContain(roundResolvedLines[0])
    expect(screen.plain()).toContain(progressLine(4))
    expect(screen.steps.roundAwaited).not.toHaveBeenCalled()
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs)
    await roundAwaitedShown(screen, 2, 3)
    expect(screen.plain()).toContain(progressLine(5))
  })
})

describe('Ctrl+R after the eighteenth Round', () => {
  it('never retracts the sixth Line: ignored during its reveal, the whole Casting kept', async () => {
    const screen = await resolvedUnderFakeTimers(17)
    expect(screen.steps.build).toHaveBeenCalledTimes(1)
    screen.stdin.write(CTRL_R)
    await yieldMacrotask()
    expect(screen.plain()).toContain(roundResolvedLines[0])
    expect(screen.plain()).toContain(progressLine(17))
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs)
    await waitFor(() => expect(screen.steps.keep).toHaveBeenCalledTimes(1))
    screen.stdin.write(CTRL_R)
    await yieldMacrotask()
    expect(screen.steps.roundAwaited).not.toHaveBeenCalled()
    expect(screen.steps.build).toHaveBeenCalledExactlyOnceWith(
      query,
      xZhiX.casting,
    )
    expect(screen.steps.keep).toHaveBeenCalledExactlyOnceWith(
      physicalConsultation(query),
    )
  })
})

describe('the key hints offer Ctrl+R only while a Line can be retracted', () => {
  it('not at Line 1’s first Round', async () => {
    const screen = await transcribingFrom(0)
    expect(screen.plain()).toContain(physicalKeyHints.transcribing)
    expect(screen.plain()).not.toContain(physicalKeyHints.retractable)
  })

  it('at a Line’s second Round, then not once that Line is retracted', async () => {
    const screen = await transcribingFrom(0)
    await commitRound(screen, xZhiXCounts(1))
    await roundAwaitedShown(screen, 1, 2)
    expect(screen.plain()).toContain(physicalKeyHints.retractable)
    screen.stdin.write(CTRL_R)
    await roundAwaitedShown(screen, 1, 1)
    expect(screen.plain()).toContain(physicalKeyHints.transcribing)
    expect(screen.plain()).not.toContain(physicalKeyHints.retractable)
  })

  it('at the next Line’s first Round while the Line just completed can be retracted, then not once it is', async () => {
    const screen = await transcribingFrom(2)
    await commitRound(screen, xZhiXCounts(3))
    await roundAwaitedShown(screen, 2, 1)
    expect(screen.plain()).toContain(physicalKeyHints.retractable)
    screen.stdin.write(CTRL_R)
    await roundAwaitedShown(screen, 1, 1)
    expect(screen.plain()).toContain(physicalKeyHints.transcribing)
  })

  it('not at a Line’s first Round once the window has closed', async () => {
    const screen = await transcribingFrom(5)
    await commitRound(screen, xZhiXCounts(6))
    await roundAwaitedShown(screen, 3, 1)
    await commitRound(screen, xZhiXCounts(7))
    await roundAwaitedShown(screen, 3, 2)
    expect(screen.plain()).toContain(physicalKeyHints.retractable)
    screen.stdin.write(CTRL_R)
    await roundAwaitedShown(screen, 3, 1)
    expect(screen.plain()).toContain(physicalKeyHints.transcribing)
    expect(screen.plain()).not.toContain(physicalKeyHints.retractable)
  })

  it('not while a resolved Round is shown, though its Line could be retracted after', async () => {
    const screen = await resolvedUnderFakeTimers(4)
    expect(screen.plain()).toContain(physicalKeyHints.resolved)
    expect(screen.plain()).not.toContain(physicalKeyHints.retractable)
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs)
    await roundAwaitedShown(screen, 2, 3)
    expect(screen.plain()).toContain(physicalKeyHints.retractable)
  })
})
