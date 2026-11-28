import { describe, expect, it } from 'vitest'

import { textWidth } from '#src/readout/text-width.js'
import {
  abandonCasting,
  automaticViewerTitle,
  blankQueryLine,
  collapsedTabCount,
  discardConsultation,
  horizontalStatus,
  keepFailedLine,
  keepingLine,
  keyHints,
  leaveQuery,
  numberedTabLabel,
  progressLine,
  queryHint,
  queryPlaceholder,
  sliderHeaps,
  sliderTitle,
  tabLabels,
  typedRevealHeading,
  typedRevealRound,
  typedPickHeading,
  typedRevealSkip,
  verticalStatus,
  virtualKeyHints,
  virtualViewerTitle,
  sweepingSliderTitle,
  wrapChip,
} from '#src/viewer/viewer-wording.js'

// The full-screen Readout's own strings: the tab bar, the footer's key
// hints and status, the keep's lines and the confirmations (CLI manual,
// sections 5 and 6.1). Each is pinned whole, so a change to one is a
// change a reviewer sees.

describe('the tab bar', () => {
  it('labels the four tabs as today', () => {
    expect(tabLabels).toEqual({
      casting: 'Casting',
      transformation: 'Transformation',
      standing: 'Standing Hexagram',
      emerging: 'Emerging Hexagram',
    })
  })

  it('puts the digit that jumps to a tab before its label', () => {
    expect(numberedTabLabel(1, 'Casting')).toBe('<1> Casting')
    expect(numberedTabLabel(2, 'Transformation')).toBe('<2> Transformation')
    expect(numberedTabLabel(4, 'Emerging Hexagram')).toBe(
      '<4> Emerging Hexagram',
    )
  })

  it('counts the tabs after the active one when the bar is too narrow', () => {
    expect(collapsedTabCount(2, 4)).toBe(' (2/4)')
    expect(collapsedTabCount(1, 4)).toBe(' (1/4)')
  })
})

describe('the footer', () => {
  it('reads the Readout key hints as today', () => {
    expect(keyHints.readout).toBe(
      'Tab switch · ↑↓ scroll · </> pan · g/G ends · Esc quit',
    )
  })

  it('reads the failed keep key hints with r first and Esc discarding', () => {
    expect(keyHints.keepFailed).toBe(
      'r retry · Tab switch · ↑↓ scroll · </> pan · Esc discard',
    )
  })

  it('reads the Query box key hints as today', () => {
    expect(keyHints.query).toBe('Esc: quit   Ctrl+C: quit')
  })

  it('every key hint fits an 80-column terminal less its padding and scrollbar', () => {
    for (const hint of Object.values(keyHints))
      expect(textWidth(hint)).toBeLessThanOrEqual(77)
  })

  it('shows the rows in view and the rows in all', () => {
    expect(verticalStatus(3, 20, 41)).toBe('▲ 3–20 of 41 ▼')
  })

  it('shows the columns in view and the columns in all', () => {
    expect(horizontalStatus(1, 117, 132)).toBe('◀ 1–117 of 132 ▶')
  })

  it('shows the width a tab wraps at', () => {
    expect(wrapChip(96)).toBe('wrap 96')
  })

  it('reads the keep’s two lines in the glossary’s terms', () => {
    expect(keepingLine).toBe('Keeping the Consultation…')
    expect(keepFailedLine).toBe(
      'The Journal cannot be written. Press r to retry.',
    )
  })
})

describe('the confirmations', () => {
  it('asks before leaving a typed Query', () => {
    expect(leaveQuery).toEqual({
      title: 'Leave this Query?',
      body: [
        'The Query typed has not been cast.',
        'Confirming quits and keeps nothing.',
      ],
      prompt: 'Press Y to quit · N to go on typing',
    })
  })

  it('asks before abandoning a Casting in progress', () => {
    expect(abandonCasting).toEqual({
      title: 'Abandon this Casting?',
      body: [
        'The Casting in progress will not be kept.',
        'Confirming quits and keeps nothing.',
      ],
      prompt: 'Press Y to quit · N to go on',
    })
  })

  it('asks before discarding a Consultation that was not kept', () => {
    expect(discardConsultation).toEqual({
      title: 'Discard this Consultation?',
      body: [
        'It could not be kept in the Journal.',
        'Confirming quits without keeping it.',
      ],
      prompt: 'Press Y to discard · N to go back',
    })
  })
})

// The strings Automatic Division's playback draws (CLI manual, section 6.3).

