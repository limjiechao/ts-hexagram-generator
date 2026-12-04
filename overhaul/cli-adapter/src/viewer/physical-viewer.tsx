import type { Casting } from '@hexagram/oracle/casting'
import type { LinePosition } from '@hexagram/oracle/line-position'
import { lineValueOf } from '@hexagram/oracle/line-value'
import type { Round } from '@hexagram/oracle/round'
import { Box, Text, useWindowSize } from 'ink'
import { useEffect, type ReactElement } from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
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
import { lineRetraction } from '#src/viewer/line-retraction.js'
import {
  castingShown,
  nextPhysicalState,
  openingPhysicalState,
  physicalConfirmationFor,
  picksTaken,
  transcriptionOf,
  type PhysicalDivisionSteps,
  type PhysicalEnding,
  type PhysicalEvent,
  type PhysicalStage,
  type RoundTranscribed,
  type TranscriptionDraft,
} from '#src/viewer/physical-flow.js'
import {
  timerSafePhysicalPace,
  type PhysicalPace,
} from '#src/viewer/playback-pace.js'
import {
  countedStalks,
  PhysicalHelp,
  TranscriptionForm,
  transcriptionFormSize,
  type TranscriptionFormProps,
} from '#src/viewer/transcription-form.js'
import { transcriptionMinimumRows } from '#src/viewer/transcription-rows.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  physicalKeyHints,
  physicalViewerTitle,
  progressLine,
  tooShortNotice,
  type EscapeTo,
  type StripState,
} from '#src/viewer/viewer-wording.js'
import { roundAwaitedOf } from '#src/viewer/virtual-flow.js'

export interface PhysicalViewerProps {
  readonly steps: PhysicalDivisionSteps
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** `--wrap-width`, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * Where `Escape` goes where it would end the Viewer: `quit` when not
   * given, `Home` when Home opened it (CLI manual, section 6.1).
   */
  readonly escapeTo?: EscapeTo
  readonly pace: PhysicalPace
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The Viewer removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: PhysicalEnding) => void
  /** Called once the screen's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time the form has its key handler bound, once for each
   * Round awaited (ADR-0012).
   */
  readonly onRoundReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
  /**
   * Called each time the help overlay has its key handler bound, once for
   * each time it opens (ADR-0012).
   */
  readonly onHelpReady?: () => void
}

/**
 * `hexagram-manual`'s Viewer (CLI manual, section 6.5), over the casting
 * Viewers' shared shell: it opens with an empty Query box; on a Query it
 * begins the Casting, the tabs locked on the Casting tab, and asks for
 * each of the eighteen Transcriptions in turn in the Transcription form.
 * Each Round committed fills its Round in the ledger and the progress
 * line, and is shown resolved for `pace.revealMs` or until `Enter`. After
 * the eighteenth it builds the Cast Consultation, then, as
 * `hexagram-random`'s, the Readout, the keep and the unlock, with the same
 * confirmations, retry and endings. Its states are `physical-flow.ts`'s.
 *
 * `Ctrl+R` retracts a Line by `lineRetraction`'s window, and `?` opens the
 * help overlay in the form's place, a resolved Round's wait stopping while
 * it is open. While the terminal is under `transcriptionMinimumRows`
 * during a Casting, `tooShortNotice` replaces the form, which then hears
 * no key, and nothing transcribed is lost.
 *
 * Should drawing it throw, it ends with `screen failed` as
 * `hexagram-random`'s does, a keep already running completing first.
 */
