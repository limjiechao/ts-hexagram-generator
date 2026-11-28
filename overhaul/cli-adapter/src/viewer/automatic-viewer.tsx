import { isQuery } from '@hexagram/consultation-journal/query'
import { Box, Text, useInput, useWindowSize } from 'ink'
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import {
  castingPlaybackSection,
  playbackFollowRow,
} from '#src/readout/casting-playback.js'
import { paletteFor } from '#src/readout/palette.js'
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
  type AutomaticState,
  type Confirming,
  type KeepOutcome,
} from '#src/viewer/automatic-flow.js'
import { Confirmation, confirmationRows } from '#src/viewer/confirmation.js'
import {
  QueryBox,
  queryBoxRows,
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
import type { ScreenSections } from '#src/viewer/readout-screen-model.js'
import { ReadoutScreen, type BelowTabsBox } from '#src/viewer/readout-screen.js'
import { rowsOf } from '#src/viewer/terminal-text.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  abandonCasting,
  automaticViewerTitle,
  blankQueryLine,
  consultationKeptLine,
  discardConsultation,
  keepFailedLine,
  keepingLine,
  keyHints,
  leaveQuery,
  progressLine,
  queryHint,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

export interface AutomaticViewerProps {
  readonly steps: AutomaticDivisionSteps
  /**
   * Typed input in place of the slider: `--numeric-input`, or forced by
   * `NO_COLOR` or `CI` (ADR-0010, ADR-0044).
   */
  readonly typedInput: boolean
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** `--wrap-width`, capped to the terminal's width. */
  readonly wrapWidth: number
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
 * states are `automatic-flow.ts`'s; it runs the steps the state asks for,
 * and the timers of the playback.
 *
 * Should drawing it throw, it ends with `threw`, so the run can take it
 * down: a keep already running completes first, and the ending carries
 * the last keep's outcome; a keep owed but not yet started is not run.
 */
export function AutomaticViewer(props: AutomaticViewerProps): ReactElement {
  const ended = useRef(false)
  const onEnd = useLatest(props.onEnd)
  const end = useCallback(
    (ending: AutomaticEnding): void => {
      if (ended.current) return
      ended.current = true
      onEnd.current(ending)
    },
    [onEnd],
  )
  // Set once the boundary has caught a throw: from then on no keep starts,
  // and the drawn Viewer's own endings, gone with it, are not heard.
  const crashed = useRef(false)
  const bodyEnded = useCallback(
    (ending: AutomaticEnding): void => {
      if (!crashed.current) end(ending)
    },
    [end],
  )
  // The keep running, if any, and the last one's outcome, which outlive
  // the drawn Viewer should it throw.
  const keeps = useRef<{
    running: Promise<unknown> | undefined
    last: KeepOutcome | undefined
  }>({ running: undefined, last: undefined })
  const { steps } = props
  const watched = useMemo(
    (): AutomaticDivisionSteps => ({
      cast: (query) => steps.cast(query),
      readout: (consultation) => steps.readout(consultation),
      keep: (consultation) => {
        if (crashed.current)
          return Promise.reject(
            new Error('the Viewer failed as it was drawn; no keep starts'),
          )
        const keeping = steps.keep(consultation).then((outcome) => {
          keeps.current.last = outcome
          return outcome
        })
        keeps.current.running = keeping
        return keeping
      },
    }),
    [steps],
  )
  const drawingThrew = useCallback(
    (error: unknown): void => {
      crashed.current = true
      const endWithKeep = (): void => {
        const keep = keeps.current.last
        end(
          keep === undefined
            ? { ending: 'threw', error }
            : { ending: 'threw', error, keep },
        )
      }
      // Whether the keep settles or rejects, the drawing's error is the one
      // to end with.
      Promise.resolve(keeps.current.running).then(endWithKeep, endWithKeep)
    },
    [end],
  )
  return (
    <DrawingBoundary onError={drawingThrew}>
      <ViewerBody {...props} steps={watched} onEnd={bodyEnded} />
    </DrawingBoundary>
  )
}

/**
 * Catches an error thrown while the Viewer is drawn, or by its effects,
 * draws nothing after it, and hands the error on.
 */
class DrawingBoundary extends Component<
  { readonly onError: (error: unknown) => void; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true }
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError(error)
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children
  }
}

