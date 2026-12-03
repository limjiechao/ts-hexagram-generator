import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'
import { describe, expect, it } from 'vitest'

import type { ExploredSections } from '#src/readout/ink-sections.js'
import {
  nextPlaygroundState,
  openingPlayground,
  openingTransformation,
  readoutWanted,
  typingRunOpen,
  type PlaygroundEvent,
  type PlaygroundState,
} from '#src/viewer/playground-flow.js'

// `hexagram-playground`'s Lines as a pure state machine (CLI manual,
// section 6.6): two panes, one active, the Lines pane at the start; it
// opens on six Young Yang 7s, Line 1 chosen; choosing the Line wraps from
// Line 6 to Line 1 and back; → steps it 7, 9, 8, 6 and ← back, both
// wrapping; Space flips its Polarity; 6 to 9 set it and choose the Line
// above, opening a typing run that Backspace takes back a digit at a time
// and Escape reverts, and that any other Line key, or the Readout pane,
// closes; r sets six 7s and chooses Line 1. Each change asks for the
// Readout of the Transformation now set, and the Readout on screen stays
// until that one is built, one built for a Transformation no longer set
// being dropped. The sections are invented strings that name the
// Transformation they stand for.

/** Invented sections standing for the Readout of `transformation`. */
function sectionsOf(transformation: Transformation): ExploredSections {
  const named = transformation.join('')
  return {
    transformation: `TRANSFORMATION ${named}`,
    standing: `STANDING ${named}`,
    emerging: `EMERGING ${named}`,
  }
}

/** The state as the screen opens, the run having built its Readout. */
const opened = (): PlaygroundState =>
  openingPlayground(sectionsOf([7, 7, 7, 7, 7, 7]))

const chooseUp: PlaygroundEvent = { event: 'line chosen', by: 1 }
const chooseDown: PlaygroundEvent = { event: 'line chosen', by: -1 }
const stepRight: PlaygroundEvent = { event: 'value stepped', by: 1 }
const stepLeft: PlaygroundEvent = { event: 'value stepped', by: -1 }
const flip: PlaygroundEvent = { event: 'value flipped' }
const takeBack: PlaygroundEvent = { event: 'digit taken back' }
const revert: PlaygroundEvent = { event: 'typing reverted' }
const reset: PlaygroundEvent = { event: 'reset' }
const toReadout: PlaygroundEvent = { event: 'pane chosen', pane: 'readout' }
const toLines: PlaygroundEvent = { event: 'pane chosen', pane: 'lines' }
const set = (value: LineValue): PlaygroundEvent => ({
  event: 'value set',
  value,
})

/** The state after each event in turn. */
function after(
  state: PlaygroundState,
  ...events: readonly PlaygroundEvent[]
): PlaygroundState {
  let next = state
  for (const event of events) next = nextPlaygroundState(next, event)
  return next
}

/** The Readout `readoutWanted` asks for, built, as the screen reports it. */
function built(state: PlaygroundState): PlaygroundEvent {
  const wanted = readoutWanted(state)
  if (wanted === undefined) throw new Error('no Readout was wanted')
  return {
    event: 'readout built',
    transformation: wanted,
    sections: sectionsOf(wanted),
  }
}

/** Line 6 chosen, from the opening. */
const atSix = (): PlaygroundState => after(opened(), chooseDown)

describe('the opening', () => {
  it('is six Young Yang 7s, X之X', () => {
    expect(openingTransformation).toEqual([7, 7, 7, 7, 7, 7])
  })

  it('opens on that Transformation, Line 1 chosen, the Lines pane active, showing the Readout it is given', () => {
    const sections = sectionsOf(openingTransformation)
    expect(openingPlayground(sections)).toMatchObject({
      transformation: [7, 7, 7, 7, 7, 7],
      line: 1,
      pane: 'lines',
      shown: { transformation: [7, 7, 7, 7, 7, 7], sections },
    })
  })

  it('opens with no typing run', () => {
    expect(typingRunOpen(opened())).toBe(false)
  })

  it('wants no Readout as it opens', () => {
    expect(readoutWanted(opened())).toBeUndefined()
  })
})

