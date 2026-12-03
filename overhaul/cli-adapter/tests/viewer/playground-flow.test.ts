import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'
import { describe, expect, it } from 'vitest'

import type { ExploredSections } from '#src/readout/ink-sections.js'
import {
  nextPlaygroundState,
  openingPlayground,
  openingTransformation,
  readoutWanted,
  type PlaygroundEvent,
  type PlaygroundState,
} from '#src/viewer/playground-flow.js'

// `hexagram-playground`'s Lines as a pure state machine (CLI manual,
// section 6.6): it opens on six Young Yang 7s, Line 1 chosen; choosing the
// Line wraps from Line 6 to Line 1 and back; 6 to 9 set it; → steps it 7,
// 9, 8, 6 and ← back, both wrapping; each change asks for
// the Readout of the Transformation now set, and the Readout on screen
// stays until that one is built, one built for a Transformation no longer
// set being dropped. The sections are invented strings that name the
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

describe('the opening', () => {
  it('is six Young Yang 7s, X之X', () => {
    expect(openingTransformation).toEqual([7, 7, 7, 7, 7, 7])
  })

  it('opens on that Transformation, Line 1 chosen, showing the Readout it is given', () => {
    const sections = sectionsOf(openingTransformation)
    expect(openingPlayground(sections)).toEqual({
      transformation: [7, 7, 7, 7, 7, 7],
      line: 1,
      shown: { transformation: [7, 7, 7, 7, 7, 7], sections },
    })
  })

  it('wants no Readout as it opens', () => {
    expect(readoutWanted(opened())).toBeUndefined()
  })
})

describe('choosing the Line', () => {
  it('Shift+↑ moves up a Line, Shift+↓ down', () => {
    expect(after(opened(), chooseUp).line).toBe(2)
    expect(after(opened(), chooseUp, chooseUp, chooseUp).line).toBe(4)
    expect(after(opened(), chooseUp, chooseUp, chooseDown).line).toBe(2)
  })

  it('choosing up from Line 6 wraps to Line 1', () => {
    const atSix = after(opened(), ...Array.from({ length: 5 }, () => chooseUp))
    expect(atSix.line).toBe(6)
    expect(after(atSix, chooseUp).line).toBe(1)
  })

  it('choosing down from Line 1 wraps to Line 6', () => {
    expect(after(opened(), chooseDown).line).toBe(6)
  })

  it('changes no Line Value and wants no Readout', () => {
    const moved = after(opened(), chooseUp, chooseUp)
    expect(moved.transformation).toEqual([7, 7, 7, 7, 7, 7])
    expect(moved.shown).toEqual(opened().shown)
    expect(readoutWanted(moved)).toBeUndefined()
  })
})

describe('setting a Line', () => {
  it.each([6, 7, 8, 9] as const)('%s sets the chosen Line to it', (value) => {
    expect(after(opened(), set(value)).transformation).toEqual([
      value,
      7,
      7,
      7,
      7,
      7,
    ])
    expect(
      after(opened(), chooseUp, chooseUp, set(value)).transformation,
    ).toEqual([7, 7, value, 7, 7, 7])
  })

  it('sets Line 6 once chosen, Line Position 1 first in the Transformation', () => {
    const atSix = after(opened(), ...Array.from({ length: 5 }, () => chooseUp))
    expect(after(atSix, set(9)).transformation).toEqual([7, 7, 7, 7, 7, 9])
  })

  it('setting a Line to the value it holds changes nothing', () => {
    expect(after(opened(), set(7))).toEqual(opened())
    expect(readoutWanted(after(opened(), set(7)))).toBeUndefined()
  })

  it('does not move on to another Line', () => {
    expect(after(opened(), set(9)).line).toBe(1)
  })
})

describe('stepping a Line', () => {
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

  it('steps the chosen Line only', () => {
    expect(after(opened(), chooseUp, stepRight).transformation).toEqual([
      7, 9, 7, 7, 7, 7,
    ])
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
    const second = after(first, chooseUp, set(6))
    expect(readoutWanted(second)).toEqual([9, 6, 7, 7, 7, 7])
    expect(second.shown).toEqual(opened().shown)
  })

  it('a Readout built for a Transformation no longer set is dropped', () => {
    const first = after(opened(), set(9))
    const stale = built(first)
    const second = after(first, chooseUp, set(6))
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
    const second = after(first, chooseUp, set(6))
    const shown = after(second, built(second))
    expect(after(shown, stale)).toEqual(shown)
  })

  it('setting the Lines back to the Transformation shown wants nothing, and drops the Readout built meanwhile', () => {
    const changed = after(opened(), set(9))
    const stale = built(changed)
    const back = after(changed, set(7))
    expect(back.transformation).toEqual([7, 7, 7, 7, 7, 7])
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
    '$shown, set Line by Line from Line 1: the last Readout wanted is that Transformation’s',
    ({ values }) => {
      let state = opened()
      for (const [index, value] of values.entries()) {
        if (index > 0) state = after(state, chooseUp)
        state = after(state, set(value))
      }
      expect(state.transformation).toEqual(values)
      expect(readoutWanted(state)).toEqual(values)
    },
  )
})
