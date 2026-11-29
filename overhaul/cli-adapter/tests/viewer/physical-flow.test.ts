import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { describe, expect, it } from 'vitest'

import {
  castingShown,
  countOrder,
  nextPhysicalState,
  openingPhysicalState,
  physicalConfirmationFor,
  picksTaken,
  transcriptionOf,
  type AfterRound,
  type PhysicalEvent,
  type PhysicalStage,
  type PhysicalState,
  type TranscriptionDraft,
} from '#src/viewer/physical-flow.js'

import {
  physicalConsultation,
  xZhiXCounts,
  xZhiXRound,
  type TypedCounts,
} from '../support/physical-casting.js'
import { inkSectionsFixture } from '../support/readout-cases.js'
import { xZhiXAfter } from '../support/virtual-casting.js'

// `hexagram-manual`'s Viewer as a pure state machine (ADR-0009; CLI
// manual, sections 6.1 and 6.5): the Query, the eighteen Transcriptions
// the user makes, each Round committed then shown resolved, the Readout
// built, the keep, and the confirmations before quitting, each transition
// tested by dispatch alone. Line Retraction and the help overlay are
// another slice's.

const asQuery = (text: string): Query => {
  if (!isQuery(text)) throw new Error('a blank Query')
  return text
}

const query = asQuery('Will the ford hold?')
const consultation = physicalConsultation(query)
const sections = inkSectionsFixture('ink-cast-x-zhi-x.json')
const file = 'journal/2026-11-02--01M6E6AHA84T7V2M5N6P0R1S2K.md'

const at = (stage: PhysicalStage): PhysicalState => ({
  stage,
  confirming: 'none',
})

const querying = (draft: string, blankRefused = false): PhysicalState =>
  at({ stage: 'query', draft, blankRefused })

const noCounts: TypedCounts = {
  pilesLeft: '',
  remainderLeft: '',
  pilesRight: '',
  remainderRight: '',
}

const draftOf = (
  counts: Partial<TypedCounts> = {},
  focus: TranscriptionDraft['focus'] = 'pilesLeft',
): TranscriptionDraft => ({ counts: { ...noCounts, ...counts }, focus })

/** X之X's Round that makes `taken` Picks, its four counts typed. */
const typedFor = (taken: number): TranscriptionDraft =>
  draftOf(xZhiXCounts(taken), 'remainderRight')

/**
 * The Round awaited after `taken` Picks. A Line's third Round committed
 * leaves the Line just completed until the next Line's first Pick.
 */
const transcribing = (
  taken: number,
  draft: TranscriptionDraft = draftOf(),
  lineJustCompleted = taken > 0 && taken % 3 === 0,
  helpOpen = false,
): PhysicalState => {
  const { casting, round } = xZhiXAfter(taken)
  return at({
    stage: 'transcribing',
    query,
    casting,
    round,
    draft,
    lineJustCompleted,
    helpOpen,
  })
}

/** What comes after the Round that makes `taken` Picks. */
const afterRound = (taken: number): AfterRound =>
  taken === 18
    ? { next: 'readout', consultation }
    : { next: 'round', ...xZhiXAfter(taken) }

const linePositions = [1, 2, 3, 4, 5, 6] as const
const roundNumbers = [1, 2, 3] as const

/** The Round that makes `taken` Picks, shown resolved. */
const resolved = (taken: number): PhysicalState =>
  at({
    stage: 'round resolved',
    query,
    resolved: {
      line: linePositions[Math.floor((taken - 1) / 3)] ?? 6,
      round: roundNumbers[(taken - 1) % 3] ?? 3,
      stalks: xZhiXAfter(taken - 1).round.stalks,
      taken: xZhiXRound(taken),
      draft: typedFor(taken),
    },
    after: afterRound(taken),
  })

/** Enter on the Round that makes `taken` Picks, every check passing. */
const transcribed = (taken: number): PhysicalEvent => ({
  event: 'transcribed',
  taken: xZhiXRound(taken),
  after: afterRound(taken),
})

const building = at({ stage: 'building', consultation })
const keeping = at({ stage: 'keeping', consultation, sections })
const kept = at({ stage: 'kept', sections, file })
const keepFailed = at({ stage: 'keep failed', consultation, sections })