describe('the active pane', () => {
  it('V makes the Readout pane active, E the Lines pane', () => {
    expect(after(opened(), toReadout).pane).toBe('readout')
    expect(after(opened(), toReadout, toLines).pane).toBe('lines')
  })

  it('choosing the pane already active, with no typing run, changes nothing', () => {
    expect(after(opened(), toLines)).toEqual(opened())
    const inReadout = after(opened(), toReadout)
    expect(after(inReadout, toReadout)).toEqual(inReadout)
  })

  it('switching keeps the Line Values, the chosen Line and the Readout shown', () => {
    const changed = after(opened(), stepRight, chooseUp, chooseUp)
    for (const switched of [
      after(changed, toReadout),
      after(changed, toReadout, toLines),
    ]) {
      expect(switched.transformation).toEqual(changed.transformation)
      expect(switched.line).toBe(3)
      expect(switched.shown).toEqual(changed.shown)
      expect(readoutWanted(switched)).toEqual(readoutWanted(changed))
    }
  })

  it('making the Readout pane active closes the typing run, keeping what it typed', () => {
    const switched = after(opened(), set(9), set(8), toReadout)
    expect(typingRunOpen(switched)).toBe(false)
    expect(switched.transformation).toEqual([9, 8, 7, 7, 7, 7])
    expect(switched.line).toBe(3)
  })
})

describe('choosing the Line', () => {
  it('↑ moves up a Line, ↓ down', () => {
    expect(after(opened(), chooseUp).line).toBe(2)
    expect(after(opened(), chooseUp, chooseUp, chooseUp).line).toBe(4)
    expect(after(opened(), chooseUp, chooseUp, chooseDown).line).toBe(2)
  })

  it('choosing up from Line 6 wraps to Line 1', () => {
    const six = after(opened(), ...Array.from({ length: 5 }, () => chooseUp))
    expect(six.line).toBe(6)
    expect(after(six, chooseUp).line).toBe(1)
  })

  it('choosing down from Line 1 wraps to Line 6', () => {
    expect(atSix().line).toBe(6)
  })

  it('changes no Line Value and wants no Readout', () => {
    const moved = after(opened(), chooseUp, chooseUp)
    expect(moved.transformation).toEqual([7, 7, 7, 7, 7, 7])
    expect(moved.shown).toEqual(opened().shown)
    expect(readoutWanted(moved)).toBeUndefined()
  })
})

describe('setting a Line by its digit', () => {
  it.each([6, 7, 8, 9] as const)(
    '%s sets the chosen Line to it and chooses the Line above',
    (value) => {
      const first = after(opened(), set(value))
      expect(first.transformation).toEqual([value, 7, 7, 7, 7, 7])
      expect(first.line).toBe(2)
      const third = after(opened(), chooseUp, chooseUp, set(value))
      expect(third.transformation).toEqual([7, 7, value, 7, 7, 7])
      expect(third.line).toBe(4)
    },
  )

  it('opens a typing run', () => {
    expect(typingRunOpen(after(opened(), set(9)))).toBe(true)
  })

  it('six digits from Line 1 set the six Lines in turn', () => {
    const typed = after(
      opened(),
      set(9),
      set(8),
      set(7),
      set(6),
      set(9),
      set(8),
    )
    expect(typed.transformation).toEqual([9, 8, 7, 6, 9, 8])
    expect(typed.line).toBe(6)
  })

  it('at Line 6 a digit sets it and the choice stays', () => {
    const typed = after(atSix(), set(9))
    expect(typed.transformation).toEqual([7, 7, 7, 7, 7, 9])
    expect(typed.line).toBe(6)
  })

  it('once the run has set Line 6, its later digits are ignored', () => {
    const atSixTyped = after(atSix(), set(9))
    expect(after(atSixTyped, set(8))).toEqual(atSixTyped)
    expect(after(atSixTyped, set(8), set(6))).toEqual(atSixTyped)
    const fromFive = after(atSix(), chooseDown, set(9), set(8))
    expect(fromFive.transformation).toEqual([7, 7, 7, 7, 9, 8])
    expect(after(fromFive, set(6))).toEqual(fromFive)
  })

  it('a digit the chosen Line holds already changes no Line Value and wants no Readout, but chooses the Line above', () => {
    const typed = after(opened(), set(7))
    expect(typed.transformation).toEqual([7, 7, 7, 7, 7, 7])
    expect(typed.line).toBe(2)
    expect(readoutWanted(typed)).toBeUndefined()
  })

  it('a Readout built while a run is open leaves it open', () => {
    const typed = after(opened(), set(9))
    expect(typingRunOpen(after(typed, built(typed)))).toBe(true)
  })
})

