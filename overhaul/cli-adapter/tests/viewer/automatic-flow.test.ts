import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { emptyCasting, nextRound } from '@hexagram/oracle/division'
import { describe, expect, it } from 'vitest'

import {
  confirmationFor,
  nextState,
  openingState,
  roundsOf,
  type AutomaticEvent,
  type AutomaticStage,
  type AutomaticState,
} from '#src/viewer/automatic-flow.js'

import { inkSectionsFixture, readoutCases } from '../support/readout-cases.js'

// `hexagram-random`'s Viewer as a pure state machine (ADR-0009; CLI manual,
// sections 6.1 and 6.3): the Query, the Casting played back Round by
// Round, the Readout built, the keep, and the confirmations before
// quitting, each transition tested by dispatch alone.

function castConsultation(name: string): CastConsultation {
  const found = readoutCases.find((each) => each.name === name)
  if (found?.consultation.origin !== 'cast')
    throw new Error(`${name} is no Cast Consultation`)
  return found.consultation
}

const consultation = castConsultation('cast-x-zhi-x')
const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')
const file = 'journal/2026-11-02--01M6E6AHA84T7V2M5N6P0R1S2K.md'

const at = (stage: AutomaticStage): AutomaticState => ({
  stage,
  confirming: 'none',
})

const querying = (draft: string, blankRefused = false): AutomaticState =>
  at({ stage: 'query', draft, blankRefused })
const playingBack = (roundsShown: number): AutomaticState =>
  at({ stage: 'playback', consultation, roundsShown })
const building = at({ stage: 'building', consultation })
const keeping = at({ stage: 'keeping', consultation, sections })
const kept = at({ stage: 'kept', sections, file })
const keepFailed = at({ stage: 'keep failed', consultation, sections })

/** Every stage, for the rows that hold in each. */
const everyState: readonly (readonly [string, AutomaticState])[] = [
  ['an empty Query box', querying('')],
  ['a typed Query', querying('Will the ford hold?')],
  ['the playback', playingBack(4)],
  ['the Readout being built', building],
  ['the keep running', keeping],
  ['kept', kept],
  ['a failed keep', keepFailed],
]

const dispatch = (
  state: AutomaticState,
  ...events: readonly AutomaticEvent[]
): AutomaticState => {
  let after = state
  for (const event of events) after = nextState(after, event)
  return after
}

describe('the Viewer as it opens', () => {
  it('opens on an empty Query box, asking nothing', () => {
    expect(openingState).toEqual({
      stage: { stage: 'query', draft: '', blankRefused: false },
      confirming: 'none',
    })
  })
})

describe('the Query box', () => {
  it('holds each draft typed', () => {
    expect(
      dispatch(
        openingState,
        { event: 'query typed', draft: 'W' },
        { event: 'query typed', draft: 'Wi' },
      ),
    ).toEqual(querying('Wi'))
  })

  it('refuses Enter on an empty Query and stays, naming the refusal', () => {
    expect(nextState(openingState, { event: 'query entered' })).toEqual(
      querying('', true),
    )
  })

  it('refuses Enter on a Query of spaces alone', () => {
    expect(nextState(querying('   '), { event: 'query entered' })).toEqual(
      querying('   ', true),
    )
  })

  it('shows the refusal only until the next key', () => {
    expect(
      nextState(querying('', true), { event: 'query typed', draft: 'W' }),
    ).toEqual(querying('W'))
  })

  it('plays the Casting back from its first Round once cast', () => {
    expect(
      nextState(querying('Will the ford hold?'), {
        event: 'cast',
        consultation,
      }),
    ).toEqual(playingBack(0))
  })

  it('keeps the input state as it was: the machine is pure', () => {
    const before = querying('Will')
    const copy = structuredClone(before)
    nextState(before, { event: 'query typed', draft: 'Will the' })
    nextState(before, { event: 'cast', consultation })
    expect(before).toEqual(copy)
  })
})

describe('the playback', () => {
  it('shows one Round more at each Round shown', () => {
    expect(nextState(playingBack(0), { event: 'round shown' })).toEqual(
      playingBack(1),
    )
    expect(nextState(playingBack(16), { event: 'round shown' })).toEqual(
      playingBack(17),
    )
  })

  it('builds the Readout once the eighteenth Round is shown', () => {
    expect(nextState(playingBack(17), { event: 'round shown' })).toEqual(
      building,
    )
  })

  it('takes eighteen Rounds shown from the first to the Readout being built', () => {
    const shown = Array.from(
      { length: 18 },
      (): AutomaticEvent => ({ event: 'round shown' }),
    )
    expect(dispatch(playingBack(0), ...shown)).toEqual(building)
  })

  it('shows the rest at once on Space, from any Round', () => {
    for (const roundsShown of [0, 1, 9, 17])
      expect(nextState(playingBack(roundsShown), { event: 'skipped' })).toEqual(
        building,
      )
  })

  it('carries the Consultation cast, never another, to the Readout', () => {
    const end = dispatch(
      querying('Will the ford hold?'),
      { event: 'cast', consultation },
      { event: 'round shown' },
      { event: 'skipped' },
    )
    expect(end.stage.stage === 'building' && end.stage.consultation).toBe(
      consultation,
    )
  })
})

