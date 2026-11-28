import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { describe, expect, it } from 'vitest'

import {
  castingShown,
  nextVirtualState,
  openingVirtualState,
  picksTaken,
  roundAwaitedOf,
  virtualConfirmationFor,
  type VirtualEvent,
  type VirtualStage,
  type VirtualState,
} from '#src/viewer/virtual-flow.js'

import { inkSectionsFixture } from '../support/readout-cases.js'
import {
  virtualConsultation,
  xZhiXAfter,
  xZhiXPicks,
  type Awaiting,
} from '../support/virtual-casting.js'

// `hexagram-interactive`'s Viewer as a pure state machine (ADR-0009; CLI
// manual, sections 6.1 and 6.4): the Query, the eighteen Divisions the
// user makes, each Pick shown with the slider or the next Round asked at
// once with typed input, the Readout built, the keep, and the
// confirmations before quitting, each transition tested by dispatch alone.

const asQuery = (text: string): Query => {
  if (!isQuery(text)) throw new Error('a blank Query')
  return text
}

const query = asQuery('Will the ford hold?')
const consultation = virtualConsultation(query)
const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')
const file = 'journal/2026-11-02--01M6E6AHA84T7V2M5N6P0R1S2K.md'

const at = (stage: VirtualStage): VirtualState => ({
  stage,
  confirming: 'none',
})

const querying = (draft: string, blankRefused = false): VirtualState =>
  at({ stage: 'query', draft, blankRefused })

const dividing = (taken: number, typed = '', refused = false): VirtualState => {
  const { casting, round } = xZhiXAfter(taken)
  return at({ stage: 'dividing', query, casting, round, typed, refused })
}

/** The `then` of the Pick that makes `taken` Picks: a Round, or the Readout. */
const thenAfter = (
  taken: number,
):
  | ({ readonly next: 'round' } & Awaiting)
  | {
      readonly next: 'readout'
      readonly consultation: typeof consultation
    } =>
  taken === 18
    ? { next: 'readout', consultation }
    : { next: 'round', ...xZhiXAfter(taken) }

const linePositions = [1, 2, 3, 4, 5, 6] as const
const roundNumbers = [1, 2, 3] as const

/** The Pick that makes `taken` Picks, shown with the slider. */
const pickShown = (taken: number): VirtualState => {
  const { round } = xZhiXAfter(taken - 1)
  return at({
    stage: 'pick shown',
    query,
    shown: {
      line: linePositions[Math.floor((taken - 1) / 3)] ?? 6,
      round: roundNumbers[(taken - 1) % 3] ?? 3,
      stalks: round.stalks,
      validPicks: round.validPicks,
      pick: xZhiXPicks[taken - 1] ?? 0,
    },
    // oxlint-disable-next-line unicorn/no-thenable -- the drafted stage names its field `then`
    then: thenAfter(taken),
  })
}

/** The event of the Pick that makes `taken` Picks. */
const divided = (taken: number, showPick: boolean): VirtualEvent => ({
  event: 'divided',
  pick: xZhiXPicks[taken - 1] ?? 0,
  // oxlint-disable-next-line unicorn/no-thenable -- the drafted event names its field `then`
  then: thenAfter(taken),
  showPick,
})

const building = at({ stage: 'building', consultation })
const keeping = at({ stage: 'keeping', consultation, sections })
const kept = at({ stage: 'kept', sections, file })
const keepFailed = at({ stage: 'keep failed', consultation, sections })

/** Every stage, for the rows that hold in each. */
const everyState: readonly (readonly [string, VirtualState])[] = [
  ['an empty Query box', querying('')],
  ['a typed Query', querying('Will the ford hold?')],
  ['the first Round awaited', dividing(0)],
  ['a later Round awaited, a Pick typed', dividing(7, '2')],
  ['a Pick shown', pickShown(5)],
  ['the eighteenth Pick shown', pickShown(18)],
  ['the Readout being built', building],
  ['the keep running', keeping],
  ['kept', kept],
  ['a failed keep', keepFailed],
]

const dispatch = (
  state: VirtualState,
  ...events: readonly VirtualEvent[]
): VirtualState => {
  let after = state
  for (const event of events) after = nextVirtualState(after, event)
  return after
}

describe('the Viewer as it opens', () => {
  it('opens on an empty Query box, asking nothing, as hexagram-random’s', () => {
    expect(openingVirtualState).toEqual({
      stage: { stage: 'query', draft: '', blankRefused: false },
      confirming: 'none',
    })
  })
})

describe('the Query box', () => {
  it('holds each draft typed', () => {
    expect(
      dispatch(
        openingVirtualState,
        { event: 'query typed', draft: 'W' },
        { event: 'query typed', draft: 'Wi' },
      ),
    ).toEqual(querying('Wi'))
  })

  it('refuses a blank Query on Enter, until the next key', () => {
    const refused = dispatch(querying('  '), { event: 'query entered' })
    expect(refused).toEqual(querying('  ', true))
    expect(dispatch(refused, { event: 'query typed', draft: '  W' })).toEqual(
      querying('  W'),
    )
  })

  it('begins the Casting on the Empty Casting, the first Round awaited, nothing typed', () => {
    const { casting, round } = xZhiXAfter(0)
    expect(
      dispatch(querying('Will the ford hold?'), {
        event: 'begun',
        casting,
        round,
      }),
    ).toEqual(dividing(0))
  })
})