describe('stepping and flipping a Line', () => {
  it('→ steps 7 to 9, 8, 6 and round to 7', () => {
    expect(after(opened(), stepRight).transformation[0]).toBe(9)
    expect(after(opened(), stepRight, stepRight).transformation[0]).toBe(8)
    expect(
      after(opened(), stepRight, stepRight, stepRight).transformation[0],
    ).toBe(6)
    expect(
      after(opened(), stepRight, stepRight, stepRight, stepRight)
        .transformation[0],
    ).toBe(7)
  })

  it('← steps 7 to 6, 8, 9 and round to 7', () => {
    expect(after(opened(), stepLeft).transformation[0]).toBe(6)
    expect(after(opened(), stepLeft, stepLeft).transformation[0]).toBe(8)
    expect(
      after(opened(), stepLeft, stepLeft, stepLeft).transformation[0],
    ).toBe(9)
    expect(
      after(opened(), stepLeft, stepLeft, stepLeft, stepLeft).transformation[0],
    ).toBe(7)
  })

  it('steps the chosen Line only, and stays on it', () => {
    const stepped = after(opened(), chooseUp, stepRight)
    expect(stepped.transformation).toEqual([7, 9, 7, 7, 7, 7])
    expect(stepped.line).toBe(2)
  })

  it('Space flips 7 to 8 and back', () => {
    expect(after(opened(), flip).transformation[0]).toBe(8)
    expect(after(opened(), flip, flip).transformation[0]).toBe(7)
  })

  it('Space flips 9 to 6 and back', () => {
    expect(after(opened(), stepRight, flip).transformation[0]).toBe(6)
    expect(after(opened(), stepRight, flip, flip).transformation[0]).toBe(9)
  })

  it('Space flips the chosen Line only, stays on it, and wants that Readout', () => {
    const flipped = after(opened(), chooseUp, chooseUp, flip)
    expect(flipped.transformation).toEqual([7, 7, 8, 7, 7, 7])
    expect(flipped.line).toBe(3)
    expect(readoutWanted(flipped)).toEqual([7, 7, 8, 7, 7, 7])
  })
})

describe('the typing run: taking back, reverting, closing', () => {
  it('Backspace takes back the run’s last digit and chooses its Line again', () => {
    const takenBack = after(opened(), set(9), set(8), takeBack)
    expect(takenBack.transformation).toEqual([9, 7, 7, 7, 7, 7])
    expect(takenBack.line).toBe(2)
    expect(typingRunOpen(takenBack)).toBe(true)
  })

  it('takes back to the Line Value the Line held before the run, not to 7', () => {
    const takenBack = after(opened(), stepRight, set(8), takeBack)
    expect(takenBack.transformation).toEqual([9, 7, 7, 7, 7, 7])
    expect(takenBack.line).toBe(1)
  })

  it('taking back each digit in turn returns to where the run began, and closes it', () => {
    const takenBack = after(
      opened(),
      chooseUp,
      set(9),
      set(8),
      set(6),
      takeBack,
      takeBack,
      takeBack,
    )
    expect(takenBack.transformation).toEqual([7, 7, 7, 7, 7, 7])
    expect(takenBack.line).toBe(2)
    expect(typingRunOpen(takenBack)).toBe(false)
  })

  it('at Line 6, takes back the last digit that counted, not one ignored', () => {
    const takenBack = after(
      atSix(),
      chooseDown,
      set(9),
      set(8),
      set(6),
      takeBack,
    )
    expect(takenBack.transformation).toEqual([7, 7, 7, 7, 9, 7])
    expect(takenBack.line).toBe(6)
  })

  it('Backspace with no run open changes nothing', () => {
    expect(after(opened(), set(9), chooseUp, takeBack)).toEqual(
      after(opened(), set(9), chooseUp),
    )
    expect(after(opened(), stepRight, takeBack)).toEqual(
      after(opened(), stepRight),
    )
  })

  it('Escape reverts the whole run: its Lines as they were, the Line it began on chosen, the run closed', () => {
    const reverted = after(opened(), chooseUp, set(9), set(8), set(6), revert)
    expect(reverted.transformation).toEqual([7, 7, 7, 7, 7, 7])
    expect(reverted.line).toBe(2)
    expect(typingRunOpen(reverted)).toBe(false)
    expect(readoutWanted(reverted)).toBeUndefined()
  })

  it('reverts only the run, not a change made before it', () => {
    const reverted = after(
      opened(),
      stepRight,
      chooseUp,
      set(8),
      set(6),
      revert,
    )
    expect(reverted.transformation).toEqual([9, 7, 7, 7, 7, 7])
    expect(reverted.line).toBe(2)
  })

  it('E in the Lines pane keeps the run open, the Line Values and the chosen Line as they were', () => {
    const typed = after(opened(), set(9))
    const kept = after(typed, toLines)
    expect(typingRunOpen(kept)).toBe(true)
    expect(kept.transformation).toEqual(typed.transformation)
    expect(kept.line).toBe(typed.line)
  })

  it('r closes the run', () => {
    expect(typingRunOpen(after(opened(), set(9), reset))).toBe(false)
  })

  it.each([
    { key: '↑', event: chooseUp },
    { key: '↓', event: chooseDown },
    { key: '→', event: stepRight },
    { key: '←', event: stepLeft },
    { key: 'Space', event: flip },
  ])('$key closes the run', ({ event }) => {
    expect(typingRunOpen(after(opened(), set(9), event))).toBe(false)
  })

  it('a digit after a run is closed opens a new run, and Escape reverts only that', () => {
    const typed = after(opened(), set(9), chooseUp, set(8))
    expect(typed.transformation).toEqual([9, 7, 8, 7, 7, 7])
    expect(typingRunOpen(typed)).toBe(true)
    const reverted = after(typed, revert)
    expect(reverted.transformation).toEqual([9, 7, 7, 7, 7, 7])
    expect(reverted.line).toBe(3)
  })
})