export function PhysicalViewer(props: PhysicalViewerProps): ReactElement {
  // Read here, so a resize builds the Division again and the shell draws
  // the notice, or the form again, at once.
  const { rows } = useWindowSize()
  return (
    <CastingViewerShell
      steps={props.steps}
      division={physicalDivision(props, rows)}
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

/**
 * The Rounds counted at a stage: a committed Round counts once it has been
 * shown resolved.
 */
const countedBy = (stage: PhysicalStage): number =>
  roundsCounted(picksTaken(stage), stage.stage === 'round resolved')

/** The stages in which the user transcribes: Physical Division's own. */
type TranscribingStage = Extract<
  PhysicalStage,
  { readonly stage: 'transcribing' | 'round resolved' }
>

type Controls = DivisionControls<TranscribingStage, PhysicalEvent>

/** What Physical Division supplies the shell: the Transcriptions. */
function physicalDivision(
  props: PhysicalViewerProps,
  rows: number,
): CastingDivision<TranscribingStage, PhysicalEvent> {
  const { steps, colour } = props
  const pace = timerSafePhysicalPace(props.pace)
  const tooShort = rows < transcriptionMinimumRows
  // While the notice shows, neither the form nor the help overlay is drawn.
  const helpOver = (stage: TranscribingStage): boolean =>
    !tooShort && helpShown(stage)

  /**
   * `Enter`, read against the stage the last event left, not a render's:
   * at a Round awaited, the Transcription is checked and, when every
   * check passes, its Round committed, the eighteenth building the Cast
   * Consultation first, the Clock read then, before the Round is shown
   * resolved; a failed build ends the Viewer at once, nothing kept. At a
   * resolved Round, it goes on. While a confirmation is open, or opening,
   * no step runs, the build and its Clock read included.
   */
  const enter = ({ stage, asking, send, end }: Controls): void => {
    if (asking()) return
    const latest = stage()
    if (latest.stage === 'round resolved') {
      send({ event: 'round shown' })
      return
    }
    if (latest.stage !== 'transcribing') return
    try {
      const checked = steps.transcribe(
        latest.casting,
        transcriptionOf(latest.draft),
      )
      // The strip already names the check that failed.
      if (checked.outcome === 'refused') return
      if (checked.outcome === 'next') {
        send({
          event: 'transcribed',
          taken: checked.taken,
          after: {
            next: 'round',
            casting: checked.casting,
            round: checked.round,
          },
        })
        return
      }
      const built = steps.build(latest.query, checked.casting)
      if (built.outcome === 'failed') {
        end({ ending: 'cast failed', failure: built.failure })
        return
      }
      send({
        event: 'transcribed',
        taken: checked.taken,
        after: { next: 'readout', consultation: built.consultation },
      })
    } catch (error) {
      end({ ending: 'threw', error })
    }
  }

  /**
   * `Ctrl+R`, read against the stage the last event left: retracts the
   * Line `lineRetraction`'s window gives, if any, silently. Nothing is
   * retracted while a confirmation is open or opening, while a resolved
   * Round is shown, or while the help overlay is open.
   */
  const retract = ({ stage, asking, send, end }: Controls): void => {
    if (asking()) return
    const latest = stage()
    if (latest.stage !== 'transcribing' || latest.helpOpen) return
    const retraction = lineRetraction(latest.casting, latest.lineJustCompleted)
    if (retraction === undefined) return
    try {
      send({
        event: 'line retracted',
        line: retraction.line,
        casting: retraction.casting,
        round: steps.roundAwaited(retraction.casting),
      })
    } catch (error) {
      end({ ending: 'threw', error })
    }
  }

  return {
    title: physicalViewerTitle,
    opening: openingPhysicalState,
    next: nextPhysicalState,
    confirmationFor: physicalConfirmationFor,
    split: (stage) =>
      stage.stage === 'transcribing' || stage.stage === 'round resolved'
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
        'physical',
        castingShown(stage),
        countedBy(stage),
        palette,
      ),
      follow: playbackFollowRow(countedBy(stage)),
    }),
    footer: (stage) => ({
      keyHints: tooShort ? physicalKeyHints.tooShort : keyHintsFor(stage),
      bottomLine: progressLine(countedBy(stage)),
    }),
    // The form takes only digits, the count keys and Enter, which the
    // locked screen leaves alone, so the screen keeps scrolling, panning
    // and quitting. The help overlay holds every key, quitting heard by
    // the shell, and Escape closes it.
    holdsKeys: (stage) => helpOver(stage),
    escape: (stage) =>
      helpOver(stage) ? { event: 'help', open: false } : undefined,
    roundBox: (stage, { innerColumns, asking, controls }) => {
      // The Round's form stays one form from its Transcription to its
      // resolved showing, so it never draws again from its start.
      const key = String(countedBy(stage))
      const shown = shownOf(stage)
      // A resolved Round's wait is drawn first in each box, the same
      // element whatever follows it, so it runs on under the notice.
      const reveal =
        stage.stage === 'round resolved' ? (
          <RevealWait
            key={`${key} wait`}
            active={!asking && !helpShown(stage)}
            revealMs={pace.revealMs}
            onShown={() => {
              controls.send({ event: 'round shown' })
            }}
          />
        ) : null
      if (tooShort) {
        const notice = tooShortNotice(rows)
        return {
          key,
          rows: notice.length + 2,
          columns: innerColumns,
          render: (columnsInside) => (
            <>
              {reveal}
              <ShortNotice
                lines={notice}
                innerColumns={columnsInside}
                colour={colour}
              />
            </>
          ),
        }
      }
      if (helpShown(stage))
        return {
          key,
          rows: transcriptionFormSize.rows,
          columns: transcriptionFormSize.columns,
          render: (columnsInside) => (
            <>
              {reveal}
              <PhysicalHelp
                innerColumns={columnsInside}
                colour={colour}
                active={!asking}
                onClose={() => {
                  controls.send({ event: 'help', open: false })
                }}
                onReady={props.onHelpReady}
              />
            </>
          ),
        }
      return {
        key,
        rows: transcriptionFormSize.rows,
        columns: transcriptionFormSize.columns,
        render: (columnsInside, pan) => (
          <>
            {reveal}
            <RoundForm
              key={key}
              {...shown}
              check={() =>
                stage.stage === 'round resolved'
                  ? resolvedStrip(stage)
                  : stripOf(
                      steps.transcribe(
                        stage.casting,
                        transcriptionOf(stage.draft),
                      ),
                      stage.draft,
                      shown.round,
                    )
              }
              onThrew={(error) => {
                controls.end({ ending: 'threw', error })
              }}
              innerColumns={columnsInside}
              pan={pan}
              revealMs={props.pace.revealMs}
              colour={colour}
              active={!asking}
              onTyped={(edit) => {
                // Applied to the count the last event left, not this render's.
                const latest = controls.stage()
                if (latest.stage === 'transcribing')
                  controls.send({
                    event: 'count typed',
                    typed: edit(latest.draft.counts[latest.draft.focus]),
                  })
              }}
              onMoved={(by) => {
                controls.send({ event: 'count moved', by })
              }}
              onEnter={() => {
                enter(controls)
              }}
              onRetract={() => {
                retract(controls)
              }}
              onHelp={() => {
                controls.send({ event: 'help', open: true })
              }}
              onReady={props.onRoundReady}
            />
          </>
        ),
      }
    },
  }
}