/** The Viewer as drawn, inside its boundary. */
function ViewerBody(props: AutomaticViewerProps): ReactElement {
  const { steps, typedInput, colour } = props
  const pace = timerSafePace(props.pace)
  const { columns } = useWindowSize()
  // The Query slot and the box below the tabs get the screen's columns less
  // its padding and scrollbar, as the screen gives its tabs.
  const innerColumns = Math.max(1, columns - 3)
  const palette = paletteFor(colour)

  const [state, setState] = useState(openingState)
  // The state as of the last event, read at once by the next: two keys in
  // one read, or a key and the confirmation's, each meet the state the one
  // before left.
  const stateRef = useRef(openingState)
  const ended = useRef(false)
  // Read through refs, so a new `onEnd` or `steps` from the run never
  // starts a stage's steps again: a keep runs once.
  const onEnd = useLatest(props.onEnd)
  const latestSteps = useLatest(steps)

  const end = useCallback(
    (ending: AutomaticEnding): void => {
      if (ended.current) return
      ended.current = true
      onEnd.current(ending)
    },
    [onEnd],
  )
  const send = useCallback((event: AutomaticEvent): AutomaticState => {
    if (ended.current) return stateRef.current
    const after = nextState(stateRef.current, event)
    stateRef.current = after
    setState(after)
    return after
  }, [])

  const onEnter = (): void => {
    const after = send({ event: 'query entered' })
    if (after.confirming !== 'none' || after.stage.stage !== 'query') return
    // The draw and the one Clock read happen here, at the Query's Enter,
    // never before.
    const query = after.stage.draft
    if (!isQuery(query)) return
    try {
      const cast = steps.cast(query)
      if (cast.outcome === 'failed')
        end({ ending: 'cast failed', failure: cast.failure })
      else send({ event: 'cast', consultation: cast.consultation })
    } catch (error) {
      end({ ending: 'threw', error })
    }
  }

  const quit = useCallback((): void => {
    const { stage, confirming } = stateRef.current
    if (confirming !== 'none' || ended.current) return
    const asked = confirmationFor(stage)
    if (asked === 'held') return
    if (asked !== 'nothing') {
      send({ event: 'quit asked' })
      return
    }
    end(
      stage.stage === 'kept'
        ? { ending: 'quit once kept', file: stage.file }
        : { ending: 'quit' },
    )
  }, [end, send])

  const confirm = (): void => {
    const { confirming } = stateRef.current
    if (confirming === 'none') return
    send({ event: 'confirmed' })
    end(endingConfirmed[confirming])
  }

  // A SIGINT from outside the terminal's keys asks to quit as Ctrl+C does.
  const { signals } = props
  useEffect(() => {
    signals.on('SIGINT', quit)
    return () => {
      signals.off('SIGINT', quit)
    }
  }, [signals, quit])

  // The steps each stage asks for, run once as the stage is entered.
  const { stage, confirming } = state
  useEffect(() => {
    if (stage.stage === 'building') {
      const { consultation } = stage
      const buildThenKeep = async (): Promise<void> => {
        let readout: Awaited<ReturnType<AutomaticDivisionSteps['readout']>>
        try {
          readout = await latestSteps.current.readout(consultation)
        } catch (error) {
          // An error that is no port's failure never costs the
          // Consultation: it is kept first, then the Viewer ends with the
          // error.
          let keep: KeepOutcome | undefined
          try {
            keep = await latestSteps.current.keep(consultation)
          } catch {
            // The keep threw too: the first error is the one to end with.
          }
          end(
            keep === undefined
              ? { ending: 'threw', error }
              : { ending: 'threw', error, keep },
          )
          return
        }
        if (readout.outcome === 'built') {
          send({ event: 'readout built', sections: readout.sections })
          return
        }
        // Without the Catalogue there is no Readout to show, but the
        // Consultation is kept all the same, as plain casting keeps it.
        const keep = await latestSteps.current.keep(consultation)
        end({ ending: 'catalogue failed', keep })
      }
      buildThenKeep().catch((error: unknown) => {
        end({ ending: 'threw', error })
      })
    } else if (stage.stage === 'keeping') {
      latestSteps.current
        .keep(stage.consultation)
        .then((keep) => {
          send(
            keep.outcome === 'kept'
              ? { event: 'kept', file: keep.file }
              : { event: 'keep failed' },
          )
        })
        .catch((error: unknown) => {
          end({ ending: 'threw', error })
        })
    }
  }, [stage, latestSteps, send, end])

  const queryKeys = stage.stage === 'query' && confirming === 'none'
  const retryKey = stage.stage === 'keep failed' && confirming === 'none'
  // While the Query box is open it holds every key from the screen, so
  // typing never scrolls the tabs; quitting is heard here instead.
  useInput(
    (input, key) => {
      if (key.escape || (key.ctrl && input === 'c')) {
        if (queryKeys) quit()
      } else if (retryKey && input === 'r' && !key.ctrl && !key.meta)
        send({ event: 'retried' })
    },
    { isActive: queryKeys || retryKey },
  )

  const unlocked = stage.stage === 'kept' || stage.stage === 'keep failed'
  const draft = queryOf(stage)
  const roundsShown = roundsShownBy(stage)
  const sections: ScreenSections = unlocked
    ? { locked: false, sections: stage.sections }
    : {
        locked: true,
        casting: castingPlaybackSection(
          stage.stage === 'query' ? undefined : stage.consultation.casting,
          roundsShown,
          palette,
        ),
      }

  const queryBox = (columnsInside: number): ReactNode => (
    <QueryBox
      draft={draft}
      // Kept bound while a confirmation is open, its keys then changing
      // nothing in the flow, so it hears the next key the moment the
      // confirmation closes.
      editing={stage.stage === 'query'}
      innerColumns={columnsInside}
      colour={colour}
      onDraft={(edit) => {
        // Applied to the draft the last event left, not this render's.
        const latest = stateRef.current.stage
        if (latest.stage === 'query')
          send({ event: 'query typed', draft: edit(latest.draft) })
      }}
      onEnter={onEnter}
    />
  )
  const queryText = unlocked ? rowsOf(stage.sections.query, innerColumns) : []

  const confirmation =
    confirming === 'none' ? undefined : confirmationWording[confirming]
  const confirmationBox =
    confirmation === undefined ? null : (
      <Confirmation
        wording={confirmation}
        innerColumns={innerColumns}
        colour={colour}
        onConfirm={confirm}
        onCancel={() => {
          send({ event: 'cancelled' })
        }}
        onReady={props.onConfirmationReady}
      />
    )
  const box = belowTabs({
    stage,
    typedInput,
    pace,
    colour,
    innerColumns,
    confirming: confirmationBox,
    confirmationHeight:
      confirmation === undefined
        ? 0
        : confirmationRows(confirmation, innerColumns),
    onShown: () => {
      send({ event: 'round shown' })
    },
    onSkip: () => {
      send({ event: 'skipped' })
    },
    onRoundReady: props.onRoundReady,
  })

  return (
    <ReadoutScreen
      title={automaticViewerTitle}
      query={(columnsInside) =>
        unlocked
          ? queryText.map((row, index) => (
              <Text key={index} wrap="truncate-end">
                {row}
              </Text>
            ))
          : queryBox(columnsInside)
      }
      queryRows={
        unlocked ? queryText.length : queryBoxRows(draft, innerColumns)
      }
      sections={sections}
      dimmed={stage.stage === 'query'}
      wrapWidth={props.wrapWidth}
      colour={colour}
      box={box}
      follow={unlocked ? undefined : playbackFollowRow(roundsShown)}
      footer={footerFor(stage, typedInput)}
      keysHeld={confirming !== 'none' || stage.stage === 'query'}
      onQuit={quit}
      onInterrupt={quit}
      onReady={props.onReady}
    />
  )
}

