import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import type {
  Casting,
  CompleteCasting,
  PartialCasting,
} from '@hexagram/oracle/casting'
import type {
  DivisionRule,
  NextRound,
  Transcription,
} from '@hexagram/oracle/division'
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
import type { CountName } from '#src/viewer/viewer-wording.js'
import { roundAwaitedOf } from '#src/viewer/virtual-flow.js'

/*
 * `hexagram-manual`'s Viewer as a pure state machine (ADR-0009): the
 * Query, the eighteen Transcriptions the user makes Round by Round with
 * real stalks, the Readout built, the keep, and the confirmations before
 * quitting (CLI manual, sections 6.1 and 6.5). It calls no port and reads
 * no clock, timer or terminal size; the Viewer feeds it events and runs
 * the steps it asks for.
 *
 * In order:
 *
 * 1. `query`: as `hexagram-random`'s. On a Query that is not blank, the
 *    Viewer runs `begin`, which touches no port.
 * 2. `transcribing`: the Round awaits its four counts, the tabs locked on
 *    the Casting tab. The counts are edited freely; the Viewer runs
 *    `transcribe` on them as they are typed, so the strip names the first
 *    failing check of ADR-0011's order, and `Enter` commits the Round only
 *    once every check passes. `Ctrl+R` retracts a Line by
 *    `lineRetraction`'s window; `?` opens the help overlay.
 * 3. `round resolved`: the Round just committed is in the ledger and the
 *    form shows it resolved for `--manual-reveal-ms`, which a second
 *    `Enter` cuts short; then the next Round awaits. Only `Enter`, `?` and
 *    quitting are heard, not `Ctrl+R`. The wait starts again in full once
 *    a confirmation or the help opened meanwhile closes.
 * 4. After the eighteenth Round, the Viewer runs `build`, one Clock read
 *    giving the Cast Consultation its Divined At and its Consultation Id
 *    (ADR-0046), Division Method Physical (ADR-0027); its Round is shown
 *    resolved as any other, then the Readout is built.
 * 5. `building`, `keeping`, `kept` and `keep failed`: the shared shell's.
 *
 * Whether the terminal is under 34 rows is the Viewer's to read, not a
 * stage: the form and its counts stay as they are while the notice shows.
 */

/** The Query box's stage, the same as `hexagram-random`'s. */
type QueryStage = Extract<AutomaticStage, { readonly stage: 'query' }>

/** The stages after the Casting is made, the same as `hexagram-random`'s. */
type SettlingStage = Extract<
  AutomaticStage,
  { readonly stage: 'building' | 'keeping' | 'kept' | 'keep failed' }
>

/** The four counts in the order `Tab` moves through them, as today. */
export const countOrder: readonly CountName[] = [
  'pilesLeft',
  'remainderLeft',
  'pilesRight',
  'remainderRight',
]

/** The most digits each count takes: two for a pile count, one for a Remainder. */
const countLength: Readonly<Record<CountName, number>> = {
  pilesLeft: 2,
  remainderLeft: 1,
  pilesRight: 2,
  remainderRight: 1,
}

/**
 * The four counts as typed: ASCII digits only, a pile count up to two
 * digits and a Remainder one, each possibly empty, and the count the
 * keys type into.
 */
export interface TranscriptionDraft {
  readonly counts: Readonly<Record<CountName, string>>
  readonly focus: CountName
}

/** The Round awaiting a Transcription, named by its Line and Round. */
export interface RoundTranscribed {
  readonly line: LinePosition
  readonly round: 1 | 2 | 3
  readonly stalks: number
}

/** What comes once a Round is committed: the next Round, or the Readout. */
export type AfterRound =
  | {
      readonly next: 'round'
      readonly casting: PartialCasting
      readonly round: NextRound
    }
  | { readonly next: 'readout'; readonly consultation: CastConsultation }

export type PhysicalStage =
  | QueryStage
  | {
      readonly stage: 'transcribing'
      readonly query: Query
      readonly casting: PartialCasting
      readonly round: NextRound
      readonly draft: TranscriptionDraft
      /**
       * `lineRetraction`'s `lineJustCompleted`: true from the commit of a
       * Line's third Round until the next Line's first Pick or a Line
       * Retraction, whichever comes first.
       */
      readonly lineJustCompleted: boolean
      readonly helpOpen: boolean
    }
  | {
      readonly stage: 'round resolved'
      readonly query: Query
      /** The Round just committed, as the form shows it resolved. */
      readonly resolved: RoundTranscribed & {
        readonly taken: Round
        readonly draft: TranscriptionDraft
      }
      readonly after: AfterRound
      /** Absent until the help is first opened over the Round. */
      readonly helpOpen?: boolean
    }
  | SettlingStage

export interface PhysicalState {
  readonly stage: PhysicalStage
  readonly confirming: Confirming
}

/** The Viewer as it opens: an empty Query box, as `hexagram-random`'s. */
export const openingPhysicalState: PhysicalState = {
  stage: { stage: 'query', draft: '', blankRefused: false },
  confirming: 'none',
}