describe('the Readout and the keep', () => {
  it('keeps the Consultation once the Readout is built', () => {
    expect(nextState(building, { event: 'readout built', sections })).toEqual(
      keeping,
    )
  })

  it('unlocks on the Readout once kept, naming the file', () => {
    expect(nextState(keeping, { event: 'kept', file })).toEqual(kept)
  })

  it('shows the Readout unkept when the keep fails', () => {
    expect(nextState(keeping, { event: 'keep failed' })).toEqual(keepFailed)
  })

  it('keeps again on r after a failed keep, exactly as built', () => {
    expect(nextState(keepFailed, { event: 'retried' })).toEqual(keeping)
  })

  it('a retry that keeps unlocks as a first keep does', () => {
    expect(
      dispatch(keepFailed, { event: 'retried' }, { event: 'kept', file }),
    ).toEqual(kept)
  })

  it('a retry that fails shows the Readout unkept again', () => {
    expect(
      dispatch(keepFailed, { event: 'retried' }, { event: 'keep failed' }),
    ).toEqual(keepFailed)
  })
})

describe('events that do not apply change nothing', () => {
  const misplaced: readonly (readonly [
    string,
    AutomaticState,
    AutomaticEvent,
  ])[] = [
    ['r with no failed keep', kept, { event: 'retried' }],
    ['r while the keep runs', keeping, { event: 'retried' }],
    ['a Round shown at the Query box', querying('W'), { event: 'round shown' }],
    ['Space at the Query box', querying('W'), { event: 'skipped' }],
    ['Space once kept', kept, { event: 'skipped' }],
    [
      'a second cast during playback',
      playingBack(3),
      { event: 'cast', consultation },
    ],
    [
      'a Query typed during playback',
      playingBack(3),
      { event: 'query typed', draft: 'x' },
    ],
    [
      'a Readout built during playback',
      playingBack(3),
      { event: 'readout built', sections },
    ],
    ['a keep at the Query box', querying('W'), { event: 'kept', file }],
    ['a failed keep while building', building, { event: 'keep failed' }],
    ['confirmed with nothing asked', playingBack(3), { event: 'confirmed' }],
    ['cancelled with nothing asked', keepFailed, { event: 'cancelled' }],
  ]

  it.each(misplaced)('%s', (_name, state, event) => {
    expect(nextState(state, event)).toEqual(state)
  })
})

describe('quitting (CLI manual, section 6.1)', () => {
  it('asks before leaving a typed Query', () => {
    expect(
      nextState(querying('Will the ford hold?'), { event: 'quit asked' }),
    ).toEqual({ ...querying('Will the ford hold?'), confirming: 'leave query' })
  })

  it('asks before abandoning the playback', () => {
    expect(nextState(playingBack(5), { event: 'quit asked' })).toEqual({
      ...playingBack(5),
      confirming: 'abandon casting',
    })
  })

  it('asks before discarding a Consultation whose keep failed', () => {
    expect(nextState(keepFailed, { event: 'quit asked' })).toEqual({
      ...keepFailed,
      confirming: 'discard consultation',
    })
  })

  it('asks nothing while the Readout is built or the keep runs', () => {
    expect(nextState(building, { event: 'quit asked' })).toEqual(building)
    expect(nextState(keeping, { event: 'quit asked' })).toEqual(keeping)
  })

  it('going on closes the confirmation and changes nothing else', () => {
    for (const [, state] of everyState) {
      const asked = nextState(state, { event: 'quit asked' })
      if (asked.confirming === 'none') continue
      expect(nextState(asked, { event: 'cancelled' })).toEqual(state)
    }
  })

  it('while a confirmation is open the playback waits', () => {
    const asked = nextState(playingBack(5), { event: 'quit asked' })
    expect(nextState(asked, { event: 'round shown' })).toEqual(asked)
    expect(nextState(asked, { event: 'skipped' })).toEqual(asked)
  })

  it('while a confirmation is open only confirmed and cancelled apply', () => {
    const askedAtQuery = nextState(querying('Will'), { event: 'quit asked' })
    expect(
      nextState(askedAtQuery, { event: 'query typed', draft: 'Will the' }),
    ).toEqual(askedAtQuery)
    expect(nextState(askedAtQuery, { event: 'query entered' })).toEqual(
      askedAtQuery,
    )
    expect(nextState(askedAtQuery, { event: 'quit asked' })).toEqual(
      askedAtQuery,
    )
    const askedAfterFailure = nextState(keepFailed, { event: 'quit asked' })
    expect(nextState(askedAfterFailure, { event: 'retried' })).toEqual(
      askedAfterFailure,
    )
  })

  it('a Query left and then gone back to is still the one typed', () => {
    expect(
      dispatch(
        querying('Will the ford hold?'),
        { event: 'quit asked' },
        { event: 'cancelled' },
        { event: 'query typed', draft: 'Will the ford hold? ' },
      ),
    ).toEqual(querying('Will the ford hold? '))
  })
})