/** How the Viewer ends once a confirmation is answered yes. */
const endingConfirmed: Readonly<
  Record<Exclude<Confirming, 'none'>, AutomaticEnding>
> = {
  'leave query': { ending: 'quit' },
  'abandon casting': { ending: 'abandoned' },
  'discard consultation': { ending: 'discarded' },
}

const confirmationWording: Readonly<
  Record<Exclude<Confirming, 'none'>, ConfirmationWording>
> = {
  'leave query': leaveQuery,
  'abandon casting': abandonCasting,
  'discard consultation': discardConsultation,
}

/** The Query entered, which the Query box shows until the Readout's does. */
function queryOf(stage: AutomaticStage): string {
  if (stage.stage === 'query') return stage.draft
  if (stage.stage === 'kept') return ''
  return stage.consultation.query
}

/** The Rounds the Casting tab shows filled. */
function roundsShownBy(stage: AutomaticStage): number {
  if (stage.stage === 'query') return 0
  if (stage.stage === 'playback') return stage.roundsShown
  return roundCount
}

/** The footer's key hints and bottom line, by what the Viewer is doing. */
function footerFor(
  stage: AutomaticStage,
  typedInput: boolean,
): { readonly keyHints: string; readonly bottomLine: string } {
  switch (stage.stage) {
    case 'query':
      return {
        keyHints: keyHints.query,
        bottomLine: stage.blankRefused ? blankQueryLine : queryHint,
      }
    case 'playback':
      return {
        keyHints: typedInput ? keyHints.typed : keyHints.slider,
        bottomLine: progressLine(stage.roundsShown),
      }
    case 'building':
    case 'keeping':
      // Quitting is held until the keep settles, so no key is offered.
      return { keyHints: '', bottomLine: keepingLine }
    case 'kept':
      return {
        keyHints: keyHints.readout,
        bottomLine: consultationKeptLine(stage.file, paletteFor(false)),
      }
    case 'keep failed':
      return { keyHints: keyHints.keepFailed, bottomLine: keepFailedLine }
  }
}