describe('the Query box', () => {
  it('titles the Viewer by its Division Method', () => {
    expect(automaticViewerTitle).toBe('Consultation · Automatic Division')
  })

  it('reads the placeholder and the hint in the glossary’s terms', () => {
    expect(queryPlaceholder).toBe('Enter your Query.')
    expect(queryHint).toBe('Type your Query and press Enter.')
  })

  it('refuses a blank Query with plain casting’s line', () => {
    expect(blankQueryLine).toBe('A Query cannot be blank.')
  })
})

describe('the playback’s footer', () => {
  it('shows one square for each of the eighteen Rounds, the shown ones filled', () => {
    expect(progressLine(3)).toBe(
      `Casting in progress ·  ■■■${'□'.repeat(15)}  3/18`,
    )
  })

  it('shows every square empty before any Round, and every one filled at the end', () => {
    expect(progressLine(0)).toBe(
      `Casting in progress ·  ${'□'.repeat(18)}  0/18`,
    )
    expect(progressLine(18)).toBe(
      `Casting in progress ·  ${'■'.repeat(18)}  18/18`,
    )
  })

  it('reads the slider’s and the typed reveal’s key hints with the key named Space', () => {
    expect(keyHints.slider).toBe(
      'Space: skip   </>: pan   Esc: quit   Ctrl+C: quit',
    )
    expect(keyHints.typed).toBe('Space: skip   Esc: quit   Ctrl+C: quit')
  })
})

describe('the settling slider', () => {
  it('titles each Round by its Line and Round', () => {
    expect(sliderTitle(2, 3)).toBe(
      'Line 2/6 · Round 3/3 — the machine divides the stalks',
    )
    expect(sliderTitle(1, 1)).toBe(
      'Line 1/6 · Round 1/3 — the machine divides the stalks',
    )
  })

  it('shows a turning glyph in each heap while it moves, never a number', () => {
    expect(sliderHeaps(49, { settled: false, glyph: '⠋' })).toBe(
      'Stalks: 49 | Left Heap:  ⠋ | Right Heap:  ⠋ | Hung Stalk: 1',
    )
  })

  it('shows the Pick’s heaps once settled, the Right Heap holding the Hung Stalk', () => {
    expect(
      sliderHeaps(49, { settled: true, leftHeap: 24, rightHeap: 25 }),
    ).toBe('Stalks: 49 | Left Heap: 24 | Right Heap: 25 | Hung Stalk: 1')
  })

  it('pads a one-digit heap to two columns, as a glyph is', () => {
    expect(sliderHeaps(49, { settled: true, leftHeap: 3, rightHeap: 46 })).toBe(
      'Stalks: 49 | Left Heap:  3 | Right Heap: 46 | Hung Stalk: 1',
    )
  })

  it('keeps the heaps row as wide settled as moving, for two-digit heaps', () => {
    expect(
      textWidth(
        sliderHeaps(44, { settled: true, leftHeap: 20, rightHeap: 24 }),
      ),
    ).toBe(textWidth(sliderHeaps(44, { settled: false, glyph: '⠙' })))
  })
})

describe('the typed reveal', () => {
  it('heads the box by what the machine does', () => {
    expect(typedRevealHeading).toBe('Automatic Division in progress')
  })

  it('names the Round while its Pick is still to appear', () => {
    expect(typedRevealRound(2, 3)).toBe(
      'Line 2/6 · Round 3/3 — the machine divides the stalks',
    )
  })

  it('says how to skip', () => {
    expect(typedRevealSkip).toBe('Press Space to skip the rest.')
  })
})

describe('hexagram-interactive’s own strings', () => {
  it('titles the Viewer for Virtual Division', () => {
    expect(virtualViewerTitle).toBe('Consultation · Virtual Division')
  })

  it('titles the sweeping slider by the Round and the key that divides', () => {
    expect(sweepingSliderTitle(2, 3)).toBe(
      'Line 2/6 · Round 3/3 — press Space to divide the stalks',
    )
    expect(sweepingSliderTitle(1, 1)).toBe(
      'Line 1/6 · Round 1/3 — press Space to divide the stalks',
    )
  })

  it('heads the typed Pick box by the Round alone', () => {
    expect(typedPickHeading(2, 3)).toBe('Line 2/6 · Round 3/3')
    expect(typedPickHeading(6, 1)).toBe('Line 6/6 · Round 1/3')
  })

  it('reads the key hints while the user divides', () => {
    expect(virtualKeyHints).toEqual({
      slider: 'Space: divide   </>: pan   Esc: quit   Ctrl+C: quit',
      typed: 'Enter: divide   Esc: quit   Ctrl+C: quit',
    })
  })
})
