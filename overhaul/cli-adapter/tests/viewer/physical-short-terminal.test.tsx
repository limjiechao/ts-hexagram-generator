import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { defaultPhysicalPace } from '#src/viewer/playback-pace.js'
import {
  abandonCasting,
  physicalHelpTitle,
  physicalKeyHints,
  progressLine,
  roundResolvedLines,
  stripText,
  tooShortNotice,
  transcriptionTitle,
} from '#src/viewer/viewer-wording.js'

import { waitFor, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_C, CTRL_R, ENTER, ESCAPE, TAB } from '../support/keystrokes.js'
import { xZhiXCounts } from '../support/physical-casting.js'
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
import { typeKeys } from '../support/virtual-viewer-mount.js'

// `hexagram-manual` on a terminal that shrinks under 32 rows during a
// Casting (CLI manual, section 6.5; ADR-0010): a notice to make it taller
// replaces the Transcription form, or the help overlay, and nothing
// transcribed is lost. While it shows no key reaches the form, a resolved
// Round's while runs on, and quitting still asks first. Tested in the
// Viewer over fake steps: no port, no Journal, no bin.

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

/** Waits for the notice that the terminal is `rows` tall, the form gone. */
async function noticeShown(
  screen: MountedPhysicalViewer,
  rows: number,
): Promise<void> {
  await waitFor(() => {
    for (const row of tooShortNotice(rows))
      expect(screen.plain()).toContain(row)
    expect(screen.plain()).not.toContain(stripText({ strip: 'complete' }))
    expect(screen.plain()).not.toContain(stripText({ strip: 'passes' }))
  })
}

/** Begins at 100 by 40 and types counts that pass every check. */
async function passingCountsTyped(): Promise<MountedPhysicalViewer> {
  const screen = await mountPhysicalViewer({ pace: { revealMs: 0 } })
  await beginTranscribing(screen)
  await typeCounts(screen, xZhiXCounts(1))
  await waitFor(() =>
    expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
  )
  return screen
}