describe('typing a Pick', () => {
  it('holds the Pick typed so far', () => {
    expect(
      dispatch(
        dividing(0),
        { event: 'pick typed', typed: '1' },
        { event: 'pick typed', typed: '12' },
      ),
    ).toEqual(dividing(0, '12'))
  })

  it('refuses a Pick that is none of the valid Picks, keeping what was typed', () => {
    expect(dispatch(dividing(0, '48'), { event: 'pick refused' })).toEqual(
      dividing(0, '48', true),
    )
  })

  it('shows the refusal only until the next key', () => {
    expect(
      dispatch(dividing(0, '48', true), { event: 'pick typed', typed: '4' }),
    ).toEqual(dividing(0, '4'))
  })
})

describe('a Pick taken with the slider', () => {
  it('is shown, the Round just taken already in the Casting', () => {
    const shown = dispatch(dividing(0), divided(1, true))
    expect(shown).toEqual(pickShown(1))
    expect(picksTaken(shown.stage)).toBe(1)
  })

  it('names the Round taken and its Pick while it is shown', () => {
    const { stage } = dispatch(dividing(4), divided(5, true))
    if (stage.stage !== 'pick shown') throw new Error(stage.stage)
    expect(stage.shown).toEqual({
      line: 2,
      round: 2,
      stalks: xZhiXAfter(4).round.stalks,
      validPicks: xZhiXAfter(4).round.validPicks,
      pick: xZhiXPicks[4],
    })
  })

  it('asks for the next Round once it has been shown, nothing typed', () => {
    expect(dispatch(pickShown(1), { event: 'pick shown' })).toEqual(dividing(1))
  })

  it('builds the Readout once the eighteenth Pick has been shown', () => {
    expect(dispatch(dividing(17), divided(18, true))).toEqual(pickShown(18))
    expect(dispatch(pickShown(18), { event: 'pick shown' })).toEqual(building)
  })

  it('takes no second Pick while one is shown', () => {
    expect(dispatch(pickShown(1), divided(2, true))).toEqual(pickShown(1))
  })
})

describe('a Pick taken with typed input', () => {
  it('asks for the next Round at once, nothing typed', () => {
    expect(dispatch(dividing(0, '1'), divided(1, false))).toEqual(dividing(1))
  })

  it('builds the Readout at once after the eighteenth Pick', () => {
    expect(dispatch(dividing(17, '9'), divided(18, false))).toEqual(building)
  })

  it('makes all eighteen Divisions in turn', () => {
    let state = dispatch(querying('Will the ford hold?'), {
      event: 'begun',
      ...xZhiXAfter(0),
    })
    for (let taken = 1; taken <= 18; taken += 1) {
      expect(picksTaken(state.stage)).toBe(taken - 1)
      state = dispatch(state, divided(taken, false))
    }
    expect(state).toEqual(building)
  })
})

describe('after the Divisions, as hexagram-random’s', () => {
  it('keeps the Readout built, then shows it kept, naming the file', () => {
    expect(
      dispatch(
        building,
        { event: 'readout built', sections },
        { event: 'kept', file },
      ),
    ).toEqual(kept)
  })

  it('shows a failed keep, and r retries it', () => {
    expect(dispatch(keeping, { event: 'keep failed' })).toEqual(keepFailed)
    expect(dispatch(keepFailed, { event: 'retried' })).toEqual(keeping)
  })
})

describe('events that do not apply', () => {
  it.each(
    everyState.filter(([, state]) => state.stage.stage !== 'keep failed'),
  )('a retry changes nothing but a failed keep: %s', (_name, state) => {
    expect(dispatch(state, { event: 'retried' })).toEqual(state)
  })

  it('a Pick typed changes nothing outside the Round awaited', () => {
    for (const [, state] of everyState)
      if (state.stage.stage !== 'dividing')
        expect(dispatch(state, { event: 'pick typed', typed: '3' })).toEqual(
          state,
        )
  })

  it('a Pick shown changes nothing when no Pick is shown', () => {
    for (const [, state] of everyState)
      if (state.stage.stage !== 'pick shown')
        expect(dispatch(state, { event: 'pick shown' })).toEqual(state)
  })
})