/**
 * What happens to the Viewer. The events of the Query, the Readout, the
 * keep and the confirmations are `hexagram-random`'s; the Transcriptions
 * have their own. `quit asked` is `Escape`, `Ctrl+C`, or a `SIGINT` from
 * outside the terminal's keys; `Escape` closes the help overlay instead
 * while it is open.
 */
export type PhysicalEvent =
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
  /** An edit of the focused count. */
  | { readonly event: 'count typed'; readonly typed: string }
  /** `Tab` or `Shift+Tab`, cycling through `countOrder`. */
  | { readonly event: 'count moved'; readonly by: 1 | -1 }
  /**
   * `Enter` on a Transcription that passes every check, with what
   * `transcribe`, and after the eighteenth `build`, gave.
   */
  | {
      readonly event: 'transcribed'
      readonly taken: Round
      readonly after: AfterRound
    }
  /** The resolved Round has been shown for its while, or `Enter` again. */
  | { readonly event: 'round shown' }
  /**
   * `Ctrl+R` inside `lineRetraction`'s window. The typed counts are
   * cleared, and the strip shows the `complete` placeholder: a Line
   * Retraction is silent, with no notice.
   */
  | {
      readonly event: 'line retracted'
      readonly line: LinePosition
      readonly casting: PartialCasting
      readonly round: NextRound
    }
  /** `?` opens the help overlay; `?` or `Escape` closes it. */
  | { readonly event: 'help'; readonly open: boolean }

/**
 * The state after an event; one that does not apply changes nothing.
 * While a confirmation is open only `confirmed` and `cancelled` apply, the
 * resolved Round's wait starting again in full once the confirmation
 * closes. `line retracted` applies only while transcribing, and `help`
 * while transcribing or while a resolved Round is shown.
 * `Enter` on a Transcription that fails a check changes nothing: the
 * strip already names the check.
 */
export function nextPhysicalState(
  state: PhysicalState,
  event: PhysicalEvent,
): PhysicalState {
  if (state.confirming !== 'none') {
    if (event.event === 'cancelled') return { ...state, confirming: 'none' }
    return state
  }
  if (event.event === 'quit asked') {
    const asked = physicalConfirmationFor(state.stage)
    if (asked === 'nothing' || asked === 'held') return state
    return { ...state, confirming: asked }
  }
  const stage = nextPhysicalStage(state.stage, event)
  return stage === state.stage ? state : { stage, confirming: 'none' }
}

/**
 * The stage after an event with no confirmation open; the same stage when
 * the event does not apply to it. The Query box's stage and the stages
 * after the Transcriptions move as `hexagram-random`'s do, by its
 * `nextState`.
 */
function nextPhysicalStage(
  stage: PhysicalStage,
  event: PhysicalEvent,
): PhysicalStage {
  switch (stage.stage) {
    case 'query':
      if (event.event === 'begun')
        return isQuery(stage.draft)
          ? transcribingAt(stage.draft, event.casting, event.round, false)
          : stage
      return sharedNext(stage, event)
    case 'transcribing':
      return nextTranscribing(stage, event)
    case 'round resolved':
      if (event.event === 'help') return { ...stage, helpOpen: event.open }
      if (event.event !== 'round shown') return stage
      return stage.after.next === 'round'
        ? transcribingAt(
            stage.query,
            stage.after.casting,
            stage.after.round,
            stage.resolved.round === 3,
          )
        : { stage: 'building', consultation: stage.after.consultation }
    case 'building':
    case 'keeping':
    case 'kept':
    case 'keep failed':
      return sharedNext(stage, event)
  }
}

type TranscribingStage = Extract<
  PhysicalStage,
  { readonly stage: 'transcribing' }
>

/** The Round awaited after an event of its own. */
function nextTranscribing(
  stage: TranscribingStage,
  event: PhysicalEvent,
): PhysicalStage {
  const { draft } = stage
  switch (event.event) {
    case 'count typed':
      return isCountTyped(event.typed, countLength[draft.focus])
        ? {
            ...stage,
            draft: {
              ...draft,
              counts: { ...draft.counts, [draft.focus]: event.typed },
            },
          }
        : stage
    case 'count moved': {
      const at = countOrder.indexOf(draft.focus)
      const to = (at + event.by + countOrder.length) % countOrder.length
      const focus = countOrder[to] ?? draft.focus
      return { ...stage, draft: { ...draft, focus } }
    }
    case 'line retracted':
      // While the help overlay is open it holds every key, Ctrl+R included.
      return stage.helpOpen
        ? stage
        : transcribingAt(stage.query, event.casting, event.round, false)
    case 'help':
      return { ...stage, helpOpen: event.open }
    case 'transcribed': {
      const { line, round, stalks } = roundAwaitedOf(stage.casting, stage.round)
      return {
        stage: 'round resolved',
        query: stage.query,
        resolved: { line, round, stalks, taken: event.taken, draft },
        after: event.after,
      }
    }
    default:
      return stage
  }
}

