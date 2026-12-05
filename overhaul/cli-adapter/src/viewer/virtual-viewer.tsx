import { Box } from 'ink'
import type { ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import { pickAmong } from '#src/commands/plain-casting.js'
import {
  dividingSection,
  playbackFollowRow,
  roundsCounted,
} from '#src/readout/casting-playback.js'
import {
  CastingViewerShell,
  type CastingDivision,
  type DivisionControls,
} from '#src/viewer/casting-viewer-shell.js'
import {
  SweepingSlider,
  sweepingSliderSize,
  TypedPick,
  typedPickRows,
} from '#src/viewer/playback-boxes.js'
import {
  sliderStepMs,
  timerSafeVirtualPace,
  type VirtualPace,
} from '#src/viewer/playback-pace.js'
import {
  progressLine,
  virtualKeyHints,
  virtualViewerTitle,
  type EscapeTo,
} from '#src/viewer/viewer-wording.js'
import {
  castingShown,
  nextVirtualState,
  openingVirtualState,
  picksTaken,
  roundAwaitedOf,
  virtualConfirmationFor,
  type VirtualDivisionSteps,
  type VirtualEnding,
  type VirtualEvent,
  type VirtualStage,
} from '#src/viewer/virtual-flow.js'

export interface VirtualViewerProps {
  readonly steps: VirtualDivisionSteps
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
  readonly pace: VirtualPace
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The Viewer removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: VirtualEnding) => void
  /** Called once the screen's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time a Round's box has its key handler bound, the slider
   * or the typed Pick box, once a Round (ADR-0012).
   */
  readonly onRoundReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
}

/**
 * `hexagram-interactive`'s Viewer (CLI manual, section 6.4): it opens with
 * an empty Query box, as `hexagram-random`'s; on a Query it begins the
 * Casting, the tabs locked on the Casting tab, and asks for each of the
 * eighteen Divisions in turn: with the sweeping slider, which `Space`
 * stops, its Pick then shown; or with typed input, the typed Pick box,
 * which `Enter` submits, a Pick that is none of the valid Picks refused
 * inline by plain casting's rule. Each Pick taken fills its Round in the
 * Casting tab's ledger and the progress line. After the eighteenth it
 * builds the Cast Consultation, then, as `hexagram-random`'s, the Readout,
 * the keep and the unlock, with the same confirmations, retry and endings.
 * Its states are `virtual-flow.ts`'s.
 *
 * While the typed Pick box is open it holds every key from the screen, as
 * the Query box does, so a digit never moves the tabs; quitting is heard
 * by the Viewer instead. While the slider sweeps, the screen's keys scroll
 * and pan as during Automatic Division's playback.
 *
 * Should drawing it throw, it ends with `screen failed` as
 * `hexagram-random`'s does, a keep already running completing first.
 */