describe('while the user transcribes', () => {
  it('shows the notice with its rows in place of the form, and its own key hints', async () => {
    const screen = await passingCountsTyped()
    screen.resizeTo(100, 28)
    await noticeShown(screen, 28)
    expect(screen.plain()).not.toContain(transcriptionTitle(1, 1))
    expect(screen.plain()).toContain(physicalKeyHints.tooShort)
    expect(screen.plain()).not.toContain(physicalKeyHints.transcribing)
  })

  it('names the rows as the terminal changes, until it is 32 rows tall', async () => {
    const screen = await passingCountsTyped()
    screen.resizeTo(100, 31)
    await noticeShown(screen, 31)
    screen.resizeTo(100, 20)
    await noticeShown(screen, 20)
    screen.resizeTo(100, 32)
    await waitFor(() => {
      expect(screen.plain()).not.toContain(tooShortNotice(20)[1])
      expect(screen.plain()).toContain(stripText({ strip: 'passes' }))
    })
  })

  it('loses nothing transcribed: grown back, the counts as typed, and Enter commits', async () => {
    const screen = await passingCountsTyped()
    screen.resizeTo(100, 28)
    await noticeShown(screen, 28)
    screen.resizeTo(100, 40)
    await waitFor(() => {
      expect(screen.plain()).toContain(transcriptionTitle(1, 1))
      expect(screen.plain()).toContain(stripText({ strip: 'passes' }))
    })
    await yieldMacrotask()
    screen.stdin.write(ENTER)
    await roundAwaitedShown(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
  })

  it('lets no key reach the form: digits, Tab, Backspace, Enter and Ctrl+R change nothing', async () => {
    const screen = await passingCountsTyped()
    screen.resizeTo(100, 28)
    await noticeShown(screen, 28)
    await yieldMacrotask()
    await typeKeys(screen.stdin, ['7', TAB, '\u007F', ENTER, CTRL_R, '?'])
    await yieldMacrotask()
    expect(screen.plain()).toContain(progressLine(0))
    expect(screen.plain()).not.toContain(physicalHelpTitle)
    screen.resizeTo(100, 40)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
    expect(screen.plain()).toContain(transcriptionTitle(1, 1))
    expect(screen.plain()).toContain(progressLine(0))
    expect(screen.plain()).not.toContain(physicalHelpTitle)
  })

  it.each([
    [
      'Escape',
      (screen: MountedPhysicalViewer) => screen.stdin.write(ESCAPE),
      'escape',
    ],
    [
      'Ctrl+C',
      (screen: MountedPhysicalViewer) => screen.stdin.write(CTRL_C),
      'interrupt',
    ],
    [
      'a SIGINT',
      (screen: MountedPhysicalViewer) => screen.interrupt(),
      'interrupt',
    ],
  ] as const)(
    '%s still asks to abandon; Y abandons, keeping nothing',
    async (_name, quit, by) => {
      const screen = await passingCountsTyped()
      screen.resizeTo(100, 28)
      await noticeShown(screen, 28)
      await yieldMacrotask()
      quit(screen)
      await physicalConfirmationShown(screen, abandonCasting.title)
      screen.stdin.write('y')
      await waitFor(() =>
        expect(screen.onEnd).toHaveBeenCalledExactlyOnceWith({
          ending: 'abandoned',
          by,
        }),
      )
      expect(screen.steps.build).not.toHaveBeenCalled()
      expect(screen.steps.keep).not.toHaveBeenCalled()
    },
  )

  it('N goes back to the notice, the counts kept', async () => {
    const screen = await passingCountsTyped()
    screen.resizeTo(100, 28)
    await noticeShown(screen, 28)
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await physicalConfirmationShown(screen, abandonCasting.title)
    screen.stdin.write('n')
    await noticeShown(screen, 28)
    screen.resizeTo(100, 40)
    await waitFor(() =>
      expect(screen.plain()).toContain(stripText({ strip: 'passes' })),
    )
  })

  it('replaces the help overlay too, which is open again once grown back', async () => {
    const screen = await passingCountsTyped()
    screen.stdin.write('?')
    await waitFor(() => expect(screen.plain()).toContain(physicalHelpTitle))
    screen.resizeTo(100, 28)
    await noticeShown(screen, 28)
    expect(screen.plain()).not.toContain(physicalHelpTitle)
    screen.resizeTo(100, 40)
    await waitFor(() => expect(screen.plain()).toContain(physicalHelpTitle))
  })
})

describe('while a resolved Round is shown', () => {
  it('shows the notice; the Round’s while runs on, and grown back the next Round is awaited', async () => {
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
    // Most of the while passes before the resize, the rest after it, so a
    // wait drawn again and started afresh by the notice would not be out.
    const before = 1500
    vi.advanceTimersByTime(before)
    await yieldMacrotask()
    expect(screen.plain()).toContain(roundResolvedLines[0])
    screen.resizeTo(100, 28)
    await waitFor(() => {
      for (const row of tooShortNotice(28))
        expect(screen.plain()).toContain(row)
      expect(screen.plain()).not.toContain(roundResolvedLines[0])
    })
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs - before)
    await yieldMacrotask()
    screen.resizeTo(100, 40)
    await roundAwaitedShown(screen, 1, 2)
    expect(screen.plain()).toContain(progressLine(1))
  })

  it('still asks to abandon on Escape', async () => {
    const screen = await mountPhysicalViewer({ pace: { revealMs: 60_000 } })
    await beginTranscribing(screen)
    await commitRound(screen, xZhiXCounts(1))
    await waitFor(() => expect(screen.plain()).toContain(roundResolvedLines[0]))
    screen.resizeTo(100, 28)
    await waitFor(() => expect(screen.plain()).toContain(tooShortNotice(28)[0]))
    await yieldMacrotask()
    screen.stdin.write(ESCAPE)
    await physicalConfirmationShown(screen, abandonCasting.title)
  })
})

describe('outside a Casting', () => {
  it('shows no notice at the Query box', async () => {
    const screen = await mountPhysicalViewer()
    screen.resizeTo(100, 28)
    screen.stdin.write('Will')
    await waitFor(() => expect(screen.plain()).toContain('Will'))
    expect(screen.plain()).not.toContain(tooShortNotice(28)[0])
  })
})