/** Every stage, for the rows that hold in each. */
const everyState: readonly (readonly [string, PhysicalState])[] = [
  ['an empty Query box', querying('')],
  ['a typed Query', querying('Will the ford hold?')],
  ['the first Round awaited', transcribing(0)],
  [
    'a later Round awaited, counts typed',
    transcribing(7, draftOf({ pilesLeft: '5' })),
  ],
  ['a Round shown resolved', resolved(5)],
  ['the eighteenth Round shown resolved', resolved(18)],
  ['the Readout being built', building],
  ['the keep running', keeping],
  ['kept', kept],
  ['a failed keep', keepFailed],
]

const dispatch = (
  state: PhysicalState,
  ...events: readonly PhysicalEvent[]
): PhysicalState => {
  let after = state
  for (const event of events) after = nextPhysicalState(after, event)
  return after
}

describe('the Viewer as it opens', () => {
  it('opens on an empty Query box, asking nothing, as hexagram-random’s', () => {
    expect(openingPhysicalState).toEqual({
      stage: { stage: 'query', draft: '', blankRefused: false },
      confirming: 'none',
    })
  })
})

describe('the Query box, as hexagram-random’s', () => {
  it('holds each draft typed', () => {
    expect(
      dispatch(
        openingPhysicalState,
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

  it('begins the Casting on the Empty Casting: the first Round awaited, no count typed, the first count focused', () => {
    expect(
      dispatch(querying('Will the ford hold?'), {
        event: 'begun',
        ...xZhiXAfter(0),
      }),
    ).toEqual(transcribing(0))
  })
})

describe('typing the counts', () => {
  it('types into the focused count', () => {
    expect(
      dispatch(
        transcribing(0),
        { event: 'count typed', typed: '1' },
        { event: 'count typed', typed: '12' },
      ),
    ).toEqual(transcribing(0, draftOf({ pilesLeft: '12' })))
  })

  it('types into the count Tab moves to, keeping the others', () => {
    expect(
      dispatch(
        transcribing(0, draftOf({ pilesLeft: '5' })),
        { event: 'count moved', by: 1 },
        { event: 'count typed', typed: '2' },
      ),
    ).toEqual(
      transcribing(
        0,
        draftOf({ pilesLeft: '5', remainderLeft: '2' }, 'remainderLeft'),
      ),
    )
  })

  it('moves through the counts in the form’s order', () => {
    expect(countOrder).toEqual([
      'pilesLeft',
      'remainderLeft',
      'pilesRight',
      'remainderRight',
    ])
  })

  it.each([
    ['pilesLeft', 1, 'remainderLeft'],
    ['remainderLeft', 1, 'pilesRight'],
    ['pilesRight', 1, 'remainderRight'],
    ['remainderRight', 1, 'pilesLeft'],
    ['pilesLeft', -1, 'remainderRight'],
    ['remainderRight', -1, 'pilesRight'],
    ['pilesRight', -1, 'remainderLeft'],
    ['remainderLeft', -1, 'pilesLeft'],
  ] as const)('cycles from %s by %i to %s', (from, by, to) => {
    expect(
      dispatch(transcribing(0, draftOf({}, from)), {
        event: 'count moved',
        by,
      }),
    ).toEqual(transcribing(0, draftOf({}, to)))
  })

  it('clears a count typed empty', () => {
    expect(
      dispatch(transcribing(0, draftOf({ pilesLeft: '5' })), {
        event: 'count typed',
        typed: '',
      }),
    ).toEqual(transcribing(0))
  })
})

describe('a Round committed', () => {
  it('is shown resolved, the Round just taken already in the Casting, its counts kept', () => {
    const shown = dispatch(transcribing(0, typedFor(1)), transcribed(1))
    expect(shown).toEqual(resolved(1))
    expect(picksTaken(shown.stage)).toBe(1)
  })

  it('names the Round committed, its stalks and the Round taken while it is shown', () => {
    const { stage } = dispatch(transcribing(4, typedFor(5)), transcribed(5))
    if (stage.stage !== 'round resolved') throw new Error(stage.stage)
    expect(stage.resolved).toEqual({
      line: 2,
      round: 2,
      stalks: xZhiXAfter(4).round.stalks,
      taken: xZhiXRound(5),
      draft: typedFor(5),
    })
  })

  it('asks for the next Round once shown, no count typed, the first count focused', () => {
    expect(dispatch(resolved(1), { event: 'round shown' })).toEqual(
      transcribing(1),
    )
  })

  it('leaves the Line just completed after its third Round, until the next Line’s first Pick', () => {
    const third = dispatch(resolved(3), { event: 'round shown' })
    expect(third).toEqual(transcribing(3, draftOf(), true))
    const fourth = dispatch(
      transcribing(3, typedFor(4), true),
      transcribed(4),
      { event: 'round shown' },
    )
    expect(fourth).toEqual(transcribing(4, draftOf(), false))
  })

  it('leaves no Line just completed after a first or second Round', () => {
    expect(dispatch(resolved(4), { event: 'round shown' })).toEqual(
      transcribing(4, draftOf(), false),
    )
    expect(dispatch(resolved(5), { event: 'round shown' })).toEqual(
      transcribing(5, draftOf(), false),
    )
  })

  it('takes no second Round while one is shown resolved', () => {
    expect(dispatch(resolved(1), transcribed(2))).toEqual(resolved(1))
  })
})

describe('the eighteenth Round', () => {
  it('is shown resolved with the Cast Consultation already built', () => {
    expect(dispatch(transcribing(17, typedFor(18)), transcribed(18))).toEqual(
      resolved(18),
    )
  })

  it('builds the Readout once it has been shown', () => {
    expect(dispatch(resolved(18), { event: 'round shown' })).toEqual(building)
  })

  it('makes all eighteen Transcriptions in turn, each shown resolved', () => {
    let state = dispatch(querying('Will the ford hold?'), {
      event: 'begun',
      ...xZhiXAfter(0),
    })
    for (let taken = 1; taken <= 18; taken += 1) {
      expect(picksTaken(state.stage)).toBe(taken - 1)
      state = dispatch(
        state,
        ...countOrder.flatMap((count, index): PhysicalEvent[] => [
          ...(index > 0 ? [{ event: 'count moved', by: 1 } as const] : []),
          { event: 'count typed', typed: xZhiXCounts(taken)[count] },
        ]),
        transcribed(taken),
      )
      expect(state).toEqual(resolved(taken))
      state = dispatch(state, { event: 'round shown' })
    }
    expect(state).toEqual(building)
  })
})

describe('after the Transcriptions, as hexagram-random’s', () => {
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

  it.each(
    everyState.filter(([, state]) => state.stage.stage !== 'transcribing'),
  )(
    'a count typed or moved changes nothing outside the Round awaited: %s',
    (_name, state) => {
      expect(dispatch(state, { event: 'count typed', typed: '3' })).toEqual(
        state,
      )
      expect(dispatch(state, { event: 'count moved', by: 1 })).toEqual(state)
      expect(dispatch(state, { event: 'count moved', by: -1 })).toEqual(state)
    },
  )

  it.each(
    everyState.filter(([, state]) => state.stage.stage !== 'round resolved'),
  )(
    'a Round shown changes nothing when no Round is shown resolved: %s',
    (_name, state) => {
      expect(dispatch(state, { event: 'round shown' })).toEqual(state)
    },
  )

  it.each(
    everyState.filter(([, state]) => state.stage.stage !== 'transcribing'),
  )(
    'a Round transcribed changes nothing when no Round is awaited: %s',
    (_name, state) => {
      expect(dispatch(state, transcribed(8))).toEqual(state)
    },
  )
})

describe('what quitting asks first (CLI manual, section 6.1)', () => {
  const asked: readonly (readonly [
    string,
    ReturnType<typeof physicalConfirmationFor>,
    PhysicalState,
  ])[] = [
    ['an empty Query box', 'nothing', querying('')],
    ['a blank Query', 'nothing', querying('   ')],
    ['a typed Query', 'leave query', querying('Will the ford hold?')],
    [
      'Line 1’s first Round awaited, nothing typed',
      'abandon casting',
      transcribing(0),
    ],
    [
      'a later Round awaited, counts typed',
      'abandon casting',
      transcribing(7, draftOf({ pilesLeft: '5', remainderLeft: '0' })),
    ],
    [
      'the Line just completed',
      'abandon casting',
      transcribing(3, draftOf(), true),
    ],
    [
      'the help overlay open',
      'abandon casting',
      transcribing(2, draftOf(), false, true),
    ],
    ['a Round shown resolved', 'abandon casting', resolved(5)],
    ['the eighteenth Round shown resolved', 'abandon casting', resolved(18)],
    ['the Readout being built', 'held', building],
    ['the keep running', 'held', keeping],
    ['kept', 'nothing', kept],
    ['a failed keep', 'discard consultation', keepFailed],
  ]

  it.each(asked)('%s: %s', (_name, confirmation, state) => {
    expect(physicalConfirmationFor(state.stage)).toBe(confirmation)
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
  const asking = (state: PhysicalState): PhysicalState =>
    dispatch(state, { event: 'quit asked' })

  it('takes no Round: a Round transcribed, even the eighteenth, changes nothing', () => {
    const open = asking(transcribing(2, typedFor(3)))
    expect(dispatch(open, transcribed(3))).toEqual(open)
    const last = asking(transcribing(17, typedFor(18)))
    expect(dispatch(last, transcribed(18))).toEqual(last)
  })

  it('types and moves no count', () => {
    const open = asking(transcribing(2, draftOf({ pilesLeft: '1' })))
    expect(dispatch(open, { event: 'count typed', typed: '14' })).toEqual(open)
    expect(dispatch(open, { event: 'count moved', by: 1 })).toEqual(open)
  })

  it('leaves a resolved Round shown, its Round still taken', () => {
    const open = asking(resolved(3))
    expect(dispatch(open, { event: 'round shown' })).toEqual(open)
    expect(picksTaken(open.stage)).toBe(3)
  })

  it('goes back to the same stage when cancelled, the counts as typed', () => {
    expect(dispatch(asking(resolved(3)), { event: 'cancelled' })).toEqual(
      resolved(3),
    )
    const typed = transcribing(2, draftOf({ pilesLeft: '1' }, 'remainderLeft'))
    expect(dispatch(asking(typed), { event: 'cancelled' })).toEqual(typed)
  })
})

describe('transcriptionOf', () => {
  it('gives each empty count as absent', () => {
    expect(transcriptionOf(draftOf())).toEqual({
      pilesLeft: undefined,
      remainderLeft: undefined,
      pilesRight: undefined,
      remainderRight: undefined,
    })
  })

  it('gives each typed count as the whole number its digits give', () => {
    expect(
      transcriptionOf(
        draftOf({
          pilesLeft: '5',
          remainderLeft: '2',
          pilesRight: '12',
          remainderRight: '4',
        }),
      ),
    ).toEqual({
      pilesLeft: 5,
      remainderLeft: 2,
      pilesRight: 12,
      remainderRight: 4,
    })
  })

  it('reads a leading 0 as a digit, and 0 as zero', () => {
    expect(
      transcriptionOf(
        draftOf({ pilesLeft: '07', remainderLeft: '0', pilesRight: '00' }),
      ),
    ).toEqual({
      pilesLeft: 7,
      remainderLeft: 0,
      pilesRight: 0,
      remainderRight: undefined,
    })
  })

  it('does not depend on the focused count', () => {
    const counts = { pilesLeft: '5', remainderRight: '3' }
    expect(transcriptionOf(draftOf(counts, 'pilesRight'))).toEqual(
      transcriptionOf(draftOf(counts, 'pilesLeft')),
    )
  })
})

describe('picksTaken', () => {
  const counted: readonly (readonly [string, number, PhysicalState])[] = [
    ['an empty Query box', 0, querying('')],
    ['a typed Query', 0, querying('Will the ford hold?')],
    ['the first Round awaited', 0, transcribing(0)],
    [
      'seven Picks taken, counts typed',
      7,
      transcribing(7, draftOf({ pilesLeft: '2' })),
    ],
    ['the fifth Round shown resolved', 5, resolved(5)],
    ['the eighteenth Round shown resolved', 18, resolved(18)],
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
    expect(
      castingShown(transcribing(7, draftOf({ pilesLeft: '2' })).stage),
    ).toEqual(xZhiXAfter(7).casting)
  })

  it('shows the Casting with the Round just committed while it is shown resolved', () => {
    expect(castingShown(resolved(5).stage)).toEqual(xZhiXAfter(5).casting)
  })

  it('shows the complete Casting while the eighteenth Round is shown resolved', () => {
    expect(castingShown(resolved(18).stage)).toEqual(consultation.casting)
  })

  it('shows the complete Casting while the Readout is built and kept', () => {
    expect(castingShown(building.stage)).toEqual(consultation.casting)
    expect(castingShown(keeping.stage)).toEqual(consultation.casting)
  })

  it('shows no Casting once kept, the tabs being unlocked on the Readout', () => {
    expect(castingShown(kept.stage)).toBeUndefined()
  })
})
