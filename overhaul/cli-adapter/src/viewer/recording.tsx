import type { UtcOffset } from '@hexagram/consultation-journal/divined-at'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type { QuitBy } from '#src/viewer/automatic-flow.js'
import { DrawingBoundary } from '#src/viewer/casting-viewer-shell.js'
import type { JournalEnding } from '#src/viewer/journal-flow.js'
import {
  discardRecordedToHome,
  discardRecordToHome,
  recordKeyHintsToHome,
} from '#src/viewer/journal-wording.js'
import {
  KeepingScreen,
  RecordedReadout,
  RecordScreen,
  recordScreensWording,
  runRecordStep,
  type RecordScreensWording,
} from '#src/viewer/record-screens.js'
import {
  nextRecordStage,
  openingRecord,
  type RecordConfirming,
  type RecordEvent,
  type RecordStage,
  type RecordSteps,
} from '#src/viewer/record-stages.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  keyHints,
  keyHintsEscapingTo,
  type EscapeTo,
} from '#src/viewer/viewer-wording.js'

export interface RecordingProps {
  /** The Clock's UTC offset, which the form opens holding, read by the run. */
  readonly offset: UtcOffset
  readonly steps: RecordSteps
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** The Readout's wrap width, 120, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * Where `Escape` goes as it ends the screens, as their key lines and the
   * confirmations it opens say: `Home` when Home opened them; when not
   * given, the wording of the form the Journal reaches by `r` (CLI manual,
   * section 6.8).
   */
  readonly escapeTo?: EscapeTo
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The screens remove their listener as they
   * end.
   */
  readonly signals: CommandSignals
  /** Called once, with how they ended; the run then closes the screen. */
  readonly onEnd: (ending: JournalEnding) => void
  /** Called once the form's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /** Called each time the Readout has its key handler bound (ADR-0012). */
  readonly onScreenReady?: () => void
  /** Called each time a confirmation's key handler is bound (ADR-0012). */
  readonly onConfirmationReady?: () => void
  /**
   * Called when `Y` confirms `discardRecorded`: the Recorded Consultation
   * whose keep failed is thrown away, so the run owes no Journal line for
   * it.
   */
  readonly onRecordDiscarded: () => void
}

/**
 * Record a Consultation on its own, as Home opens it (CLI manual,
 * sections 6.2 and 6.8): `record-stages.ts`'s stages drawn by
 * `record-screens.tsx`, with nothing behind the form. Where
 * `hexagram-history` goes back to its list, these screens end instead,
 * quit by `Escape`, or by `Ctrl+C` or a `SIGINT`, `interrupt`, the key
 * that opened a confirmation the user accepted. Quitting is held while
 * the Readout is built or kept, so a write is never cut short.
 *
 * They are not a Viewer: no casting runs here (CONTEXT.md, Viewer).
 * Should drawing them throw, they end with `screen failed`, a keep
 * already running completing first; a keep not yet started is not run.
 */
export function Recording(props: RecordingProps): ReactElement {
  const ended = useRef(false)
  const onEnd = useLatest(props.onEnd)
  const end = useCallback(
    (ending: JournalEnding): void => {
      if (ended.current) return
      ended.current = true
      onEnd.current(ending)
    },
    [onEnd],
  )
  // Set once the boundary has caught a throw: from then on no keep starts,
  // and the drawn screens' own endings, gone with them, are not heard.
  const crashed = useRef(false)
  const bodyEnded = useCallback(
    (ending: JournalEnding): void => {
      if (!crashed.current) end(ending)
    },
    [end],
  )
  // The keep running, if any, which outlives the drawn screens should
  // they throw: a write is never cut short.
  const writing = useRef<Promise<unknown>>(Promise.resolve())
  const { steps } = props
  const watched = useMemo(
    (): RecordSteps => ({
      ...steps,
      record: (entry) => {
        if (crashed.current)
          return Promise.reject(
            new Error('the screens failed as they were drawn; no keep starts'),
          )
        const keeping = steps.record(entry)
        writing.current = keeping
        return keeping
      },
    }),
    [steps],
  )
  const drawingFailed = useCallback((): void => {
    crashed.current = true
    const endFailed = (): void => {
      end({ ending: 'screen failed' })
    }
    writing.current.then(endFailed, endFailed)
  }, [end])
  return (
    <DrawingBoundary onFailed={drawingFailed}>
      <RecordingBody {...props} steps={watched} onEnd={bodyEnded} />
    </DrawingBoundary>
  )
}

interface RecordingState {
  readonly stage: RecordStage
  readonly confirming: RecordConfirming
}

/** The stages in which quitting is held: a step is running. */
const heldStages: ReadonlySet<RecordStage['stage']> = new Set([
  'building',
  'keeping',
])