/** Whether the help overlay is open in the form's place. */
const helpShown = (stage: TranscribingStage): boolean => stage.helpOpen === true

/**
 * The footer's key hints: `Ctrl+R` offered only while `lineRetraction`'s
 * window gives a Line, never while a resolved Round is shown.
 */
function keyHintsFor(stage: TranscribingStage): string {
  if (stage.stage === 'round resolved') return physicalKeyHints.resolved
  return lineRetraction(stage.casting, stage.lineJustCompleted) === undefined
    ? physicalKeyHints.transcribing
    : physicalKeyHints.retractable
}

/** What the form shows of a stage: its Round and its counts. */
function shownOf(stage: TranscribingStage): {
  readonly round: RoundTranscribed
  readonly draft: TranscriptionDraft
  readonly resolved: boolean
} {
  if (stage.stage === 'round resolved') {
    const { resolved } = stage
    return { round: resolved, draft: resolved.draft, resolved: true }
  }
  const { line, round, stalks } = roundAwaitedOf(stage.casting, stage.round)
  return { round: { line, round, stalks }, draft: stage.draft, resolved: false }
}

/**
 * The resolved Round's strip: its Pick, and the next Round's stalks or,
 * after a Line's third Round, the Line Value it gives.
 */
function resolvedStrip(
  stage: Extract<PhysicalStage, { readonly stage: 'round resolved' }>,
): StripState {
  const { resolved, after } = stage
  if (after.next === 'round' && resolved.round !== 3)
    return {
      strip: 'resolved',
      pick: resolved.taken.pick,
      next: { stalks: after.round.stalks },
    }
  const casting =
    after.next === 'round' ? after.casting : after.consultation.casting
  return {
    strip: 'resolved',
    pick: resolved.taken.pick,
    next: { lineValue: lineValueOf(lineOf(casting, resolved.line)) },
  }
}

