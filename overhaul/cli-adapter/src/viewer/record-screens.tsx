import { divinedAtText } from '@hexagram/presentation/build-readout'
import { Box, Text, useInput, useWindowSize } from 'ink'
import type { ReactElement } from 'react'

import {
  blankQueryLine,
  consultationKeptLine,
} from '#src/commands/plain-casting-wording.js'
import type { InkSections } from '#src/readout/ink-sections.js'
import { paletteFor } from '#src/readout/palette.js'
import {
  Confirmation,
  confirmationRows,
  promptRows,
} from '#src/viewer/confirmation.js'
import {
  discardRecord,
  discardRecorded,
  journalKeyHints,
  recordedConsultationTitle,
  recordKeyHints,
  recordRefusals,
} from '#src/viewer/journal-wording.js'
import {
  KeptQueryBlock,
  keptQueryBlockRows,
} from '#src/viewer/playback-boxes.js'
import {
  Footer,
  chromeRows as readoutChromeRows,
  ReadoutScreen,
} from '#src/viewer/readout-screen.js'
import type { RecordDraft, RecordRefusal } from '#src/viewer/record-flow.js'
import { RecordForm } from '#src/viewer/record-form.js'
import type {
  RecordEvent,
  RecordFailure,
  RecordStage,
  RecordSteps,
} from '#src/viewer/record-stages.js'
import { cutAtEnd } from '#src/viewer/terminal-text.js'
import {
  keepFailedLine,
  keepingLine,
  keptViewerTitle,
  keyHints,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

/*
 * Recording's screens, `record-stages.ts`'s stages drawn, wherever the
 * form is reached from (CLI manual, section 6.8): the form, the keeping
 * screen while the Readout is built, and the Recorded Consultation's
 * Readout; and the one step each stage that runs one asks for.
 */

/**
 * What the screens say where `Escape` leaves them: the form's key line, the
 * kept Readout's, and the two confirmations. Reached from the Journal,
 * `recordScreensWording`; Home's form draws its own.
 */
export interface RecordScreensWording {
  readonly form: string
  readonly kept: string
  readonly discardRecord: ConfirmationWording
  readonly discardRecorded: ConfirmationWording
}

/** The screens the Journal reaches by `r`, where `Escape` goes back to the list. */
export const recordScreensWording: RecordScreensWording = {
  form: recordKeyHints,
  kept: journalKeyHints.readout,
  discardRecord,
  discardRecorded,
}

/** How a step ends the screens: a port's failure, or an error that is none. */
export type RecordStepEnding =
  | ({ readonly ending: 'failed' } & RecordFailure)
  | { readonly ending: 'threw'; readonly error: unknown }

/**
 * The step `building` or `keeping` asks for, run once as the stage is
 * entered, reporting what it met by `send` or `end`; any other stage
 * runs none. An error that is no port's failure never costs the Recorded
 * Consultation: it is kept first, then the screens end with the error.
 * Without the Catalogue there is no Readout to show: kept or not, the
 * screens end with the Catalogue's failure.
 */
export async function runRecordStep(
  stage: RecordStage,
  steps: RecordSteps,
  report: {
    readonly send: (event: RecordEvent) => void
    readonly end: (ending: RecordStepEnding) => void
  },
): Promise<void> {
  const { send, end } = report
  if (stage.stage === 'building') {
    let built: Awaited<ReturnType<RecordSteps['recordReadout']>>
    try {
      built = await steps.recordReadout(stage.entry)
    } catch (error) {
      try {
        await steps.record(stage.entry)
      } catch {
        // The keep threw too: the first error is the one to end with.
      }
      end({ ending: 'threw', error })
      return
    }
    if (built.outcome === 'built')
      send({ event: 'record built', sections: built.sections })
    else if (built.failure === 'catalogue')
      send({ event: 'record catalogue failed' })
    else end({ ending: 'failed', failure: built.failure })
    return
  }
  if (stage.stage === 'keeping') {
    const kept = await steps.record(stage.entry)
    if (kept.outcome === 'failed')
      end({ ending: 'failed', failure: kept.failure })
    else if (stage.sections === undefined)
      end({ ending: 'failed', failure: 'catalogue' })
    else if (kept.outcome === 'kept')
      send({
        event: 'record kept',
        consultation: kept.consultation,
        file: kept.file,
      })
    else send({ event: 'record not kept' })
  }
}

/**
 * The Record a Consultation form, filling from the top, and the footer on
 * the last two rows as on every other screen (CLI manual, section 6.1):
 * the form's key line, then a bottom line holding the refusal, if any.
 * When leaving would lose an edit, `discardRecord` sits directly above the
 * footer. `Escape` and `Ctrl+C` are heard here, the form's own keys by
 * the form; under the confirmation the form hears none.
 */
export function RecordScreen(props: {
  readonly stage: Extract<RecordStage, { readonly stage: 'recording' }>
  /** Whether `discardRecord` is open. */
  readonly asking: boolean
  readonly colour: boolean
  readonly active: boolean
  readonly onEdit: (edit: (draft: RecordDraft) => RecordDraft) => void
  readonly onEnter: () => void
  readonly onBack: () => void
  readonly onQuit: () => void
  readonly onConfirm: () => void
  readonly onCancel: () => void
  readonly onReady: (() => void) | undefined
  readonly onConfirmationReady: (() => void) | undefined
  /** `recordScreensWording` when not given. */
  readonly wording?: RecordScreensWording
}): ReactElement {
  const { stage, colour, asking } = props
  const { form: formKeyHints, discardRecord: confirmation } =
    props.wording ?? recordScreensWording
  const { columns, rows } = useWindowSize()
  const innerColumns = Math.max(1, columns - 3)
  const keys = props.active && !asking
  useInput(
    (input, key) => {
      if (key.escape) props.onBack()
      else if (key.ctrl && input === 'c') props.onQuit()
    },
    { isActive: keys },
  )
  const layout = recordLayout(
    rows,
    asking ? confirmation : undefined,
    innerColumns,
  )
  // The footer keeps no column for a scrollbar, as Home's keeps none. The
  // refusal is prose, so it is cut at its end; `Footer` then finds it
  // fitting and leaves it as it is.
  const footerColumns = Math.max(1, columns - 2)
  const bottomLine =
    stage.refusal === undefined
      ? ''
      : cutAtEnd(refusalText(stage.refusal), footerColumns)
  return (
    <Box flexDirection="column" width={columns} height={rows} overflow="hidden">
      {/* Kept mounted at no rows, so its keys stay bound across a resize. */}
      <Box
        height={layout.formRows}
        flexShrink={0}
        flexDirection="column"
        overflow="hidden"
      >
        <RecordForm
          draft={stage.draft}
          colour={colour}
          active={keys}
          onEdit={props.onEdit}
          onEnter={props.onEnter}
          onReady={props.onReady}
        />
      </Box>
      {asking ? (
        <Box paddingX={1} height={layout.confirmationRows} flexShrink={0}>
          <Confirmation
            wording={confirmation}
            innerColumns={innerColumns}
            maxRows={layout.confirmationRows}
            colour={colour}
            onConfirm={props.onConfirm}
            onCancel={props.onCancel}
            onReady={props.onConfirmationReady}
          />
        </Box>
      ) : null}
      {layout.footer ? (
        <Box paddingX={1} flexShrink={0}>
          <Footer
            content={{ keyHints: formKeyHints, status: [], bottomLine }}
            innerColumns={footerColumns}
            colour={colour}
            spaced={layout.spaced}
          />
        </Box>
      ) : null}
    </Box>
  )
}

/** How the Record screen's rows are shared out among its parts. */
interface RecordLayout {
  readonly formRows: number
  readonly confirmationRows: number
  readonly footer: boolean
  /** Whether a blank row sets the footer off from the form. */
  readonly spaced: boolean
}

/** The footer's two rows, drawn whole or not at all. */
const footerRows = 2

/**
 * The form gives way first, cut from its end; then the footer; then the
 * confirmation's own title and body, cut from their end, never its
 * prompt. With no confirmation `asking`, a blank row keeps the form off
 * the footer while there is room for one.
 */
function recordLayout(
  rows: number,
  asking: ConfirmationWording | undefined,
  innerColumns: number,
): RecordLayout {
  if (asking === undefined) {
    const spaced = rows > footerRows
    return {
      formRows: Math.max(0, rows - footerRows - (spaced ? 1 : 0)),
      confirmationRows: 0,
      footer: true,
      spaced,
    }
  }
  const whole = confirmationRows(asking, innerColumns)
  if (rows >= whole + footerRows)
    return {
      formRows: rows - whole - footerRows,
      confirmationRows: whole,
      footer: true,
      spaced: false,
    }
  const confirmation = Math.max(
    Math.min(whole, rows),
    promptRows(asking, innerColumns),
  )
  return {
    formRows: Math.max(0, rows - confirmation),
    confirmationRows: confirmation,
    footer: false,
    spaced: false,
  }
}

/** A refusal's line: the Query's is plain casting's, after the mark. */
const refusalText = (refusal: RecordRefusal): string =>
  refusal === 'query' ? `✗ ${blankQueryLine}` : recordRefusals[refusal]

/**
 * While a Recorded Consultation's Readout is built, or kept after the
 * Catalogue failed to build it: its title and the keeping line, no tabs.
 * No key is offered, quitting being held.
 */
export function KeepingScreen(props: {
  readonly colour: boolean
}): ReactElement {
  const { columns, rows } = useWindowSize()
  return (
    <Box
      flexDirection="column"
      paddingX={1}
      width={columns}
      height={rows}
      overflow="hidden"
    >
      <Text bold color={props.colour ? 'gray' : undefined} wrap="truncate-end">
        {recordedConsultationTitle}
      </Text>
      <Box flexGrow={1} />
      <Text> </Text>
      <Text bold color={props.colour ? 'gray' : undefined} wrap="truncate-end">
        {keepingLine}
      </Text>
    </Box>
  )
}

/**
 * A Recorded Consultation's Readout, its tabs unlocked, while it is kept
 * and once the keep settled, the footer showing the keep as the casting
 * Viewers show theirs: `keepingLine`, the kept line, or `keepFailedLine`,
 * `r` then keeping it again and leaving asking `discardRecorded` first.
 */
export function RecordedReadout(props: {
  readonly stage: Extract<
    RecordStage,
    { readonly stage: 'keeping' | 'recorded' }
  >
  /** Whether `discardRecorded` is open. */
  readonly asking: boolean
  readonly colour: boolean
  readonly wrapWidth: number
  readonly active: boolean
  readonly onBack: () => void
  readonly onRetry: () => void
  readonly onQuit: () => void
  readonly onConfirm: () => void
  readonly onCancel: () => void
  readonly onReady: (() => void) | undefined
  readonly onConfirmationReady: (() => void) | undefined
  /** `recordScreensWording` when not given. */
  readonly wording?: RecordScreensWording
}): ReactElement {
  const { stage, colour, asking } = props
  const { kept: keptKeyHints, discardRecorded: confirmationWording } =
    props.wording ?? recordScreensWording
  const { columns, rows } = useWindowSize()
  const innerColumns = Math.max(1, columns - 3)
  const failed = stage.stage === 'recorded' && stage.keep.outcome === 'failed'
  useInput(
    (input, key) => {
      if (input === 'r' && !key.ctrl && !key.meta) props.onRetry()
    },
    { isActive: props.active && !asking && failed },
  )
  const sections = stage.sections ?? emptySections
  const { query } = stage.entry
  const queryRows = keptQueryBlockRows(query, innerColumns)
  let footer: { readonly keyHints: string; readonly bottomLine: string }
  if (stage.stage === 'keeping')
    footer = { keyHints: '', bottomLine: keepingLine }
  else if (stage.keep.outcome === 'kept')
    footer = {
      keyHints: keptKeyHints,
      bottomLine: consultationKeptLine(stage.keep.file, paletteFor(false)),
    }
  else footer = { keyHints: keyHints.keepFailed, bottomLine: keepFailedLine }
  const whole = confirmationRows(confirmationWording, innerColumns)
  const confirmation = (maxRows?: number): ReactElement => (
    <Confirmation
      wording={confirmationWording}
      innerColumns={innerColumns}
      maxRows={maxRows}
      colour={colour}
      onConfirm={props.onConfirm}
      onCancel={props.onCancel}
      onReady={props.onConfirmationReady}
    />
  )
  // The confirmation's prompt is always on screen: where the Readout,
  // keeping a row of its tabs, and the whole confirmation do not both fit,
  // the Readout gives way, then the confirmation's own title and body, cut
  // from their end.
  if (asking && rows < readoutChromeRows + queryRows + 1 + whole)
    return (
      <Box
        flexDirection="column"
        paddingX={1}
        width={columns}
        height={rows}
        overflow="hidden"
      >
        {confirmation(
          Math.max(
            Math.min(whole, rows),
            promptRows(confirmationWording, innerColumns),
          ),
        )}
      </Box>
    )
  return (
    <ReadoutScreen
      title={
        stage.stage === 'recorded' && stage.keep.outcome === 'kept'
          ? keptViewerTitle(
              recordedConsultationTitle,
              divinedAtText(stage.keep.consultation.divinedAt),
            )
          : recordedConsultationTitle
      }
      query={(columnsInside) => (
        <KeptQueryBlock
          query={query}
          innerColumns={columnsInside}
          colour={colour}
        />
      )}
      queryRows={queryRows}
      sections={{ locked: false, sections }}
      dimmed={false}
      wrapWidth={props.wrapWidth}
      colour={colour}
      box={
        asking
          ? {
              rows: whole,
              columns: innerColumns,
              panResetKey: 'confirmation',
              render: () => confirmation(),
            }
          : undefined
      }
      footer={footer}
      keysHeld={!props.active || asking}
      onQuit={props.onBack}
      onInterrupt={props.onQuit}
      onReady={props.onReady}
    />
  )
}

/** No Readout: only while a keep runs after the Catalogue failed. */
const emptySections: InkSections = {
  casting: '',
  transformation: '',
  standing: '',
  emerging: '',
}
