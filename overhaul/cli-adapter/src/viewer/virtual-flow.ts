import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import type {
  Casting,
  CompleteCasting,
  PartialCasting,
} from '@hexagram/oracle/casting'
import type { NextRound } from '@hexagram/oracle/division'
import type { LinePosition } from '@hexagram/oracle/line-position'
import type { Round } from '@hexagram/oracle/round'

import {
  confirmationFor,
  nextState,
  roundCount,
  type AutomaticDivisionSteps,
  type AutomaticEnding,
  type AutomaticEvent,
  type AutomaticStage,
  type CastFailure,
  type Confirming,
} from '#src/viewer/automatic-flow.js'

/*
 * `hexagram-interactive`'s Viewer as a pure state machine (ADR-0009): the
 * Query, the eighteen Divisions the user makes Round by Round, the Readout
 * built, the keep, and the confirmations before quitting (CLI manual,
 * sections 6.1 and 6.4). It calls no port and reads no clock or timer; the
 * Viewer feeds it events and runs the steps it asks for.
 *
 * In order:
 *
 * 1. `query`: as `hexagram-random`'s. On a Query that is not blank, the
 *    Viewer runs `begin`, which touches no port.
 * 2. `dividing`: the Round awaits a Pick, the tabs locked on the Casting
 *    tab. With the slider, `Space` makes the Division where the cursor
 *    stands; with typed input, `Enter` takes the typed Pick, a refused one
 *    staying typed and shown refused until it is next edited. The Viewer
 *    runs `divide`.
 * 3. `pick shown` (the slider only): the Round just taken is in the
 *    ledger and the slider shows its heaps for a while, then the next
 *    Round awaits. With typed input the next Round awaits at once.
 * 4. After the eighteenth Pick, the Viewer runs `build`, one Clock read
 *    giving the Cast Consultation its Divined At and its Consultation Id
 *    (ADR-0046), Division Method Virtual (ADR-0027); its Pick is shown as
 *    any other, then the Readout is built.
 * 5. `building`, `keeping`, `kept` and `keep failed`: as `hexagram-random`'s.
 *
 * The four stages after the Divisions, the confirmations and the endings
 * are `automatic-flow.ts`'s, reused: Virtual Division differs only in how
 * the Casting is made.
 */

/** The Round awaiting a Pick, as the slider and the typed Pick box show it. */
export interface RoundAwaited {
  readonly line: LinePosition
  readonly round: 1 | 2 | 3
  readonly stalks: number
  readonly validPicks: NextRound['validPicks']
}

/** The stages after the Divisions, the same as `hexagram-random`'s. */
type SettlingStage = Extract<
  AutomaticStage,
  { readonly stage: 'building' | 'keeping' | 'kept' | 'keep failed' }
>

/** The Query box's stage, the same as `hexagram-random`'s. */
type QueryStage = Extract<AutomaticStage, { readonly stage: 'query' }>

/** What comes once a Pick is taken: the next Round, or the Readout. */
type AfterPick =
  | {
      readonly next: 'round'
      readonly casting: PartialCasting
      readonly round: NextRound
    }
  | { readonly next: 'readout'; readonly consultation: CastConsultation }

export type VirtualStage =
  | QueryStage
  | {
      readonly stage: 'dividing'
      readonly query: Query
      readonly casting: PartialCasting
      readonly round: NextRound
      /** With typed input, the Pick typed so far. */
      readonly typed: string
      /**
       * Whether the last `Enter` refused the typed Pick, until it is next
       * edited; a key that types nothing leaves it.
       */
      readonly refused: boolean
    }
  | {
      readonly stage: 'pick shown'
      readonly query: Query
      /** The Round just taken, its Pick the one shown. */
      readonly shown: RoundAwaited & { readonly pick: number }
      /** What comes once the Pick has been shown. */
      readonly after: AfterPick
    }
  | SettlingStage

export interface VirtualState {
  readonly stage: VirtualStage
  readonly confirming: Confirming
}

/** The Viewer as it opens: an empty Query box, as `hexagram-random`'s. */
export const openingVirtualState: VirtualState = {
  stage: { stage: 'query', draft: '', blankRefused: false },
  confirming: 'none',
}

/**
 * What happens to the Viewer. The events of the Query, the Readout, the
 * keep and the confirmations are `hexagram-random`'s; the Divisions have
 * their own. `quit asked` is `Escape`, `Ctrl+C`, or a `SIGINT` from outside
 * the terminal's keys.
 */
