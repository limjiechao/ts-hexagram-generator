import { describe, expect, it } from 'vitest'

import { textWidth } from '#src/readout/text-width.js'
import {
  abandonCasting,
  automaticViewerTitle,
  blankQueryLine,
  collapsedTabCount,
  countPrompts,
  countRange,
  diagramLabels,
  discardConsultation,
  horizontalStatus,
  keepFailedLine,
  keepingLine,
  keyHints,
  leaveQuery,
  missingStalksValue,
  numberedTabLabel,
  physicalHelpHints,
  physicalHelpLines,
  physicalHelpTitle,
  physicalKeyHints,
  physicalViewerTitle,
  progressLine,
  queryHint,
  queryPlaceholder,
  roundResolved,
  roundResolvedWait,
  sliderHeaps,
  sliderTitle,
  stripText,
  sweepingSliderTitle,
  tabLabels,
  tooShortNotice,
  transcriptionStep,
  transcriptionTitle,
  typedPickHeading,
  typedRevealHeading,
  typedRevealRound,
  typedRevealSkip,
  verticalStatus,
  virtualKeyHints,
  virtualViewerTitle,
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
      title: 'Discard this Query?',
      body: [
        'The Query typed has not been cast.',
        'Confirming will discard it and quit.',
      ],
      prompt: 'Press Y to discard · N to keep typing',
    })
  })

  it('asks before abandoning a Casting in progress', () => {
    expect(abandonCasting).toEqual({
      title: 'Discard this Consultation?',
      body: [
        'The Casting in progress has not been kept.',
        'Confirming will discard it and quit.',
      ],
      prompt: 'Press Y to discard · N to keep casting',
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
    expect(queryPlaceholder).toBe('Enter your Query for the oracle.')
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
    expect(
      sliderHeaps(49, { settled: false, leftGlyph: '⠋', rightGlyph: '⠋' }),
    ).toBe('Stalks: 49 | Left Heap:  ⠋ | Right Heap:  ⠋ + 1 Hung Stalk')
  })

  it('shows the Pick’s heaps once settled, the Right Heap without the Hung Stalk', () => {
    expect(
      sliderHeaps(49, { settled: true, leftHeap: 24, rightHeap: 24 }),
    ).toBe('Stalks: 49 | Left Heap: 24 | Right Heap: 24 + 1 Hung Stalk')
  })

  it('pads a one-digit heap to two columns, as a glyph is', () => {
    expect(sliderHeaps(49, { settled: true, leftHeap: 3, rightHeap: 45 })).toBe(
      'Stalks: 49 | Left Heap:  3 | Right Heap: 45 + 1 Hung Stalk',
    )
  })

  it('keeps the heaps row as wide settled as moving, for two-digit heaps', () => {
    expect(
      textWidth(
        sliderHeaps(44, { settled: true, leftHeap: 20, rightHeap: 24 }),
      ),
    ).toBe(
      textWidth(
        sliderHeaps(44, { settled: false, leftGlyph: '⠙', rightGlyph: '⠏' }),
      ),
    )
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

describe('hexagram-manual’s own strings', () => {
  it('titles the Viewer for Physical Division', () => {
    expect(physicalViewerTitle).toBe('Consultation · Physical Division')
  })

  it('titles the Transcription form by the Round, then the step', () => {
    expect(transcriptionTitle(2, 3)).toBe('Line 2/6 · Round 3/3')
    expect(transcriptionTitle(1, 1)).toBe('Line 1/6 · Round 1/3')
    expect(transcriptionTitle(6, 2)).toBe('Line 6/6 · Round 2/3')
    expect(transcriptionStep(1)).toBe(' · Step 1/4')
    expect(transcriptionStep(4)).toBe(' · Step 4/4')
  })

  it('asks for each count as the legacy form did, a Remainder by its term', () => {
    expect(countPrompts).toEqual({
      pilesLeft: 'How many piles of 4 stalks in the LEFT heap?',
      remainderLeft: 'What Remainder is left in the LEFT heap?',
      pilesRight: 'How many piles of 4 stalks in the RIGHT heap?',
      remainderRight: 'What Remainder is left in the RIGHT heap?',
    })
  })

  it.each([
    ['pilesLeft', 49, '(valid 0 to 12)'],
    ['pilesRight', 49, '(valid 0 to 12)'],
    ['pilesLeft', 44, '(valid 0 to 11)'],
    ['pilesRight', 40, '(valid 0 to 10)'],
    ['pilesLeft', 36, '(valid 0 to 9)'],
    ['pilesRight', 32, '(valid 0 to 8)'],
    ['remainderLeft', 49, '(valid 1 to 4)'],
    ['remainderRight', 32, '(valid 1 to 4)'],
  ] as const)(
    'hints the range of %s at %i stalks: %s',
    (count, stalks, hint) => {
      expect(countRange(count, stalks)).toBe(hint)
    },
  )

  it('labels the diagram, the Hung Stalk by its glossary term', () => {
    expect(diagramLabels).toEqual({
      roundStalks: 'ROUND STALKS:',
      counted: 'COUNTED STALKS:',
      missing: 'MISSING STALKS',
      leftHeap: 'LEFT HEAP',
      rightHeap: 'RIGHT HEAP',
      piles: 'Piles',
      fours: 'Fours',
      subtotal: 'Subtotal',
      remainder: 'Remainder',
      hungStalk: 'Hung Stalk',
      total: 'Total',
    })
  })

  it('reads the lines beside a resolved Round, naming the run’s wait', () => {
    expect(roundResolved).toBe('Resolved.')
    expect(roundResolvedWait(2500)).toBe('Enter to advance (or wait 2.5 s)')
    expect(roundResolvedWait(3000)).toBe('Enter to advance (or wait 3 s)')
  })

  it('names the rows a too-short terminal has and the 34 it needs', () => {
    expect(tooShortNotice(28)).toEqual([
      'This terminal is 28 rows tall; Physical Division needs at least 34.',
      'Make it taller to go on. Nothing transcribed is lost.',
    ])
    expect(tooShortNotice(31)[0]).toBe(
      'This terminal is 31 rows tall; Physical Division needs at least 34.',
    )
  })

  it('titles and hints the help overlay', () => {
    expect(physicalHelpTitle).toBe('Physical Division · the four counts')
    expect(physicalHelpHints).toBe(
      '↑↓ scroll · PgUp/PgDn page · g/G ends · ? or Esc close',
    )
  })

  it('quotes no classical text in the help overlay, in glossary terms only', () => {
    for (const line of physicalHelpLines)
      expect(line).not.toMatch(/[\u3400-\u9FFF\uF900-\uFAFF]/u)
  })

  it('reads the key hints while the user transcribes', () => {
    expect(physicalKeyHints).toEqual({
      transcribing:
        'Enter: commit   Tab/Shift+Tab: field   Esc: quit   Ctrl+C: quit   · ?: help',
      retractable:
        'Enter: commit   Tab/Shift+Tab: field   Esc: quit   Ctrl+C: quit   · Ctrl+R retract Line   · ?: help',
      resolved: 'Enter: advance   Esc: quit   Ctrl+C: quit   · ?: help',
      tooShort: 'Esc: quit   Ctrl+C: quit',
    })
  })
})

describe('the strip under the Transcription form', () => {
  const evenly =
    'a heap that counts off evenly leaves a Remainder of 4, never 0.'

  it('shows a neutral placeholder, unmarked, while a count is missing', () => {
    expect(stripText({ strip: 'complete' })).toBe(
      'Type the four counts, then press Enter.',
    )
  })

  it('marks no incomplete Transcription with a cross or a tick', () => {
    expect(stripText({ strip: 'complete' })).not.toMatch(/[✗✓]/u)
  })

  it('names the left Remainder outside 1 to 4, marked with a cross', () => {
    expect(stripText({ strip: 'remainders', left: 0, right: undefined })).toBe(
      `✗ The left Remainder is 0, not 1 to 4: ${evenly}`,
    )
  })

  it('names the right Remainder outside 1 to 4, marked with a cross', () => {
    expect(stripText({ strip: 'remainders', left: undefined, right: 7 })).toBe(
      `✗ The right Remainder is 7, not 1 to 4: ${evenly}`,
    )
  })

  it('names both Remainders outside 1 to 4, left first, marked with a cross', () => {
    expect(stripText({ strip: 'remainders', left: 0, right: 5 })).toBe(
      `✗ The left and right Remainders are 0 and 5, not 1 to 4: ${evenly}`,
    )
  })

  it('names a Set-aside that is not 5 or 9 in a Line’s first Round', () => {
    expect(
      stripText({
        strip: 'set-aside',
        remainderLeft: 1,
        remainderRight: 1,
        firstRound: true,
      }),
    ).toBe(
      '✗ The Set-aside, 1 + 1 + 1 = 3, is not 5 or 9: the Remainders are miscounted.',
    )
  })

  it('names a Set-aside that is not 4 or 8 in a Line’s second or third Round', () => {
    expect(
      stripText({
        strip: 'set-aside',
        remainderLeft: 2,
        remainderRight: 2,
        firstRound: false,
      }),
    ).toBe(
      '✗ The Set-aside, 1 + 2 + 2 = 5, is not 4 or 8: the Remainders are miscounted.',
    )
  })

  it('names counts that do not make the Round’s stalks', () => {
    expect(stripText({ strip: 'conservation', counted: 45, stalks: 49 })).toBe(
      '✗ The counts make 45 stalks, not 49.',
    )
    expect(stripText({ strip: 'conservation', counted: 50, stalks: 44 })).toBe(
      '✗ The counts make 50 stalks, not 44.',
    )
  })

  it('marks a Transcription that passes every check with a tick', () => {
    expect(stripText({ strip: 'passes' })).toBe(
      '✓ Every check passes. Press Enter to commit the Round.',
    )
  })

  it('names the Pick and the next Round’s stalks once resolved, with a tick', () => {
    expect(
      stripText({ strip: 'resolved', pick: 21, next: { stalks: 44 } }),
    ).toBe('✓ Pick 21. The next Round has 44 stalks.')
  })

  it('names the Pick and the Line Value after a Line’s third Round, with a tick', () => {
    expect(
      stripText({ strip: 'resolved', pick: 21, next: { lineValue: 9 } }),
    ).toBe('✓ Pick 21. The Line Value is 9.')
    expect(
      stripText({ strip: 'resolved', pick: 3, next: { lineValue: 6 } }),
    ).toBe('✓ Pick 3. The Line Value is 6.')
  })
})

describe('the MISSING STALKS gauge', () => {
  it('shows the count alone while conservation is not the first failure and not every check passes', () => {
    expect(missingStalksValue(48, 'plain')).toBe('48')
    expect(missingStalksValue(0, 'plain')).toBe('0')
  })

  it('marks the count with a cross when conservation fails first', () => {
    expect(missingStalksValue(4, 'failing')).toBe('4 ✗')
  })

  it('marks the count with a tick once every check passes', () => {
    expect(missingStalksValue(0, 'passing')).toBe('0 ✓')
  })
})
