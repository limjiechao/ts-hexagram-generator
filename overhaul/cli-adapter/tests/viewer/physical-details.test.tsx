import { readFileSync } from 'node:fs'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { defaultPhysicalPace } from '#src/viewer/playback-pace.js'
import {
  abandonCasting,
  physicalHelpHints,
  physicalHelpTitle,
  progressLine,
  tooShortNotice,
  transcriptionTitle,
  verticalStatus,
} from '#src/viewer/viewer-wording.js'

import { colourParameters } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { CTRL_C, ENTER, ESCAPE } from '../support/keystrokes.js'
import { countsFor } from '../support/physical-casting.js'
import {
  beginTranscribing,
  commitRound,
  formsReady,
  mountPhysicalViewer,
  physicalConfirmationShown,
  typeCounts,
  unmountAllPhysical,
  type MountedPhysicalViewer,
  type PhysicalViewerOptions,
} from '../support/physical-viewer-mount.js'

// `hexagram-manual`'s Transcription form as the legacy form drew it (CLI
// manual, section 6.5, and its list of differences): the title and the
// prompts in its words, the pane one row lower, the body centred, its
// colours, the go-back hint on the strip's last row, and `?` heard while a
// resolved Round waits, its rows read whole. Its key lines are pinned with
// every screen's. Its help is the legacy guide's screen, its English as
// edited; Han is masked as `##`, the terms read from the glossary itself.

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

const helpText = `What this is

For some three thousand years the #### has been consulted by
sorting a bundle of dried yarrow stalks by hand. This mode lets you
perform that rite yourself: you do the dividing and counting on the table
before you, and the program quietly records each Division, derives the
Lines, and keeps the Consultation.

You begin with fifty stalks. One is drawn out at the very start and set
aside — never again touched — leaving forty-nine stalks in play.

The four operations (####)

A single Round — the classical four operations (####) — works
the forty-nine stalks (and, in later Rounds, what remains of them) through
four movements. You need only transcribe what each movement leaves in
your hands.

  1. Divide (####). Divide the stalks into two heaps at random — one to
     the left hand, one to the right.

  2. Hang one (####). Take a single stalk from the right heap and hold
     it apart between two fingers. It is counted at the end, but it is
     never sorted.

  3. Count by fours (####). Lay each heap out in piles of four until
     four or fewer stalks remain. Those last few stalks are that
     heap’s Remainder.

  4. Gather the odd stalks (####). Collect the two Remainders together
     with the Hung Stalk and lay them aside: they are the Set-aside.
     Whatever is left returns to the bundle for the next Round.

What you tell the program each Round

Once the two heaps are sorted, the prompt asks you for four numbers. Press
Tab to move forward through the fields, Shift+Tab to move back, and Enter
to confirm once the figures are sound.

  • The left heap’s piles of four — how many complete groups of four
    stalks it yielded.
  • The left heap’s Remainder — the stalks left over once those piles
    are counted off (always one, two, three, or four).
  • The right heap’s piles of four — the same count for the right heap.
  • The right heap’s Remainder — the right heap’s leftover, likewise one
    to four.

Why a Remainder is never zero

A heap that divides evenly into fours does not leave nothing behind — it
leaves a final group of four. In this counting the Remainder is therefore
always one, two, three, or four, and the prompt will gently refuse a zero.

A check drawn from the rite itself

The Set-aside — the Hung Stalk and the two Remainders added together — may
fall only on certain numbers. In a Line’s first Round their sum is either
five or nine; in its second and third it is either four or eight. Any
other total means a full group of four was mistaken for a Remainder —
return it to the piles and count once more.

The count must always balance

Not a single stalk is ever lost. The program adds together —

    four times the left heap’s bundles, plus the left heap’s remainder,
    plus four times the right heap’s bundles, plus the right heap’s
    remainder, and finally the Hung Stalk

— and confirms that the total equals the number of stalks you began the
Round with. MISSING STALKS shows how many are not yet
accounted for, and is marked ✓ once every check passes.

Three Rounds make a Line; six Lines make a Hexagram

Three Rounds settle a single Line, and the Lines are
built from the bottom upward until six in all have formed. With each Round
the pile grows smaller as each Set-aside is removed.

Each Line settles into one of four Line Values:

  • 7 — Young Yang (####): a solid line, at rest.
  • 8 — Young Yin (####): a broken line, at rest.
  • 9 — Old Yang (####): a solid line in motion, which turns into yin.
  • 6 — Old Yin (####): a broken line in motion, which turns into yang.

The Moving Lines — the sixes and the nines — flip polarity,
revealing the Emerging Hexagram beside the Standing Hexagram.

Keys

  Tab / Shift+Tab   move between the four fields
  Enter             confirm the Round (press it again during the pause
                    to move straight on)
  Ctrl+R            retract the Line being transcribed, or the Line just
                    completed
  ? or Esc          close this guide

Take your time. The count before you on the table is the oracle; the
clock is not.`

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