describe('resetting', () => {
  it('r sets all six Lines to 7 and chooses Line 1', () => {
    const changed = after(opened(), stepRight, chooseUp, flip, chooseUp)
    const resetLines = after(changed, reset)
    expect(resetLines.transformation).toEqual([7, 7, 7, 7, 7, 7])
    expect(resetLines.line).toBe(1)
  })

  it('r back to the Transformation shown wants no Readout', () => {
    const changed = after(opened(), stepRight)
    expect(readoutWanted(after(changed, reset))).toBeUndefined()
  })
})

describe('the Readout each change asks for', () => {
  it('a change wants the Readout of the Transformation now set, keeping the one shown', () => {
    const changed = after(opened(), set(9))
    expect(readoutWanted(changed)).toEqual([9, 7, 7, 7, 7, 7])
    expect(changed.shown).toEqual(opened().shown)
  })

  it('once built, it is shown and nothing more is wanted', () => {
    const changed = after(opened(), set(9))
    const shown = after(changed, built(changed))
    expect(shown.shown).toEqual({
      transformation: [9, 7, 7, 7, 7, 7],
      sections: sectionsOf([9, 7, 7, 7, 7, 7]),
    })
    expect(shown.transformation).toEqual([9, 7, 7, 7, 7, 7])
    expect(readoutWanted(shown)).toBeUndefined()
  })

  it('a later change wants the newer Transformation, the Readout shown still the first', () => {
    const first = after(opened(), set(9))
    const second = after(first, set(6))
    expect(readoutWanted(second)).toEqual([9, 6, 7, 7, 7, 7])
    expect(second.shown).toEqual(opened().shown)
  })

  it('a Readout built for a Transformation no longer set is dropped', () => {
    const first = after(opened(), set(9))
    const stale = built(first)
    const second = after(first, set(6))
    const dropped = after(second, stale)
    expect(dropped).toEqual(second)
    expect(readoutWanted(dropped)).toEqual([9, 6, 7, 7, 7, 7])
    const shown = after(dropped, built(dropped))
    expect(shown.shown).toEqual({
      transformation: [9, 6, 7, 7, 7, 7],
      sections: sectionsOf([9, 6, 7, 7, 7, 7]),
    })
  })

  it('a stale Readout arriving after the newer one is shown changes nothing', () => {
    const first = after(opened(), set(9))
    const stale = built(first)
    const second = after(first, set(6))
    const shown = after(second, built(second))
    expect(after(shown, stale)).toEqual(shown)
  })

  it('setting the Lines back to the Transformation shown wants nothing, and drops the Readout built meanwhile', () => {
    const changed = after(opened(), set(9))
    const stale = built(changed)
    const back = after(changed, chooseDown, set(7))
    expect(back.transformation).toEqual([7, 7, 7, 7, 7, 7])
    expect(readoutWanted(back)).toBeUndefined()
    expect(after(back, stale)).toEqual(back)
  })

  it('reverting a run back to the Transformation shown wants nothing, and drops the Readout built meanwhile', () => {
    const changed = after(opened(), set(9), set(8))
    const stale = built(changed)
    const back = after(changed, revert)
    expect(readoutWanted(back)).toBeUndefined()
    expect(after(back, stale)).toEqual(back)
  })

  it.each([
    {
      shown: 'one Moving Line',
      values: [6, 7, 7, 7, 7, 7] as const,
    },
    {
      shown: 'several Moving Lines',
      values: [6, 9, 7, 8, 7, 8] as const,
    },
    {
      shown: 'all six Lines moving',
      values: [9, 9, 9, 9, 9, 9] as const,
    },
  ])(
    '$shown, typed from Line 1: the last Readout wanted is that Transformation’s',
    ({ values }) => {
      const state = after(opened(), ...values.map((value) => set(value)))
      expect(state.transformation).toEqual(values)
      expect(readoutWanted(state)).toEqual(values)
    },
  )
})