export type VirtualEvent =
  | Extract<
      AutomaticEvent,
      {
        readonly event:
          | 'query typed'
          | 'query entered'
          | 'readout built'
          | 'kept'
          | 'keep failed'
          | 'retried'
          | 'quit asked'
          | 'confirmed'
          | 'cancelled'
      }
    >
  | {
      readonly event: 'begun'
      readonly casting: PartialCasting
      readonly round: NextRound
    }
  /** With typed input, an edit of the Pick typed so far. */
  | { readonly event: 'pick typed'; readonly typed: string }
  /** With typed input, `Enter` on a Pick that is none of the valid Picks. */
  | { readonly event: 'pick refused' }
  /**
   * A Pick taken, by `Space` on the slider or `Enter` on a valid typed
   * Pick, with what `divide`, and after the eighteenth `build`, gave.
   */
  | {
      readonly event: 'divided'
      readonly pick: number
      readonly after: AfterPick
      /** False with typed input: the next Round awaits at once. */
      readonly showPick: boolean
    }
  /** The slider's Pick has been shown for its while. */
  | { readonly event: 'pick shown' }

/**
 * The state after an event; one that does not apply changes nothing. While
 * a confirmation is open only `confirmed` and `cancelled` apply, and the
 * slider and the Pick shown wait, each starting its wait again in full
 * once the confirmation closes.
 */
export function nextVirtualState(
  state: VirtualState,
  event: VirtualEvent,
): VirtualState {
  if (state.confirming !== 'none') {
    if (event.event === 'cancelled') return { ...state, confirming: 'none' }
    return state
  }
  if (event.event === 'quit asked') {
    const asked = virtualConfirmationFor(state.stage)
    if (asked === 'nothing' || asked === 'held') return state
    return { ...state, confirming: asked }
  }
  const stage = nextVirtualStage(state.stage, event)
  return stage === state.stage ? state : { stage, confirming: 'none' }
}

/**
 * The stage after an event with no confirmation open; the same stage when
 * the event does not apply to it. The Query box's stage and the stages
 * after the Divisions move as `hexagram-random`'s do, by its `nextState`.
 */
function nextVirtualStage(
  stage: VirtualStage,
  event: VirtualEvent,
): VirtualStage {
  switch (stage.stage) {
    case 'query':
      if (event.event === 'begun')
        return isQuery(stage.draft)
          ? dividingAt(stage.draft, event.casting, event.round)
          : stage
      return sharedNext(stage, event)
    case 'dividing':
      if (event.event === 'pick typed')
        return { ...stage, typed: event.typed, refused: false }
      if (event.event === 'pick refused') return { ...stage, refused: true }
      if (event.event !== 'divided') return stage
      if (event.showPick)
        return {
          stage: 'pick shown',
          query: stage.query,
          shown: {
            ...roundAwaitedOf(stage.casting, stage.round),
            pick: event.pick,
          },
          after: event.after,
        }
      return afterPick(stage.query, event.after)
    case 'pick shown':
      return event.event === 'pick shown'
        ? afterPick(stage.query, stage.after)
        : stage
    case 'building':
    case 'keeping':
    case 'kept':
    case 'keep failed':
      return sharedNext(stage, event)
  }
}

/**
 * The Query box's stage and the stages after the Divisions after one of
 * `hexagram-random`'s events, by its `nextState`; the Divisions' own events
 * do not apply to them.
 */
function sharedNext(
  stage: QueryStage | SettlingStage,
  event: VirtualEvent,
): VirtualStage {
  switch (event.event) {
    case 'begun':
    case 'pick typed':
    case 'pick refused':
    case 'divided':
    case 'pick shown':
      return stage
    default: {
      const after = nextState({ stage, confirming: 'none' }, event).stage
      // No Virtual event casts, so `nextState` never plays back here.
      return after.stage === 'playback' ? stage : after
    }
  }
}

/** The Round awaited, nothing typed. */
function dividingAt(
  query: Query,
  casting: PartialCasting,
  round: NextRound,
): VirtualStage {
  return { stage: 'dividing', query, casting, round, typed: '', refused: false }
}

/** The stage once a Pick has been taken and, with the slider, shown. */
function afterPick(query: Query, after: AfterPick): VirtualStage {
  return after.next === 'round'
    ? dividingAt(query, after.casting, after.round)
    : { stage: 'building', consultation: after.consultation }
}

