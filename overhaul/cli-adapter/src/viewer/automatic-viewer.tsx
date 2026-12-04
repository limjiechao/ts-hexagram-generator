import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import {
  castingPlaybackSection,
  playbackFollowRow,
} from '#src/readout/casting-playback.js'
import {
  confirmationFor,
  nextState,
  openingState,
  roundCount,
  roundsOf,
  type AutomaticDivisionSteps,
  type AutomaticEnding,
  type AutomaticEvent,
  type AutomaticStage,
} from '#src/viewer/automatic-flow.js'
import {
  CastingViewerShell,
  type CastingDivision,
  type LockedStage,
} from '#src/viewer/casting-viewer-shell.js'
import {
  SettlingSlider,
  settlingSliderSize,
  TypedReveal,
  typedRevealRows,
} from '#src/viewer/playback-boxes.js'
import {
  sliderStepMs,
  timerSafePace,
  type PlaybackPace,
} from '#src/viewer/playback-pace.js'
import {
  automaticViewerTitle,
  keyHints,
  progressLine,
  type EscapeTo,
} from '#src/viewer/viewer-wording.js'

export interface AutomaticViewerProps {
  readonly steps: AutomaticDivisionSteps
  /**
   * Typed input in place of the slider: `--numeric-input`, or forced by
   * `NO_COLOR` or `CI` (ADR-0010).
   */
  readonly typedInput: boolean
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** `--wrap-width`, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * Where `Escape` goes where it would end the Viewer: `quit` when not
   * given, `Home` when Home opened it (CLI manual, section 6.1).
   */
  readonly escapeTo?: EscapeTo
  readonly pace: PlaybackPace
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The Viewer removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: AutomaticEnding) => void
  /** Called once the screen's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /** Called each time a playback box's key handler is bound, once a Round. */
  readonly onRoundReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
}

/**
 * `hexagram-random`'s Viewer (CLI manual, section 6.3): it opens with an
 * empty Query box; on a Query it casts, then plays the Casting back on the
 * locked Casting tab, Round by Round, with the settling slider or the typed
 * reveal, `Space` showing the rest at once; then it builds the Readout,
 * keeps the Consultation, and unlocks the tabs on the Readout, the footer
 * naming the file it was kept in. A failed keep leaves the Readout shown
 * with the failure, `r` retrying; quitting then asks to discard it. Its
 * states are `automatic-flow.ts`'s; the casting Viewers' shell runs the
 * Query, the Readout, the keep and the confirmations, and this the cast and
 * the timers of the playback.
 *
 * Should drawing it throw, it ends with `screen failed`, so the run can
 * take it down: a keep already running completes first, and the ending
 * carries the last keep's outcome; a keep owed but not yet started is not
 * run.
 */
export function AutomaticViewer(props: AutomaticViewerProps): ReactElement {
  return (
    <CastingViewerShell
      steps={props.steps}
      division={automaticDivision(props)}
      colour={props.colour}
      wrapWidth={props.wrapWidth}
      escapeTo={props.escapeTo}
      signals={props.signals}
      onEnd={props.onEnd}
      onReady={props.onReady}
      onConfirmationReady={props.onConfirmationReady}
    />
  )
}

/** The Casting played back, as Automatic Division's stage. */
type PlaybackStage = Extract<AutomaticStage, { readonly stage: 'playback' }>

/** What Automatic Division supplies the shell: the cast and the playback. */
function automaticDivision(
  props: AutomaticViewerProps,
): CastingDivision<PlaybackStage, AutomaticEvent> {
  const { steps, typedInput, colour } = props
  const pace = timerSafePace(props.pace)
  return {
    title: automaticViewerTitle,
    opening: openingState,
    next: nextState,
    confirmationFor,
    split: (stage) =>
      stage.stage === 'playback' ? { own: stage } : { shell: stage },
    begin: (query, { send, end }) => {
      // The draw and the one Clock read happen here, at the Query's Enter,
      // never before.
      try {
        const cast = steps.cast(query)
        if (cast.outcome === 'failed')
          end({ ending: 'cast failed', failure: cast.failure })
        else send({ event: 'cast', consultation: cast.consultation })
      } catch (error) {
        end({ ending: 'threw', error })
      }
    },
    queryOf: (stage) => stage.consultation.query,
    casting: (stage, palette) => {
      const roundsShown = roundsShownBy(stage)
      return {
        text: castingPlaybackSection(
          stage.stage === 'query' ? undefined : stage.consultation.casting,
          roundsShown,
          palette,
        ),
        follow: playbackFollowRow(roundsShown),
      }
    },
    footer: (stage) => ({
      keyHints: typedInput ? keyHints.typed : keyHints.slider,
      bottomLine: progressLine(stage.roundsShown),
    }),
    holdsKeys: () => false,
    roundBox: (stage, { innerColumns, asking, controls }) => {
      const round = roundsOf(stage.consultation)[stage.roundsShown]
      if (round === undefined) return
      const key = String(stage.roundsShown)
      const onShown = (): void => {
        controls.send({ event: 'round shown' })
      }
      const onSkip = (): void => {
        controls.send({ event: 'skipped' })
      }
      const size = typedInput
        ? { rows: typedRevealRows, columns: innerColumns }
        : settlingSliderSize(round)
      return {
        key,
        rows: size.rows,
        columns: size.columns,
        render: (columnsInside, pan) =>
          typedInput ? (
            <TypedReveal
              key={key}
              round={round}
              revealMs={pace.castRevealMs}
              innerColumns={columnsInside}
              active={!asking}
              onShown={onShown}
              onSkip={onSkip}
              onReady={props.onRoundReady}
            />
          ) : (
            <SettlingSlider
              key={key}
              round={round}
              stepMs={sliderStepMs(
                pace.sliderSweepMs,
                round.validPicks.max - round.validPicks.min + 1,
              )}
              bounceMs={pace.castBounceMs}
              settledHoldMs={pace.settledHoldMs}
              innerColumns={columnsInside}
              pan={pan}
              colour={colour}
              active={!asking}
              onShown={onShown}
              onSkip={onSkip}
              onReady={props.onRoundReady}
            />
          ),
      }
    },
  }
}

/** The Rounds the Casting tab shows filled. */
function roundsShownBy(stage: LockedStage<PlaybackStage>): number {
  if (stage.stage === 'query') return 0
  if (stage.stage === 'playback') return stage.roundsShown
  return roundCount
}
