import { describe, expect, it } from 'vitest'

import { textWidth } from '#src/readout/text-width.js'
import {
  abandonCasting,
  collapsedTabCount,
  discardConsultation,
  horizontalStatus,
  keepFailedLine,
  keepingLine,
  keyHints,
  leaveQuery,
  numberedTabLabel,
  tabLabels,
  verticalStatus,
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