/** The screens as drawn, inside their boundary. */
function RecordingBody(props: RecordingProps): ReactElement {
  const { colour, signals } = props
  const [opening] = useState(
    (): RecordingState => ({
      stage: openingRecord(props.offset),
      confirming: 'none',
    }),
  )
  const [state, setState] = useState(opening)
  // The state as of the last event, read at once by the next, so keys read
  // together each meet the state the one before left.
  const stateRef = useRef(opening)
  const [ended, setEnded] = useState(false)
  const endedRef = useRef(false)
  const onEnd = useLatest(props.onEnd)
  const latestSteps = useLatest(props.steps)
  // The key that opened the confirmation now asked, which a confirmed quit
  // names: read at once by `confirm`, and drawn, since the box says where
  // `Y` goes by the key that opened it.
  const askedBy = useRef<QuitBy>('escape')
  const [openedBy, setOpenedBy] = useState<QuitBy>('escape')

  const end = useCallback(
    (ending: JournalEnding): void => {
      if (endedRef.current) return
      endedRef.current = true
      setEnded(true)
      onEnd.current(ending)
    },
    [onEnd],
  )
  // Leaving the form or the Readout, which `hexagram-history` does by
  // going back to its list, ends these screens, quit by `Escape`.
  const send = useCallback(
    (event: RecordEvent): void => {
      if (endedRef.current) return
      const { stage, confirming } = stateRef.current
      const move = nextRecordStage(stage, confirming, event)
      if (!('stage' in move)) {
        end({ ending: 'quit', by: 'escape' })
        return
      }
      if (move.stage === stage && move.confirming === confirming) return
      if (move.confirming !== 'none' && confirming === 'none') {
        askedBy.current = event.event === 'quit asked' ? 'interrupt' : 'escape'
        setOpenedBy(askedBy.current)
      }
      stateRef.current = move
      setState(move)
    },
    [end],
  )
  // `Ctrl+C` asks first where quitting would lose something, a form with
  // an edit or a Readout whose keep failed, and quits at once elsewhere;
  // it does nothing under a confirmation, and is held while a step runs.
  const interrupt = useCallback((): void => {
    const { stage, confirming } = stateRef.current
    if (confirming !== 'none' || heldStages.has(stage.stage)) return
    const move = nextRecordStage(stage, confirming, { event: 'quit asked' })
    if ('stage' in move && move.confirming !== 'none')
      send({ event: 'quit asked' })
    else end({ ending: 'quit', by: 'interrupt' })
  }, [end, send])
  const { onRecordDiscarded } = props
  // `Y` on a confirmation: asked by `Escape`, it leaves, and asked by
  // `Ctrl+C`, it quits; either way these screens end.
  const confirm = useCallback((): void => {
    const { stage, confirming } = stateRef.current
    if (confirming === 'none') return
    if (stage.stage === 'recorded') onRecordDiscarded()
    end({ ending: 'quit', by: askedBy.current })
  }, [end, onRecordDiscarded])
  const cancel = useCallback((): void => {
    send({ event: 'cancelled' })
  }, [send])

  // A SIGINT from outside the terminal's keys quits as Ctrl+C does; the
  // listener goes as the screens end.
  useEffect(() => {
    if (ended) return
    signals.on('SIGINT', interrupt)
    return () => {
      signals.off('SIGINT', interrupt)
    }
  }, [signals, interrupt, ended])

  // The step each stage asks for, run once as the stage is entered.
  const { stage, confirming } = state
  useEffect(() => {
    runRecordStep(stage, latestSteps.current, { send, end }).catch(
      (error: unknown) => {
        end({ ending: 'threw', error })
      },
    )
  }, [stage, latestSteps, send, end])

  const asking = confirming !== 'none'
  const wording = recordingWording(props.escapeTo, openedBy)
  if (stage.stage === 'recording')
    return (
      <RecordScreen
        stage={stage}
        asking={asking}
        colour={colour}
        active={!ended}
        onEdit={(edit) => {
          send({ event: 'form edited', edit })
        }}
        onEnter={() => {
          send({ event: 'record entered' })
        }}
        onBack={() => {
          send({ event: 'back' })
        }}
        onQuit={interrupt}
        onConfirm={confirm}
        onCancel={cancel}
        onReady={props.onReady}
        onConfirmationReady={props.onConfirmationReady}
        wording={wording}
      />
    )
  if (stage.stage === 'building' || stage.sections === undefined)
    return <KeepingScreen colour={colour} />
  return (
    <RecordedReadout
      stage={stage}
      asking={asking}
      colour={colour}
      wrapWidth={props.wrapWidth}
      active={!ended}
      onBack={() => {
        send({ event: 'back' })
      }}
      onRetry={() => {
        send({ event: 'retry asked' })
      }}
      onQuit={interrupt}
      onConfirm={confirm}
      onCancel={cancel}
      onReady={props.onScreenReady}
      onConfirmationReady={props.onConfirmationReady}
      wording={wording}
    />
  )
}

/**
 * From Home, `Esc` named as Home, the kept Readout's line the casting
 * Viewers' as Home opens them, and each box as the key that opened it
 * says (CLI manual, section 6.1); otherwise the Journal's form's.
 */
function recordingWording(
  escapeTo: EscapeTo | undefined,
  openedBy: QuitBy,
): RecordScreensWording {
  if (escapeTo !== 'Home') return recordScreensWording
  const byEscape = openedBy === 'escape'
  return {
    form: recordKeyHintsToHome,
    kept: keyHintsEscapingTo(keyHints.readout, 'Home'),
    discardRecord: byEscape
      ? discardRecordToHome
      : recordScreensWording.discardRecord,
    discardRecorded: byEscape
      ? discardRecordedToHome
      : recordScreensWording.discardRecorded,
  }
}