/**
 * What the strip names of `transcribe`'s outcome on the draft: the first
 * failing check, with what it names, or every check passing.
 */
function stripOf(
  checked: ReturnType<PhysicalDivisionSteps['transcribe']>,
  draft: TranscriptionDraft,
  round: RoundTranscribed,
): StripState {
  if (checked.outcome !== 'refused') return { strip: 'passes' }
  const counts = transcriptionOf(draft)
  switch (checked.rule) {
    case 'complete':
      return { strip: 'complete' }
    case 'remainders':
      return {
        strip: 'remainders',
        left: outsideRemainders(counts.remainderLeft),
        right: outsideRemainders(counts.remainderRight),
      }
    case 'set-aside':
      return {
        strip: 'set-aside',
        remainderLeft: counts.remainderLeft ?? 0,
        remainderRight: counts.remainderRight ?? 0,
        firstRound: round.round === 1,
      }
    case 'conservation':
      return {
        strip: 'conservation',
        counted: countedStalks(draft),
        stalks: round.stalks,
      }
  }
}

/** A Remainder the strip names: one outside 1 to 4. */
const outsideRemainders = (count: number | undefined): number | undefined =>
  count !== undefined && (count < 1 || count > 4) ? count : undefined

/** A finished Line's three Rounds in a Casting. */
function lineOf(
  casting: Casting,
  line: LinePosition,
): readonly [Round, Round, Round] {
  const lines: readonly (readonly Round[])[] = casting.rounds
  const [first, second, third] = lines[line - 1] ?? []
  if (first === undefined || second === undefined || third === undefined)
    throw new Error('Defect: a resolved third Round with no finished Line', {
      cause: { casting, line },
    })
  return [first, second, third]
}

/**
 * The Round's form, its strip `check`'s, run as the form is drawn. Should
 * it throw, the form is drawn with the placeholder and bound all the same,
 * and the error is handed to `onThrew` once it is.
 */
function RoundForm(
  props: Omit<TranscriptionFormProps, 'strip'> & {
    readonly check: () => StripState
    readonly onThrew: (error: unknown) => void
  },
): ReactElement {
  const { check, onThrew, ...form } = props
  let strip: StripState = { strip: 'complete' }
  let failure: { readonly error: unknown } | undefined
  try {
    strip = check()
  } catch (error) {
    failure = { error }
  }
  const threw = useLatest(onThrew)
  useEffect(() => {
    if (failure !== undefined) threw.current(failure.error)
  })
  return <TranscriptionForm {...form} strip={strip} />
}

/**
 * A resolved Round's wait: `revealMs`, then `onShown`. Stopped by a
 * confirmation or the help and started again, the wait starts again in
 * full. It draws nothing.
 */
function RevealWait(props: {
  readonly active: boolean
  readonly revealMs: number
  readonly onShown: () => void
}): ReactElement | null {
  const { active, revealMs } = props
  const shown = useLatest(props.onShown)
  useEffect(() => {
    if (!active) return
    const wait = setTimeout(() => {
      shown.current()
    }, revealMs)
    return () => {
      clearTimeout(wait)
    }
  }, [active, revealMs, shown])
  return null
}

/**
 * The notice in place of the form, or of the help overlay, while the
 * terminal is under `transcriptionMinimumRows` (ADR-0010); the Playground
 * draws its own in place of its panes. It hears no key.
 */
export function ShortNotice(props: {
  readonly lines: readonly string[]
  readonly innerColumns: number
  readonly colour: boolean
}): ReactElement {
  return (
    <Box
      borderStyle="round"
      borderColor={props.colour ? 'gray' : undefined}
      width={props.innerColumns}
      flexShrink={0}
      flexDirection="column"
    >
      {props.lines.map((line, index) => (
        <Text key={index} wrap="truncate-end">
          {line}
        </Text>
      ))}
    </Box>
  )
}