describe('what quitting asks first', () => {
  it('asks nothing at an empty Query box', () => {
    expect(confirmationFor(querying('').stage)).toBe('nothing')
  })

  it('asks nothing at a Query box holding spaces alone', () => {
    expect(confirmationFor(querying('   ').stage)).toBe('nothing')
    expect(confirmationFor(querying(' \t ').stage)).toBe('nothing')
  })

  it('asks to leave a typed Query', () => {
    expect(confirmationFor(querying('W').stage)).toBe('leave query')
    expect(confirmationFor(querying('  Will  ').stage)).toBe('leave query')
  })

  it('asks nothing at a blank Query just refused', () => {
    expect(confirmationFor(querying('  ', true).stage)).toBe('nothing')
  })

  it('asks to abandon the Casting during playback, at every Round', () => {
    for (const roundsShown of [0, 1, 17])
      expect(confirmationFor(playingBack(roundsShown).stage)).toBe(
        'abandon casting',
      )
  })

  it('holds the key while the Readout is built or the keep runs', () => {
    expect(confirmationFor(building.stage)).toBe('held')
    expect(confirmationFor(keeping.stage)).toBe('held')
  })

  it('asks nothing once kept', () => {
    expect(confirmationFor(kept.stage)).toBe('nothing')
  })

  it('asks to discard a Consultation whose keep failed', () => {
    expect(confirmationFor(keepFailed.stage)).toBe('discard consultation')
  })
})

describe('the Rounds the playback shows', () => {
  const rounds = () => roundsOf(consultation)

  it('shows eighteen, Line 1’s first Round first, three to a Line', () => {
    expect(rounds()).toHaveLength(18)
    expect(rounds().map(({ line, round }) => `${line}.${round}`)).toEqual([
      '1.1',
      '1.2',
      '1.3',
      '2.1',
      '2.2',
      '2.3',
      '3.1',
      '3.2',
      '3.3',
      '4.1',
      '4.2',
      '4.3',
      '5.1',
      '5.2',
      '5.3',
      '6.1',
      '6.2',
      '6.3',
    ])
  })

  it('gives each Round its stalks and Pick as the Casting holds them', () => {
    const casting = consultation.casting.rounds.flat()
    expect(rounds().map(({ stalks, pick }) => ({ stalks, pick }))).toEqual(
      casting.map(({ stalks, pick }) => ({ stalks, pick })),
    )
  })

  it('reads Line 1 of X之X as its ledger does: 49, 44, 36 stalks; Picks 1, 3, 3', () => {
    expect(rounds().slice(0, 3)).toEqual([
      {
        line: 1,
        round: 1,
        stalks: 49,
        validPicks: { min: 1, max: 47 },
        pick: 1,
      },
      {
        line: 1,
        round: 2,
        stalks: 44,
        validPicks: { min: 1, max: 42 },
        pick: 3,
      },
      {
        line: 1,
        round: 3,
        stalks: 36,
        validPicks: { min: 1, max: 34 },
        pick: 3,
      },
    ])
  })

  it('gives the first Round the valid Picks the Oracle awaits', () => {
    const awaited = nextRound(emptyCasting)
    if (awaited.outcome !== 'next') throw new Error('refused')
    expect(rounds()[0]?.validPicks).toEqual(awaited.round.validPicks)
  })

  it('gives every Round the Picks from 1 to two short of its stalks', () => {
    for (const round of rounds())
      expect(round.validPicks).toEqual({ min: 1, max: round.stalks - 2 })
  })

  it('gives every Pick within its Round’s valid Picks', () => {
    for (const { pick, validPicks } of rounds()) {
      expect(pick).toBeGreaterThanOrEqual(validPicks.min)
      expect(pick).toBeLessThanOrEqual(validPicks.max)
    }
  })
})