/** A column of one of the form's rows, read as `styleOf` reads it. */
function styleAt(frame: string, row: number, column: number): string {
  const lines = frame.split('\n')
  const top = lines.findLastIndex((each) => each.includes('╭'))
  return styleOf(lines[top + 1 + row] ?? '', 2 + column)
}

/**
 * The SGR codes in force at a column of a frame's row, as bold (1), dim
 * (2) and a foreground: `1;97`, `36`, or `` for none.
 */
function styleOf(line: string, column: number): string {
  let [bold, dim, fg] = [false, false, 0]
  let seen = 0
  // oxlint-disable-next-line no-control-regex
  for (const match of line.matchAll(/\u001B\[([\d;]*)m|[\s\S]/gu)) {
    if (match[1] === undefined) {
      if (seen === column) break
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

type Screen = MountedPhysicalViewer
const keysAt = (first: number, last: number): string =>
  `${physicalHelpHints}   ${verticalStatus(first, last, 100)}`
// 38 rows of 100 give a handle of 14.
const [handle, track] = ['█'.repeat(14), '░'.repeat(24)]
const han = (text: string): string[] => text.match(/\p{Script=Han}+/gu) ?? []
/** A help row at 100 columns, past its padding and before the scrollbar. */
const textOf = (row: string): string =>
  row
    .replaceAll(/\p{Script=Han}/gu, '##')
    .slice(1, 98)
    .trimEnd()
// The Work, the four operations' own term and each one's, and the four
// Line Values, as the glossary gives them.
const glossaryTerms = new RegExp(
  [
    String.raw`independent of any Edition: the (\p{Script=Han}+) `,
    String.raw`One pass of the four operations \(([^)]+)\)`,
    String.raw`\*\*(?:Old|Young) Y[a-z]+ \d\*\* \((\p{Script=Han}+)\)`,
  ].join('|'),
  'gu',
)

/** A help frame: its title, text, scrollbar and key line. */
function helpScreen(plain: string) {
  const rows = plain.split('\n')
  const body = rows.slice(1, -1)
  return {
    title: textOf(rows[0] ?? ''),
    text: body.map(textOf),
    // A Chinese character takes two columns but one place in the string.
    bar: body
      .map((row) => row.replaceAll(/\p{Script=Han}/gu, '##').charAt(98))
      .join(''),
    keys: textOf(rows.at(-1) ?? ''),
  }
}
const shows = (screen: Screen, part: 'title' | 'keys', expected: string) =>
  waitFor(() => expect(helpScreen(screen.plain())[part]).toBe(expected))
const scrolled = (screen: Screen, key: string, keys: string) => {
  screen.stdin.write(key)
  return shows(screen, 'keys', keys)
}
const helpStyles = (screen: Screen, rows: number[], column = 1) =>
  rows.map((row) => styleOf(screen.frame().split('\n')[row] ?? '', column))

/** Begins at 100 by 40 and opens the help, waiting for it and its witness. */
async function helpOpened(options: PhysicalViewerOptions = {}) {
  const screen = await mountPhysicalViewer(options, 100, 40)
  await beginTranscribing(screen)
  screen.stdin.write('?')
  await shows(screen, 'title', physicalHelpTitle)
  await waitForReady(screen.onHelpReady)
  return screen
}

describe('the help, a screen of its own', () => {
  it('is the whole screen: its title, its text’s first rows, the scrollbar and the key line', async () => {
    const screen = await helpOpened()
    expect(helpScreen(screen.plain())).toEqual({
      title: physicalHelpTitle,
      text: helpText.split('\n').slice(0, 38),
      bar: `${handle}${track}`,
      keys: keysAt(1, 38),
    })
    // The title bold grey, a heading bold bright white, the text plain, the
    // key line and the scrollbar dim.
    expect(helpStyles(screen, [0, 1, 3, 39])).toEqual(['1;90', '1;97', '', '2'])
    expect(helpStyles(screen, [1], 98)).toEqual(['2'])
  })

  it('keeps the bold and the dim without colour, the closing lines plain', async () => {
    const screen = await helpOpened({ colour: false })
    expect(helpStyles(screen, [0, 1, 39])).toEqual(['1', '1', '2'])
    await scrolled(screen, 'G', keysAt(63, 100))
    expect(helpStyles(screen, [37, 38])).toEqual(['', ''])
    expect(colourParameters(screen.frame())).toEqual([])
  })

  it('pages to its end: the whole text, the closing lines grey, its only Chinese the glossary’s terms', async () => {
    const glossary = readFileSync(
      new URL('../../../../CONTEXT.md', import.meta.url),
      'utf8',
    )
    const found = [...glossary.matchAll(glossaryTerms)].flatMap((match) =>
      han(match.slice(1).join(' ')),
    )
    const screen = await helpOpened()
    const rows: string[] = []
    const take = (offset: number): void => {
      rows.splice(offset, Infinity, ...screen.plain().split('\n').slice(1, -1))
    }
    take(0)
    await scrolled(screen, '\u001B[6~', keysAt(38, 75))
    take(37)
    await scrolled(screen, 'G', keysAt(63, 100))
    take(62)
    expect(rows.map(textOf).join('\n')).toBe(helpText)
    expect(helpScreen(screen.plain()).bar).toBe(`${track}${handle}`)
    expect(helpStyles(screen, [28, 37, 38])).toEqual(['1;97', '90', '90'])
    // In the glossary's order: the operations' own term and each one's
    // (:44), Line Values 6, 7, 8, 9 (:163-164), the Work (:234); the help
    // gives the Work, the own term twice, each operation, then 7, 8, 9, 6.
    expect(han(rows.join('\n'))).toEqual(
      [9, 0, 0, 1, 2, 3, 4, 6, 7, 8, 5].map((index) => found[index]),
    )
    expect(found).toHaveLength(10)
  })

  it('Esc closes it on a Casting opened from Home, which goes on', async () => {
    const screen = await helpOpened({ escapeTo: 'Home' })
    screen.stdin.write(ESCAPE)
    await waitFor(() =>
      expect(screen.plain()).toContain(transcriptionTitle(1, 1)),
    )
    await yieldMacrotask()
    expect(screen.plain()).not.toContain(abandonCasting.title)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('is drawn at any height; once closed under 34 rows, the notice replaces the form', async () => {
    const screen = await helpOpened()
    screen.resizeTo(100, 30)
    await shows(screen, 'keys', keysAt(1, 28))
    // A resize may draw the help again before its keys are bound.
    await yieldMacrotask()
    screen.stdin.write('?')
    await waitFor(() => {
      expect(screen.plain()).toContain(tooShortNotice(30)[0])
      expect(screen.plain()).not.toContain(physicalHelpTitle)
    })
  })

  it('Ctrl+C asks with the help’s title in view; N returns to the help at its top', async () => {
    const screen = await helpOpened()
    await scrolled(screen, 'G', keysAt(63, 100))
    screen.stdin.write(CTRL_C)
    await physicalConfirmationShown(screen, abandonCasting.title)
    expect(helpScreen(screen.plain()).title).toBe(physicalHelpTitle)
    await scrolled(screen, 'n', keysAt(1, 38))
    expect(screen.plain()).not.toContain(abandonCasting.title)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })
})