/**
 * What quitting asks first (CLI manual, section 6.1): `abandon casting`
 * while the user divides, and while a Pick is shown, since an abandoned
 * Casting keeps nothing; every other stage asks as `hexagram-random`'s
 * `confirmationFor` does.
 */
export function virtualConfirmationFor(
  stage: VirtualStage,
): Exclude<Confirming, 'none'> | 'nothing' | 'held' {
  if (stage.stage === 'dividing' || stage.stage === 'pick shown')
    return 'abandon casting'
  return confirmationFor(stage)
}

/** The Round a Casting awaits, named by its Line and Round. */
export function roundAwaitedOf(
  casting: PartialCasting,
  round: NextRound,
): RoundAwaited {
  const taken = roundsIn(casting)
  return {
    line: linePositions[Math.floor(taken / 3)] ?? 6,
    round: roundNumbers[taken % 3] ?? 3,
    stalks: round.stalks,
    validPicks: round.validPicks,
  }
}

const linePositions = [1, 2, 3, 4, 5, 6] as const
const roundNumbers = [1, 2, 3] as const

/** The Rounds a Casting holds. */
function roundsIn(casting: Casting): number {
  const lines: readonly (readonly Round[])[] = casting.rounds
  return lines.reduce((sum, rounds) => sum + rounds.length, 0)
}

/** The Picks taken so far, which the progress line and the ledger count. */
export function picksTaken(stage: VirtualStage): number {
  switch (stage.stage) {
    case 'query':
      return 0
    case 'dividing':
      return roundsIn(stage.casting)
    case 'pick shown':
      return stage.after.next === 'round'
        ? roundsIn(stage.after.casting)
        : roundCount
    case 'building':
    case 'keeping':
    case 'kept':
    case 'keep failed':
      return roundCount
  }
}

/**
 * The Casting the Casting tab shows: none at the Query box, and none once
 * kept, the tabs being unlocked on the Readout.
 */
export function castingShown(stage: VirtualStage): Casting | undefined {
  switch (stage.stage) {
    case 'query':
    case 'kept':
      return undefined
    case 'dividing':
      return stage.casting
    case 'pick shown':
      return stage.after.next === 'round'
        ? stage.after.casting
        : stage.after.consultation.casting
    case 'building':
    case 'keeping':
    case 'keep failed':
      return stage.consultation.casting
  }
}

/**
 * What the Viewer runs through the ports and the Oracle, each port's
 * failure given as an outcome, never thrown. Any other error rejects or
 * throws, and the Viewer ends with it.
 */
export interface VirtualDivisionSteps {
  /**
   * The Empty Casting (ADR-0038) and the Round it awaits. No port is
   * touched.
   */
  readonly begin: () => {
    readonly casting: PartialCasting
    readonly round: NextRound
  }
  /**
   * Takes the next Round from a Pick among the Round's valid Picks: the
   * next partial Casting and the Round it awaits, or the complete Casting.
   * No port is touched. The Viewer offers only valid Picks, so a refusal
   * is a defect and is thrown.
   */
  readonly divide: (
    casting: PartialCasting,
    pick: number,
  ) =>
    | {
        readonly outcome: 'next'
        readonly casting: PartialCasting
        readonly round: NextRound
      }
    | { readonly outcome: 'complete'; readonly casting: CompleteCasting }
  /**
   * Builds the Cast Consultation with Division Method Virtual (ADR-0027),
   * its Divined At and Consultation Id from one Clock read (ADR-0046).
   * Nothing is kept.
   */
  readonly build: (
    query: Query,
    casting: CompleteCasting,
  ) =>
    | { readonly outcome: 'built'; readonly consultation: CastConsultation }
    | { readonly outcome: 'failed'; readonly failure: CastFailure }
  /** As `hexagram-random`'s. */
  readonly readout: AutomaticDivisionSteps['readout']
  /** As `hexagram-random`'s. */
  readonly keep: AutomaticDivisionSteps['keep']
}

/**
 * How the Viewer ended: `hexagram-random`'s endings, the same knowledge.
 * `cast failed` is the Random Source or the Clock failing as the Cast
 * Consultation is built after the eighteenth Pick: nothing is kept, and
 * the Picks are not asked for again, since a Virtual Pick cannot honestly
 * be made twice.
 */
export type VirtualEnding = AutomaticEnding
