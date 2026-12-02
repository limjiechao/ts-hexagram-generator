import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import type { NextRound } from '@hexagram/oracle/division'

import type { portFailureLine } from '#src/commands/plain-casting-wording.js'
import type { InkSections } from '#src/readout/ink-sections.js'

/*
 * `hexagram-random`'s Viewer as a pure state machine (ADR-0009): the Query,
 * the Casting played back Round by Round, the Readout built, the keep, and
 * the confirmations before quitting (CLI manual, sections 6.1 and 6.3). It
 * calls no port and reads no clock or timer; the Viewer feeds it events
 * and runs the steps it asks for, so each transition is tested by
 * dispatch alone.
 *
 * In order:
 *
 * 1. `query`: the Query is typed. Enter on a blank Query refuses it and
 *    stays; on any other, the Viewer runs `cast`. Quitting once a Query
 *    is typed asks first.
 * 2. `playback`: the Cast Consultation is built, its eighteen Picks drawn
 *    by the Remainder-Group policy (ADR-0023) and its Divined At read, so
 *    the tabs stay locked while its Rounds are shown one by one. `Space`
 *    shows the rest at once.
 * 3. `building`: every Round shown, the Viewer runs `readout`.
 * 4. `keeping`: the Readout built, the Viewer runs `keep`, exactly as
 *    built.
 * 5. `kept`, or `keep failed`: the tabs unlock on the Readout, the footer
 *    naming the file, or the failure with `r` to retry.
 */

/** A port's failure that ends a casting run, as its line names it. */
type PortFailure = Parameters<typeof portFailureLine>[1]

/** The failures `cast` may meet: the Random Source's and the Clock's. */
export type CastFailure = Exclude<
  PortFailure,
  'the Scripture Catalogue cannot be read'
>

/** A Pick and what the playback shows of its Round. */
export interface RoundShown {
  readonly line: 1 | 2 | 3 | 4 | 5 | 6
  readonly round: 1 | 2 | 3
  readonly stalks: number
  readonly validPicks: NextRound['validPicks']
  readonly pick: number
}

/** The confirmation asked before quitting, if any. */
export type Confirming =
  | 'none'
  | 'leave query'
  | 'abandon casting'
  | 'discard consultation'

export type AutomaticStage =
  | {
      readonly stage: 'query'
      readonly draft: string
      /** Whether the last Enter met a blank Query, until the next key. */
      readonly blankRefused: boolean
    }
  | {
      readonly stage: 'playback'
      readonly consultation: CastConsultation
      readonly roundsShown: number
    }
  | { readonly stage: 'building'; readonly consultation: CastConsultation }
  | {
      readonly stage: 'keeping'
      readonly consultation: CastConsultation
      readonly sections: InkSections
    }
  | {
      readonly stage: 'kept'
      readonly sections: InkSections
      readonly file: string
    }
  | {
      readonly stage: 'keep failed'
      readonly consultation: CastConsultation
      readonly sections: InkSections
    }

export interface AutomaticState {
  readonly stage: AutomaticStage
  readonly confirming: Confirming
}

/** The Viewer as it opens: an empty Query box. */
export const openingState: AutomaticState = {
  stage: { stage: 'query', draft: '', blankRefused: false },
  confirming: 'none',
}

/**
 * What happens to the Viewer. `quit asked` is `Escape`, `Ctrl+C`, or a
 * `SIGINT` from outside the terminal's keys.
 */
export type AutomaticEvent =
  | { readonly event: 'query typed'; readonly draft: string }
  | { readonly event: 'query entered' }
  | { readonly event: 'cast'; readonly consultation: CastConsultation }
  | { readonly event: 'round shown' }
  | { readonly event: 'skipped' }
  | { readonly event: 'readout built'; readonly sections: InkSections }
  | { readonly event: 'kept'; readonly file: string }
  | { readonly event: 'keep failed' }
  | { readonly event: 'retried' }
  | { readonly event: 'quit asked' }
  | { readonly event: 'confirmed' }
  | { readonly event: 'cancelled' }

