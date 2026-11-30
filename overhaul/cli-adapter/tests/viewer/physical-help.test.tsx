import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  nextPhysicalState,
  type PhysicalState,
} from '#src/viewer/physical-flow.js'
import {
  abandonCasting,
  physicalHelpLines,
  physicalHelpTitle,
  progressLine,
  roundResolvedLines,
  stripText,
  transcriptionTitle,
} from '#src/viewer/viewer-wording.js'

import { waitFor, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_C, CTRL_R, ENTER, ESCAPE, TAB } from '../support/keystrokes.js'
import { xZhiXCounts, xZhiXRound } from '../support/physical-casting.js'
import {
  beginTranscribing,
  commitRound,
  formsReady,
  mountPhysicalViewer,
  physicalConfirmationShown,
  roundAwaitedShown,
  typeCounts,
  unmountAllPhysical,
  type MountedPhysicalViewer,
} from '../support/physical-viewer-mount.js'
import { xZhiXAfter } from '../support/virtual-casting.js'
import { typeKeys } from '../support/virtual-viewer-mount.js'

// `hexagram-manual`'s help overlay (CLI manual, section 6.5): `?` opens it
// in the Transcription form's box while the user transcribes, and `?` or
// `Escape` closes it, the Division claiming `Escape` before the shell
// would ask to quit. While open it holds every key but `Ctrl+C`, which,
// like a SIGINT, asks to abandon the Casting. Its text is in glossary terms
// only. Tested as the flow's event and in the Viewer over fake steps: no
// port, no Journal, no bin.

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

const typedCounts = {
  counts: {
    pilesLeft: '5',
    remainderLeft: '2',
    pilesRight: '',
    remainderRight: '',
  },
  focus: 'remainderLeft',
} as const

const transcribing = (helpOpen: boolean): PhysicalState => ({
  stage: {
    stage: 'transcribing',
    query,
    ...xZhiXAfter(4),
    draft: typedCounts,
    lineJustCompleted: false,
    helpOpen,
  },
  confirming: 'none',
})

describe('the flow’s help event', () => {
  it('opens the help overlay while the user transcribes, the counts kept', () => {
    expect(
      nextPhysicalState(transcribing(false), { event: 'help', open: true }),
    ).toEqual(transcribing(true))
  })

  it('closes it, the counts kept', () => {
    expect(
      nextPhysicalState(transcribing(true), { event: 'help', open: false }),
    ).toEqual(transcribing(false))
  })

  it('opens nothing while a resolved Round is shown', () => {
    const resolved: PhysicalState = {
      stage: {
        stage: 'round resolved',
        query,
        resolved: {
          line: 2,
          round: 2,
          stalks: xZhiXAfter(4).round.stalks,
          taken: xZhiXRound(5),
          draft: { counts: xZhiXCounts(5), focus: 'remainderRight' },
        },
        after: { next: 'round', ...xZhiXAfter(5) },
      },
      confirming: 'none',
    }
    expect(nextPhysicalState(resolved, { event: 'help', open: true })).toEqual(
      resolved,
    )
  })

  it('opens nothing while a confirmation is open', () => {
    const open: PhysicalState = {
      ...transcribing(false),
      confirming: 'abandon casting',
    }
    expect(nextPhysicalState(open, { event: 'help', open: true })).toEqual(open)
  })

  it('a cancelled confirmation goes back to the help overlay open', () => {
    const asking = nextPhysicalState(transcribing(true), {
      event: 'quit asked',
    })
    expect(asking.confirming).toBe('abandon casting')
    expect(nextPhysicalState(asking, { event: 'cancelled' })).toEqual(
      transcribing(true),
    )
  })
})

/** Waits for the help overlay's title, first line and key handler. */
async function helpShown(
  screen: MountedPhysicalViewer,
  count = 1,
): Promise<void> {
  await waitFor(() => {
    expect(screen.plain()).toContain(physicalHelpTitle)
    expect(screen.plain()).toContain(physicalHelpLines[0])
  })
  await waitFor(() =>
    expect(screen.onHelpReady.mock.calls.length).toBeGreaterThanOrEqual(count),
  )
}

/** Begins, types counts that pass every check, and opens the help. */
async function helpOverPassingCounts(): Promise<MountedPhysicalViewer> {
  const screen = await mountPhysicalViewer({ pace: { revealMs: 0 } })
  await beginTranscribing(screen)
  await typeCounts(screen, xZhiXCounts(1))
  await waitFor(() =>
    expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
  )
  screen.stdin.write('?')
  await helpShown(screen)
  return screen
}

