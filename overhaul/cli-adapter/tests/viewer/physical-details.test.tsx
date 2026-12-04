import { afterEach, describe, expect, it, vi } from 'vitest'

import { defaultPhysicalPace } from '#src/viewer/playback-pace.js'
import { physicalHelpTitle, progressLine } from '#src/viewer/viewer-wording.js'

import { colourParameters } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { ENTER } from '../support/keystrokes.js'
import { countsFor } from '../support/physical-casting.js'
import {
  beginTranscribing,
  commitRound,
  formsReady,
  mountPhysicalViewer,
  typeCounts,
  unmountAllPhysical,
  type MountedPhysicalViewer,
} from '../support/physical-viewer-mount.js'

// `hexagram-manual`'s Transcription form as the legacy form drew it (CLI
// manual, section 6.5, and its list of differences): the title and the
// prompts in its words, the pane one row lower, the body centred, its
// colours, the go-back hint on the strip's last row, and `?` heard while a
// resolved Round waits, its rows read whole. Its key lines are pinned with
// every screen's.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const SHIFT_TAB = '\u001B[Z'
/** Round 1's counts for Pick 22, 5, 2, 6 and 2, and the first two alone. */
const passing = countsFor(49, 22)
const typing = { ...passing, pilesRight: '', remainderRight: '' }
const goBack = (pad: number): string => `${' '.repeat(pad)}Shift+Tab: go back`
const title = (round: number, step: number, pad = 32): string =>
  `${' '.repeat(pad)}Line 1/6 · Round ${String(round)}/3 · Step ${String(step)}/4`

// At 120 columns the box has 115 inside: the 95-column body is centred
// 10 in, the title on its own, and the go-back hint ends at the inner edge.
const typingForm = `${title(1, 4, 42)}

          ROUND STALKS:       49
                   ┌───────────┴──────────┐
          ┌── LEFT HEAP ────┐    ┌── RIGHT HEAP ───┐
          │  Piles        5 │    │  Piles        ? │        What Remainder is left in the RIGHT heap?
          │  Fours      × 4 │    │  Fours      × 4 │        (valid 1 to 4)
          │  ─────────────  │    │  ─────────────  │
          │  Subtotal    20 │    │  Subtotal     0 │        ┌─────────────┐
          │  Remainder  + 2 │    │  Remainder  +   │        │             │
          │                 │    │  Hung Stalk + 1 │        └─────────────┘
          │  ─────────────  │    │  ─────────────  │
          │  Total       22 │    │  Total        1 │        ● ● ● ●
          └────────┬────────┘    └────────┬────────┘
                   └───────────┬──────────┘
          COUNTED STALKS:   - 23
          ──────────────────────
          MISSING STALKS      26

          Type the four counts, then press Enter.

${goBack(97)}`

// At 100 columns the 95 inside fit the body exactly: only the title moves.
const resolvedForm = `${title(1, 4)}

ROUND STALKS:       49
         ┌───────────┴──────────┐
┌── LEFT HEAP ────┐    ┌── RIGHT HEAP ───┐
│  Piles        5 │    │  Piles        6 │        Resolved.
│  Fours      × 4 │    │  Fours      × 4 │        Enter to advance (or wait 2.5 s)
│  ─────────────  │    │  ─────────────  │
│  Subtotal    20 │    │  Subtotal    24 │
│  Remainder  + 2 │    │  Remainder  + 2 │
│                 │    │  Hung Stalk + 1 │
│  ─────────────  │    │  ─────────────  │
│  Total       22 │    │  Total       27 │
└────────┬────────┘    └────────┬────────┘
         └───────────┬──────────┘
COUNTED STALKS:   - 49
──────────────────────
MISSING STALKS     0 ✓

✓ Pick 22. The next Round has 44 stalks.

`

afterEach(() => {
  vi.useRealTimers()
  unmountAllPhysical()
})

/** The form's 22 rows inside its border, trailing spaces dropped. */
function formRows(plain: string): string {
  const lines = plain.split('\n')
  const top = lines.findLastIndex((line) => line.includes('╭'))
  return lines
    .slice(top + 1, top + 23)
    .map((line) => line.slice(2, -1).trimEnd())
    .join('\n')
}

const formRow = (plain: string, row: number): string =>
  formRows(plain).split('\n')[row] ?? ''

/**
 * The SGR codes in force at a column of one of the form's rows, as bold
 * (1), dim (2) and a foreground: `1;97`, `36`, or `` for none.
 */
function styleAt(frame: string, row: number, column: number): string {
  const lines = frame.split('\n')
  const line =
    lines[lines.findLastIndex((each) => each.includes('╭')) + 1 + row] ?? ''
  let [bold, dim, fg] = [false, false, 0]
  let seen = 0
  // oxlint-disable-next-line no-control-regex
  for (const match of line.matchAll(/\u001B\[([\d;]*)m|[\s\S]/gu)) {
    if (match[1] === undefined) {
      if (seen === 2 + column) break
      seen += 1
      continue
    }
    for (const code of match[1].split(';').map(Number)) {
      switch (code) {
        case 0:
          ;[bold, dim, fg] = [false, false, 0]
          break
        case 1:
          bold = true
          break
        case 2:
          dim = true
          break
        case 22:
          ;[bold, dim] = [false, false]
          break
        case 39:
          fg = 0
          break
        default:
          if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97))
            fg = code
      }
    }
  }
  return [bold && '1', dim && '2', fg !== 0 && String(fg)]
    .filter(Boolean)
    .join(';')
}