/**
 * The state after an event; one that does not apply to the state, such as
 * `r` with no failed keep, changes nothing. `quit asked` opens the
 * confirmation `confirmationFor` names; while one is open, only
 * `confirmed` and `cancelled` apply, and the playback waits.
 */
export function nextState(
  state: AutomaticState,
  event: AutomaticEvent,
): AutomaticState {
  if (state.confirming !== 'none') {
    if (event.event === 'cancelled') return { ...state, confirming: 'none' }
    return state
  }
  if (event.event === 'quit asked') {
    const asked = confirmationFor(state.stage)
    if (asked === 'nothing' || asked === 'held') return state
    return { ...state, confirming: asked }
  }
  const stage = nextStage(state.stage, event)
  return stage === state.stage ? state : { stage, confirming: 'none' }
}

/**
 * The stage after an event with no confirmation open; the same stage when
 * the event does not apply to it. `confirmed` ends the Viewer, which the
 * Viewer runs, so it changes no stage here.
 */
function nextStage(
  stage: AutomaticStage,
  event: AutomaticEvent,
): AutomaticStage {
  switch (stage.stage) {
    case 'query':
      if (event.event === 'query typed')
        return { stage: 'query', draft: event.draft, blankRefused: false }
      if (event.event === 'query entered' && isBlank(stage.draft))
        return { ...stage, blankRefused: true }
      if (event.event === 'cast')
        return {
          stage: 'playback',
          consultation: event.consultation,
          roundsShown: 0,
        }
      return stage
    case 'playback':
      if (
        event.event === 'skipped' ||
        (event.event === 'round shown' && stage.roundsShown + 1 >= roundCount)
      )
        return { stage: 'building', consultation: stage.consultation }
      if (event.event === 'round shown')
        return { ...stage, roundsShown: stage.roundsShown + 1 }
      return stage
    case 'building':
      if (event.event === 'readout built')
        return {
          stage: 'keeping',
          consultation: stage.consultation,
          sections: event.sections,
        }
      return stage
    case 'keeping':
      if (event.event === 'kept')
        return { stage: 'kept', sections: stage.sections, file: event.file }
      if (event.event === 'keep failed')
        return {
          stage: 'keep failed',
          consultation: stage.consultation,
          sections: stage.sections,
        }
      return stage
    case 'keep failed':
      if (event.event === 'retried')
        return {
          stage: 'keeping',
          consultation: stage.consultation,
          sections: stage.sections,
        }
      return stage
    case 'kept':
      return stage
  }
}

/** The Rounds of a Casting: three for each of its six Lines. */
export const roundCount = 18

/** A Query of nothing but whitespace, which is no Query at all. */
function isBlank(draft: string): boolean {
  return !isQuery(draft)
}

/**
 * What quitting asks first (CLI manual, section 6.1):
 *
 * - at the Query box with a Query typed that is not blank: `leave query`,
 *   since a typed Query is unsaved work too;
 * - at the Query box empty or blank, and once kept: nothing, it quits;
 * - while the Casting plays back: `abandon casting`, since an abandoned
 *   Casting keeps nothing;
 * - once the keep failed: `discard consultation`;
 * - while the Readout is built or the keep runs: `held`, the key is
 *   ignored until they settle, so a keep is never cut short.
 */
export function confirmationFor(
  stage: AutomaticStage,
): Exclude<Confirming, 'none'> | 'nothing' | 'held' {
  switch (stage.stage) {
    case 'query':
      return isBlank(stage.draft) ? 'nothing' : 'leave query'
    case 'playback':
      return 'abandon casting'
    case 'building':
    case 'keeping':
      return 'held'
    case 'kept':
      return 'nothing'
    case 'keep failed':
      return 'discard consultation'
  }
}

/**
 * The eighteen Rounds of a Cast Consultation's Casting as the playback
 * shows them, Line 1's first Round first.
 */