describe('opening and closing the help overlay', () => {
  it('? opens it in the form’s place', async () => {
    const screen = await helpOverPassingCounts()
    expect(screen.plain()).not.toContain(transcriptionTitle(1, 1))
    expect(screen.plain()).not.toContain(stripText({ strip: 'passes' }))
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('? closes it, the form back with its counts as typed', async () => {
    const screen = await helpOverPassingCounts()
    screen.stdin.write('?')
    await waitFor(() => {
      expect(screen.plain()).not.toContain(physicalHelpTitle)
      expect(screen.plain()).toContain(transcriptionTitle(1, 1))
      expect(screen.plain()).toContain(stripText({ strip: 'passes' }))
    })
  })

  it('Escape closes it, asking nothing', async () => {
    const screen = await helpOverPassingCounts()
    screen.stdin.write(ESCAPE)
    await waitFor(() => {
      expect(screen.plain()).not.toContain(physicalHelpTitle)
      expect(screen.plain()).toContain(stripText({ strip: 'passes' }))
    })
    await yieldMacrotask()
    expect(screen.plain()).not.toContain(abandonCasting.title)
    expect(screen.onConfirmationReady).not.toHaveBeenCalled()
    // Once closed, Escape asks to abandon again.
    screen.stdin.write(ESCAPE)
    await physicalConfirmationShown(screen, abandonCasting.title)
  })

  it('opens again after it is closed', async () => {
    const screen = await helpOverPassingCounts()
    screen.stdin.write('?')
    await waitFor(() => expect(screen.plain()).not.toContain(physicalHelpTitle))
    await yieldMacrotask()
    screen.stdin.write('?')
    await helpShown(screen, 2)
  })

  it('does not open at the Query box, where ? is typed into the Query', async () => {
    const screen = await mountPhysicalViewer()
    screen.stdin.write('Will it?')
    await waitFor(() => expect(screen.plain()).toContain('Will it?'))
    expect(screen.plain()).not.toContain(physicalHelpTitle)
    expect(screen.onHelpReady).not.toHaveBeenCalled()
  })

  it('does not open while a resolved Round is shown', async () => {
    const screen = await mountPhysicalViewer()
    screen.stdin.write(query)
    await waitFor(() => expect(screen.plain()).toContain(query))
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    })
    screen.stdin.write(ENTER)
    await formsReady(screen, 1)
    await commitRound(screen, xZhiXCounts(1))
    await waitFor(() => expect(screen.plain()).toContain(roundResolvedLines[0]))
    await yieldMacrotask()
    screen.stdin.write('?')
    await yieldMacrotask()
    expect(screen.plain()).not.toContain(physicalHelpTitle)
    expect(screen.plain()).toContain(roundResolvedLines[0])
    expect(screen.onHelpReady).not.toHaveBeenCalled()
  })
})

describe('while the help overlay is open', () => {
  it('holds every key from the form: digits, Tab, Backspace, Enter and Ctrl+R change nothing', async () => {
    const screen = await helpOverPassingCounts()
    await typeKeys(screen.stdin, ['7', TAB, '\u007F', ENTER, CTRL_R, 'r'])
    await yieldMacrotask()
    expect(screen.plain()).toContain(physicalHelpTitle)
    expect(screen.steps.roundAwaited).not.toHaveBeenCalled()
    screen.stdin.write('?')
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    expect(screen.plain()).toContain(transcriptionTitle(1, 1))
    expect(screen.plain()).toContain(progressLine(0))
  })

  it('scrolls its own text: G shows its last line, g its first', async () => {
    const screen = await helpOverPassingCounts()
    const last = physicalHelpLines.at(-1) ?? ''
    screen.stdin.write('G')
    await waitFor(() => expect(screen.plain()).toContain(last))
    await yieldMacrotask()
    screen.stdin.write('g')
    await waitFor(() => expect(screen.plain()).toContain(physicalHelpLines[0]))
  })

  it('Ctrl+C asks to abandon the Casting; N goes back to the help, open', async () => {
    const screen = await helpOverPassingCounts()
    screen.stdin.write(CTRL_C)
    await physicalConfirmationShown(screen, abandonCasting.title)
    screen.stdin.write('n')
    await waitFor(() => {
      expect(screen.plain()).not.toContain(abandonCasting.title)
      expect(screen.plain()).toContain(physicalHelpTitle)
    })
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('hears no key while the confirmation is open: G then N leaves it open at its top', async () => {
    const screen = await helpOverPassingCounts()
    screen.stdin.write(CTRL_C)
    await physicalConfirmationShown(screen, abandonCasting.title)
    screen.stdin.write('G')
    await yieldMacrotask()
    screen.stdin.write('n')
    await waitFor(() => {
      expect(screen.plain()).not.toContain(abandonCasting.title)
      expect(screen.plain()).toContain(physicalHelpTitle)
      expect(screen.plain()).toContain(physicalHelpLines[0])
    })
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it.each([
    ['Ctrl+C', (screen: MountedPhysicalViewer) => screen.stdin.write(CTRL_C)],
    ['a SIGINT', (screen: MountedPhysicalViewer) => screen.interrupt()],
  ] as const)(
    '%s asks to abandon; Y abandons, keeping nothing',
    async (_name, quit) => {
      const screen = await helpOverPassingCounts()
      quit(screen)
      await physicalConfirmationShown(screen, abandonCasting.title)
      screen.stdin.write('y')
      await waitFor(() =>
        expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
          ending: 'abandoned',
          by: 'interrupt',
        }),
      )
      expect(screen.steps.build).not.toHaveBeenCalled()
      expect(screen.steps.keep).not.toHaveBeenCalled()
    },
  )

  it('the form, once closed, commits its Round on Enter', async () => {
    const screen = await helpOverPassingCounts()
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await roundAwaitedShown(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
  })
})