export function VirtualViewer(props: VirtualViewerProps): ReactElement {
  return (
    <CastingViewerShell
      steps={props.steps}
      division={virtualDivision(props)}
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

/** The Rounds counted at a stage: the slider's Pick counts once shown. */
const countedBy = (stage: VirtualStage): number =>
  roundsCounted(picksTaken(stage), stage.stage === 'pick shown')

/** The stages in which the user divides: Virtual Division's own. */
type DividingStage = Extract<
  VirtualStage,
  { readonly stage: 'dividing' | 'pick shown' }
>

type Controls = DivisionControls<DividingStage, VirtualEvent>

/** What Virtual Division supplies the shell: the Divisions. */
function virtualDivision(
  props: VirtualViewerProps,
): CastingDivision<DividingStage, VirtualEvent> {
  const { steps, typedInput, colour } = props
  const pace = timerSafeVirtualPace(props.pace)

  /**
   * Takes a Pick at the Round awaited: divides, and after the eighteenth
   * builds the Cast Consultation, the Clock read then, before the Pick is
   * shown. A failed build ends the Viewer at once, nothing kept. A Pick
   * met while a confirmation is open, or when no Round awaits one, is not
   * taken: no step runs, the build and its Clock read included. Gives
   * whether it was taken.
   */
  const take = (
    pick: number,
    { stage, asking, send, end }: Controls,
  ): boolean => {
    if (asking()) return false
    const awaiting = stage()
    if (awaiting.stage !== 'dividing') return false
    try {
      const divided = steps.divide(awaiting.casting, pick)
      if (divided.outcome === 'next') {
        send({
          event: 'divided',
          pick,
          after: {
            next: 'round',
            casting: divided.casting,
            round: divided.round,
          },
          showPick: !typedInput,
        })
        return true
      }
      const built = steps.build(awaiting.query, divided.casting)
      if (built.outcome === 'failed') {
        end({ ending: 'cast failed', failure: built.failure })
        return true
      }
      send({
        event: 'divided',
        pick,
        after: { next: 'readout', consultation: built.consultation },
        showPick: !typedInput,
      })
    } catch (error) {
      end({ ending: 'threw', error })
    }
    return true
  }

  return {
    title: virtualViewerTitle,
    opening: openingVirtualState,
    next: nextVirtualState,
    confirmationFor: virtualConfirmationFor,
    split: (stage) =>
      stage.stage === 'dividing' || stage.stage === 'pick shown'
        ? { own: stage }
        : { shell: stage },
    begin: (_query, { send, end }) => {
      try {
        const { casting, round } = steps.begin()
        send({ event: 'begun', casting, round })
      } catch (error) {
        end({ ending: 'threw', error })
      }
    },
    queryOf: (stage) => stage.query,
    casting: (stage, palette) => ({
      text: dividingSection(
        'virtual',
        castingShown(stage),
        countedBy(stage),
        palette,
      ),
      follow: playbackFollowRow(countedBy(stage)),
    }),
    footer: (stage) => ({
      keyHints: typedInput ? virtualKeyHints.typed : virtualKeyHints.slider,
      bottomLine: progressLine(countedBy(stage)),
    }),
    holdsKeys: (stage) => typedInput && stage.stage === 'dividing',
    roundBox: (stage, { innerColumns, asking, controls }) => {
      // The Round's box stays one box from its Division to its Pick shown,
      // so the slider never draws again from its start.
      const key = String(countedBy(stage))
      const round =
        stage.stage === 'dividing'
          ? roundAwaitedOf(stage.casting, stage.round)
          : stage.shown
      if (typedInput && stage.stage === 'dividing') {
        return {
          key,
          rows: typedPickRows,
          columns: innerColumns,
          // A refusal takes the blank row above the box, so the box grows
          // upward and its bottom, like the tabs, stays put.
          render: (columnsInside) => (
            <Box marginTop={stage.refused ? 0 : 1}>
              <TypedPick
                key={key}
                round={round}
                typed={stage.typed}
                refused={stage.refused}
                innerColumns={columnsInside}
                colour={colour}
                active={!asking}
                onTyped={(edit) => {
                  // Applied to the Pick the last event left, not this render's.
                  const latest = controls.stage()
                  if (latest.stage === 'dividing')
                    controls.send({
                      event: 'pick typed',
                      typed: edit(latest.typed),
                    })
                }}
                onEnter={() => {
                  const latest = controls.stage()
                  if (latest.stage !== 'dividing') return
                  const pick = pickAmong(latest.typed, latest.round.validPicks)
                  if (pick === undefined)
                    controls.send({ event: 'pick refused' })
                  else take(pick, controls)
                }}
                onReady={props.onRoundReady}
              />
            </Box>
          ),
        }
      }
      if (typedInput) return
      const size = sweepingSliderSize(round)
      return {
        key,
        rows: size.rows,
        columns: size.columns,
        render: (columnsInside, pan) => (
          <SweepingSlider
            key={key}
            round={round}
            stepMs={sliderStepMs(
              pace.sliderSweepMs,
              round.validPicks.max - round.validPicks.min + 1,
            )}
            pick={stage.stage === 'pick shown' ? stage.shown.pick : undefined}
            pickShownMs={pace.pickShownMs}
            innerColumns={columnsInside}
            pan={pan}
            colour={colour}
            active={!asking}
            onPick={(pick) => take(pick, controls)}
            onShown={() => {
              controls.send({ event: 'pick shown' })
            }}
            onReady={props.onRoundReady}
          />
        ),
      }
    },
  }
}