export function roundsOf(
  consultation: CastConsultation,
): readonly RoundShown[] {
  return consultation.casting.rounds.flatMap((rounds, lineIndex) =>
    rounds.map(
      ({ stalks, pick }, roundIndex): RoundShown => ({
        line: linePositions[lineIndex] ?? 6,
        round: roundNumbers[roundIndex] ?? 3,
        stalks,
        // ADR-0023's valid Picks, as the Oracle's `nextRound` gives them:
        // the Casting holds only the Pick, so they are worked out again.
        validPicks: { min: 1, max: stalks - 2 },
        pick,
      }),
    ),
  )
}

const linePositions = [1, 2, 3, 4, 5, 6] as const
const roundNumbers = [1, 2, 3] as const

/**
 * What the Viewer runs through the ports, each failure of a port given as
 * an outcome, never thrown. Any other error rejects or throws, and the
 * Viewer ends with it.
 */
export interface AutomaticDivisionSteps {
  /**
   * Draws the eighteen Picks and builds the Cast Consultation with Division
   * Method Automatic (ADR-0027), its Divined At and Consultation Id from one
   * Clock read (ADR-0046). Nothing is kept.
   */
  readonly cast: (query: Query) =>
    | { readonly outcome: 'cast'; readonly consultation: CastConsultation }
    | {
        readonly outcome: 'failed'
        readonly failure: CastFailure
      }
  /** Builds the Readout's Ink sections in the run's Reading Preference. */
  readonly readout: (
    consultation: CastConsultation,
  ) => Promise<
    | { readonly outcome: 'built'; readonly sections: InkSections }
    | { readonly outcome: 'failed' }
  >
  /** Keeps the Consultation exactly as built, naming the file it is kept in. */
  readonly keep: (consultation: CastConsultation) => Promise<KeepOutcome>
}

/** How a keep ended: kept, naming the file, or the Journal's failure. */
export type KeepOutcome =
  | { readonly outcome: 'kept'; readonly file: string }
  | { readonly outcome: 'failed' }

/**
 * The key that quit: `Escape`, or `Ctrl+C` or a `SIGINT`, `interrupt`.
 * Where a confirmation was asked first, the key that opened it. From
 * Home, `Escape` returns to its menu and `interrupt` quits Home too (CLI
 * manual, section 6.2).
 */
export type QuitBy = 'escape' | 'interrupt'

/**
 * How the Viewer ended, for the run to close it and choose the exit code
 * and the lines it writes to stderr once the screen is restored.
 */
export type AutomaticEnding =
  /** Quit at the Query box, confirmed when a Query was typed; nothing kept. */
  | { readonly ending: 'quit'; readonly by: QuitBy }
  /** Quit once kept: the run writes the kept line, naming the file. */
  | {
      readonly ending: 'quit once kept'
      readonly file: string
      readonly by: QuitBy
    }
  /** Quit while the Casting played back, confirmed; nothing kept. */
  | { readonly ending: 'abandoned'; readonly by: QuitBy }
  /** Quit once the keep failed, confirmed; nothing kept. */
  | { readonly ending: 'discarded'; readonly by: QuitBy }
  /** The Random Source or the Clock failed while casting; nothing kept. */
  | {
      readonly ending: 'cast failed'
      readonly failure: CastFailure
    }
  /**
   * The Catalogue failed while the Readout was built: the keep ran all the
   * same, with this outcome.
   */
  | { readonly ending: 'catalogue failed'; readonly keep: KeepOutcome }
  /**
   * An error that is no port's failure. Met while the Readout was built,
   * the keep ran all the same, with `keep`'s outcome, so the error never
   * costs the Consultation; `keep` is absent when the keep itself threw.
   */
  | {
      readonly ending: 'threw'
      readonly error: unknown
      readonly keep?: KeepOutcome
    }
  /**
   * The Viewer failed as it was drawn: `keep` is the last keep's outcome,
   * once a keep already running has settled.
   */
  | { readonly ending: 'screen failed'; readonly keep?: KeepOutcome }