/** ASCII digits only, no more than the count takes; empty clears it. */
function isCountTyped(typed: string, length: number): boolean {
  return typed.length <= length && /^\d*$/u.test(typed)
}

/**
 * The Query box's stage and the stages after the Transcriptions after one
 * of `hexagram-random`'s events, by its `nextState`; the Transcriptions'
 * own events do not apply to them.
 */
function sharedNext(
  stage: QueryStage | SettlingStage,
  event: PhysicalEvent,
): PhysicalStage {
  switch (event.event) {
    case 'begun':
    case 'count typed':
    case 'count moved':
    case 'transcribed':
    case 'round shown':
    case 'line retracted':
    case 'help':
      return stage
    default: {
      const after = nextState({ stage, confirming: 'none' }, event).stage
      // No Physical event casts, so `nextState` never plays back here.
      return after.stage === 'playback' ? stage : after
    }
  }
}

/** The Round awaited, no count typed, the first count focused. */
function transcribingAt(
  query: Query,
  casting: PartialCasting,
  round: NextRound,
  lineJustCompleted: boolean,
): PhysicalStage {
  return {
    stage: 'transcribing',
    query,
    casting,
    round,
    draft: emptyDraft,
    lineJustCompleted,
    helpOpen: false,
  }
}

const emptyDraft: TranscriptionDraft = {
  counts: {
    pilesLeft: '',
    remainderLeft: '',
    pilesRight: '',
    remainderRight: '',
  },
  focus: 'pilesLeft',
}

/**
 * What quitting asks first (CLI manual, section 6.1): `abandon casting`
 * while the user transcribes, the help overlay open or not, and while a
 * resolved Round is shown, since an abandoned Casting keeps nothing; every
 * other stage asks as `hexagram-random`'s `confirmationFor` does.
 */
export function physicalConfirmationFor(
  stage: PhysicalStage,
): Exclude<Confirming, 'none'> | 'nothing' | 'held' {
  if (stage.stage === 'transcribing' || stage.stage === 'round resolved')
    return 'abandon casting'
  return confirmationFor(stage)
}

/**
 * The draft as the Oracle's Transcription: each empty count absent, each
 * other the whole number its digits give.
 */
export function transcriptionOf(draft: TranscriptionDraft): Transcription {
  const { counts } = draft
  return {
    pilesLeft: countOf(counts.pilesLeft),
    remainderLeft: countOf(counts.remainderLeft),
    pilesRight: countOf(counts.pilesRight),
    remainderRight: countOf(counts.remainderRight),
  }
}

const countOf = (typed: string): number | undefined =>
  typed === '' ? undefined : Number(typed)

/** The Rounds a Casting holds. */
function roundsIn(casting: Casting): number {
  const lines: readonly (readonly Round[])[] = casting.rounds
  return lines.reduce((sum, rounds) => sum + rounds.length, 0)
}

/** The Picks taken so far, which the progress line and the ledger count. */
export function picksTaken(stage: PhysicalStage): number {
  switch (stage.stage) {
    case 'query':
      return 0
    case 'transcribing':
      return roundsIn(stage.casting)
    case 'round resolved':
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
 * kept, the tabs being unlocked on the Readout. A retracted Line's Rounds
 * are to come again.
 */
export function castingShown(stage: PhysicalStage): Casting | undefined {
  switch (stage.stage) {
    case 'query':
    case 'kept':
      return undefined
    case 'transcribing':
      return stage.casting
    case 'round resolved':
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
export interface PhysicalDivisionSteps {
  /** The Empty Casting (ADR-0038) and the Round it awaits. No port is touched. */
  readonly begin: () => {
    readonly casting: PartialCasting
    readonly round: NextRound
  }
  /**
   * Runs ADR-0011's checks on a Transcription and, when every one passes,
   * takes the Round it makes: the first failing check, or the Round taken
   * and the next partial Casting with the Round it awaits, or the complete
   * Casting. No port is touched. Run as the counts are typed, for the
   * strip and the gauge, and at `Enter`. `valid-pick` and `replay` never
   * come from a Casting begun here, so either is a defect and is thrown.
   */
  readonly transcribe: (
    casting: PartialCasting,
    transcription: Transcription,
  ) =>
    | {
        readonly outcome: 'refused'
        readonly rule: Exclude<DivisionRule, 'valid-pick' | 'replay'>
      }
    | {
        readonly outcome: 'next'
        readonly taken: Round
        readonly casting: PartialCasting
        readonly round: NextRound
      }
    | {
        readonly outcome: 'complete'
        readonly taken: Round
        readonly casting: CompleteCasting
      }
  /**
   * The Round a retracted Casting awaits, as `begin` gives the Empty
   * Casting's. No port is touched.
   */
  readonly roundAwaited: (casting: PartialCasting) => NextRound
  /**
   * Builds the Cast Consultation with Division Method Physical
   * (ADR-0027), its Divined At and Consultation Id from one Clock read
   * (ADR-0046). Nothing is kept.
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
 * Consultation is built after the eighteenth Round: nothing is kept, and
 * the Transcriptions are not asked for again.
 */
export type PhysicalEnding = AutomaticEnding