/**
 * The box below the tabs: while the Casting plays back, the Round's
 * settling slider or typed reveal; a confirmation when one is open. A
 * confirmation opened during the playback hides the Round's box rather
 * than unmounting it, so the Round goes on from where it stopped once the
 * confirmation closes.
 */
function belowTabs(options: {
  readonly stage: AutomaticStage
  readonly typedInput: boolean
  readonly pace: PlaybackPace
  readonly colour: boolean
  readonly innerColumns: number
  readonly confirming: ReactNode
  readonly confirmationHeight: number
  readonly onShown: () => void
  readonly onSkip: () => void
  readonly onRoundReady: (() => void) | undefined
}): BelowTabsBox | undefined {
  const { stage, innerColumns, confirming, confirmationHeight } = options
  const asking = confirming !== null
  const round =
    stage.stage === 'playback'
      ? roundsOf(stage.consultation)[stage.roundsShown]
      : undefined
  if (stage.stage !== 'playback' || round === undefined)
    return asking
      ? {
          rows: confirmationHeight,
          columns: innerColumns,
          panResetKey: 'confirmation',
          render: () => confirming,
        }
      : undefined
  const { pace, colour } = options
  const key = String(stage.roundsShown)
  const roundBox = (columnsInside: number, pan: number): ReactNode =>
    options.typedInput ? (
      <TypedReveal
        key={key}
        round={round}
        revealMs={pace.castRevealMs}
        innerColumns={columnsInside}
        active={!asking}
        onShown={options.onShown}
        onSkip={options.onSkip}
        onReady={options.onRoundReady}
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
        onShown={options.onShown}
        onSkip={options.onSkip}
        onReady={options.onRoundReady}
      />
    )
  const size = options.typedInput
    ? { rows: typedRevealRows, columns: innerColumns }
    : settlingSliderSize(round)
  return {
    rows: asking ? confirmationHeight : size.rows,
    columns: asking ? innerColumns : size.columns,
    panResetKey: key,
    render: (columnsInside, pan) => (
      <Box flexDirection="column">
        <Box display={asking ? 'none' : 'flex'}>
          {roundBox(columnsInside, pan)}
        </Box>
        {confirming}
      </Box>
    ),
  }
}