describe('what quitting asks first (CLI manual, section 6.1)', () => {
  const asked: readonly (readonly [
    string,
    ReturnType<typeof virtualConfirmationFor>,
    VirtualState,
  ])[] = [
    ['an empty Query box', 'nothing', querying('')],
    ['a blank Query', 'nothing', querying('   ')],
    ['a typed Query', 'leave query', querying('Will the ford hold?')],
    ['the first Round awaited', 'abandon casting', dividing(0)],
    [
      'a later Round awaited, a Pick typed',
      'abandon casting',
      dividing(7, '2'),
    ],
    ['a Pick refused', 'abandon casting', dividing(7, '99', true)],
    ['a Pick shown', 'abandon casting', pickShown(5)],
    ['the eighteenth Pick shown', 'abandon casting', pickShown(18)],
    ['the Readout being built', 'held', building],
    ['the keep running', 'held', keeping],
    ['kept', 'nothing', kept],
    ['a failed keep', 'discard consultation', keepFailed],
  ]

  it.each(asked)('%s: %s', (_name, confirmation, state) => {
    expect(virtualConfirmationFor(state.stage)).toBe(confirmation)
  })

  it.each(asked)(
    'quit asked at %s opens %s, if anything',
    (_name, confirmation, state) => {
      const after = dispatch(state, { event: 'quit asked' })
      if (confirmation === 'nothing' || confirmation === 'held')
        expect(after).toEqual(state)
      else expect(after).toEqual({ ...state, confirming: confirmation })
    },
  )
})

describe('while a confirmation is open', () => {
  const asking = (state: VirtualState): VirtualState =>
    dispatch(state, { event: 'quit asked' })

  it('leaves a Pick shown waiting, its Pick still taken', () => {
    const open = asking(pickShown(3))
    expect(dispatch(open, { event: 'pick shown' })).toEqual(open)
    expect(picksTaken(open.stage)).toBe(3)
  })

  it('takes no Pick, typed or by the slider', () => {
    const open = asking(dividing(2, '1'))
    expect(dispatch(open, divided(3, true))).toEqual(open)
    expect(dispatch(open, divided(3, false))).toEqual(open)
    expect(dispatch(open, { event: 'pick typed', typed: '14' })).toEqual(open)
    expect(dispatch(open, { event: 'pick refused' })).toEqual(open)
  })

  it('goes back to the same stage when cancelled', () => {
    expect(dispatch(asking(pickShown(3)), { event: 'cancelled' })).toEqual(
      pickShown(3),
    )
    expect(dispatch(asking(dividing(2, '1')), { event: 'cancelled' })).toEqual(
      dividing(2, '1'),
    )
  })
})

describe('roundAwaitedOf', () => {
  it('names the Empty Casting’s Round Line 1’s first: 49 stalks, Picks 1 to 47', () => {
    const { casting, round } = xZhiXAfter(0)
    expect(roundAwaitedOf(casting, round)).toEqual({
      line: 1,
      round: 1,
      stalks: 49,
      validPicks: { min: 1, max: 47 },
    })
  })

  it.each([
    [1, 1, 2],
    [2, 1, 3],
    [3, 2, 1],
    [4, 2, 2],
    [8, 3, 3],
    [15, 6, 1],
    [17, 6, 3],
  ] as const)(
    'after %i Pick(s), names Line %i’s Round %i, with the stalks and valid Picks the Oracle gives',
    (taken, line, round) => {
      const awaiting = xZhiXAfter(taken)
      expect(roundAwaitedOf(awaiting.casting, awaiting.round)).toEqual({
        line,
        round,
        stalks: awaiting.round.stalks,
        validPicks: awaiting.round.validPicks,
      })
    },
  )
})

describe('picksTaken', () => {
  const counted: readonly (readonly [string, number, VirtualState])[] = [
    ['an empty Query box', 0, querying('')],
    ['a typed Query', 0, querying('Will the ford hold?')],
    ['the first Round awaited', 0, dividing(0)],
    ['seven Picks taken, an eighth typed', 7, dividing(7, '2')],
    ['the fifth Pick shown', 5, pickShown(5)],
    ['the eighteenth Pick shown', 18, pickShown(18)],
    ['the Readout being built', 18, building],
    ['the keep running', 18, keeping],
    ['kept', 18, kept],
    ['a failed keep', 18, keepFailed],
  ]

  it.each(counted)('%s: %i', (_name, count, state) => {
    expect(picksTaken(state.stage)).toBe(count)
  })
})

describe('castingShown', () => {
  it('shows no Casting at the Query box', () => {
    expect(castingShown(querying('').stage)).toBeUndefined()
    expect(castingShown(querying('Will the ford hold?').stage)).toBeUndefined()
  })

  it('shows the Casting so far while a Round is awaited', () => {
    expect(castingShown(dividing(7, '2').stage)).toEqual(xZhiXAfter(7).casting)
  })

  it('shows the Casting with the Pick just taken while it is shown', () => {
    expect(castingShown(pickShown(5).stage)).toEqual(xZhiXAfter(5).casting)
  })

  it('shows the complete Casting while the eighteenth Pick is shown', () => {
    expect(castingShown(pickShown(18).stage)).toEqual(consultation.casting)
  })

  it('shows the complete Casting while the Readout is built and kept', () => {
    expect(castingShown(building.stage)).toEqual(consultation.casting)
    expect(castingShown(keeping.stage)).toEqual(consultation.casting)
  })
})