/** Begins and types `counts` at 100 by 40 unless a row says otherwise. */
async function typed(
  counts = typing,
  colour = true,
  columns = 100,
): Promise<MountedPhysicalViewer> {
  const screen = await mountPhysicalViewer({ colour }, columns, 40)
  await beginTranscribing(screen)
  await typeCounts(screen, counts)
  return screen
}

/** The first Round committed and shown resolved, its wait held by fake timers. */
async function resolved(
  revealMs = defaultPhysicalPace.revealMs,
): Promise<MountedPhysicalViewer> {
  const screen = await mountPhysicalViewer({ pace: { revealMs } }, 100, 40)
  screen.stdin.write('Will the ford hold?')
  await waitFor(() => expect(screen.plain()).toContain('Will the ford hold?'))
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
  screen.stdin.write(ENTER)
  await formsReady(screen, 1)
  await commitRound(screen, passing)
  await waitFor(() =>
    expect(screen.plain()).toContain(
      '✓ Pick 22. The next Round has 44 stalks.',
    ),
  )
  return screen
}

describe('the form while the user transcribes', () => {
  it('is the legacy form, centred, in its colours; Shift+Tab goes back a step', async () => {
    const screen = await typed(typing, true, 120)
    await waitFor(() => expect(formRows(screen.plain())).toBe(typingForm))
    // Counts and their `?` stand out, computed values are cyan, the title
    // and hint dim; the prompt and the go-back hint are plain.
    const frame = screen.frame()
    expect(styleAt(frame, 5, 26)).toBe('1;97')
    expect(styleAt(frame, 5, 49)).toBe('1;97')
    expect(styleAt(frame, 9, 26)).toBe('1;97')
    expect(styleAt(frame, 8, 25)).toBe('36')
    expect(styleAt(frame, 12, 25)).toBe('36')
    expect(styleAt(frame, 0, 42)).toBe('2')
    expect(styleAt(frame, 6, 60)).toBe('2')
    expect(styleAt(frame, 5, 60)).toBe('')
    expect(styleAt(frame, 21, 97)).toBe('')
    await yieldMacrotask()
    screen.stdin.write(SHIFT_TAB)
    await waitFor(() => {
      const plain = screen.plain()
      expect([
        formRow(plain, 0),
        formRow(plain, 5).slice(60),
        formRow(plain, 6).slice(60),
      ]).toEqual([
        title(1, 3, 42),
        'How many piles of 4 stalks in the RIGHT heap?',
        '(valid 0 to 12)',
      ])
    })
  })

  it('keeps the bold and the dim without colour', async () => {
    const screen = await typed(typing, false)
    await waitFor(() => expect(formRow(screen.plain(), 0)).toBe(title(1, 4)))
    const frame = screen.frame()
    expect(styleAt(frame, 5, 16)).toBe('1')
    expect(styleAt(frame, 5, 39)).toBe('1')
    expect(styleAt(frame, 0, 32)).toBe('2')
    expect(styleAt(frame, 6, 50)).toBe('2')
    expect(colourParameters(frame)).toEqual([])
  })

  it('names a failing check in bright red on two rows, the go-back hint on the third', async () => {
    const screen = await typed({ ...passing, remainderLeft: '0' })
    await waitFor(() =>
      expect(formRows(screen.plain()).split('\n').slice(19)).toEqual([
        '✗ The left Remainder is 0, not 1 to 4: a heap that counts off evenly leaves a Remainder of 4,',
        'never 0.',
        goBack(77),
      ]),
    )
    expect(styleAt(screen.frame(), 19, 0)).toBe('1;91')
  })
})

describe('a resolved Round', () => {
  it('is the legacy resolved form, in bright green', async () => {
    const screen = await resolved()
    await waitFor(() => expect(formRows(screen.plain())).toBe(resolvedForm))
    // The cards, the gauge and the strip.
    expect(styleAt(screen.frame(), 5, 0)).toBe('1;92')
    expect(styleAt(screen.frame(), 17, 19)).toBe('1;92')
    expect(styleAt(screen.frame(), 19, 0)).toBe('1;92')
  })

  it('names the run’s wait in seconds', async () => {
    const screen = await resolved(3000)
    const wait = 'Enter to advance (or wait 3 s)'
    await waitFor(() => expect(formRow(screen.plain(), 6).slice(50)).toBe(wait))
  })

  it('opens the help on ?, its wait starting again in full once the help closes', async () => {
    const screen = await resolved()
    vi.advanceTimersByTime(1500)
    await yieldMacrotask()
    screen.stdin.write('?')
    await waitFor(() => expect(screen.plain()).toContain(physicalHelpTitle))
    await waitForReady(screen.onHelpReady)
    // The wait stops while the help is open, as it does under a confirmation.
    vi.advanceTimersByTime(5 * defaultPhysicalPace.revealMs)
    await yieldMacrotask()
    expect(screen.plain()).toContain(physicalHelpTitle)
    screen.stdin.write('?')
    await waitFor(() =>
      expect(formRow(screen.plain(), 5)).toContain('Resolved.'),
    )
    await yieldMacrotask()
    vi.advanceTimersByTime(defaultPhysicalPace.revealMs - 1)
    await yieldMacrotask()
    expect(formRow(screen.plain(), 5)).toContain('Resolved.')
    vi.advanceTimersByTime(1)
    await waitFor(() => expect(formRow(screen.plain(), 0)).toBe(title(2, 1)))
    expect(screen.plain()).toContain(progressLine(1))
  })
})
