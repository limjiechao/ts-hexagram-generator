import { narrowedBy } from '@hexagram/application/browse-consultations'
import { Box, Text, useInput, useStdout, useWindowSize, type Key } from 'ink'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import { unreadableReasonText } from '#src/commands/maintenance-reports.js'
import { consultationKeptLine } from '#src/commands/plain-casting-wording.js'
import type { InkSections } from '#src/readout/ink-sections.js'
import { paletteFor } from '#src/readout/palette.js'
import { shownOnTerminal } from '#src/readout/terminal-safe.js'
import type { QuitBy } from '#src/viewer/automatic-flow.js'
import { DrawingBoundary } from '#src/viewer/casting-viewer-shell.js'
import {
  Confirmation,
  confirmationRows,
  promptRows,
} from '#src/viewer/confirmation.js'
import {
  nextJournalState,
  openingJournal,
  type ConsultationRow,
  type JournalConfirming,
  type JournalEnding,
  type JournalEvent,
  type JournalFailure,
  type JournalListing,
  type JournalStage,
  type JournalSteps,
  type ListNote,
  type ListPlace,
} from '#src/viewer/journal-flow.js'
import {
  deleteConsultation,
  discardRecord,
  discardRecorded,
  emptyJournalLines,
  filterRow,
  focusMarker,
  journalKeyHints,
  journalNotes,
  journalTitle,
  noMatchLine,
  openedTitle,
  recordedConsultationTitle,
  rowHeadline,
  rowHexagrams,
  unfocusedMarker,
  unreadableRow,
} from '#src/viewer/journal-wording.js'
import { pasted, withoutLastCharacter } from '#src/viewer/playback-boxes.js'
import {
  Footer,
  chromeRows as readoutChromeRows,
  ReadoutScreen,
  Scrollbar,
} from '#src/viewer/readout-screen.js'
import type { RecordDraft } from '#src/viewer/record-flow.js'
import { RecordForm } from '#src/viewer/record-form.js'
import { cutAtEnd, rowsOf } from '#src/viewer/terminal-text.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  keepFailedLine,
  keepingLine,
  keyHints,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

export interface JournalBrowserProps {
  /** The Journal as the run listed it before mounting. */
  readonly listing: JournalListing
  readonly steps: JournalSteps
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** The Readout's wrap width, 120, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The screens remove their listener as they
   * end.
   */
  readonly signals: CommandSignals
  /** Called once, with how they ended; the run then closes the screen. */
  readonly onEnd: (ending: JournalEnding) => void
  /** Called once the list's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time a Readout opened, or the form, has its key handler
   * bound, and each time the list has it bound again after either
   * (ADR-0012).
   */
  readonly onScreenReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
  /**
   * Called when `Y` confirms `discardRecorded`: the Recorded Consultation
   * whose keep failed is thrown away, so the run owes no Journal line for
   * it.
   */
  readonly onRecordDiscarded: () => void
}

/**
 * `hexagram-history`'s full-screen screens (CLI manual, sections 5, 6.7
 * and 6.8): the browse list, which `journal-flow.ts` runs, drawn as the
 * title with both counts, the filter's row while it is open, the rows
 * windowed to keep the focused one in view with a scrollbar beside them,
 * the delete confirmation below them when asked, and the two-line footer;
 * an opened Consultation drawn by the full-screen Readout with its tabs
 * unlocked; and the Record a Consultation form, `RecordForm`. Its strings
 * are `journal-wording.ts`'s.
 *
 * It is not a Viewer: it runs no casting (CONTEXT.md, Viewer). Should
 * drawing it throw, it ends with `threw`, a deletion or keep already
 * running completing first.
 */
export function JournalBrowser(props: JournalBrowserProps): ReactElement {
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
  // Set once the boundary has caught a throw: from then on the drawn
  // screens' own endings, gone with them, are not heard.
  const crashed = useRef(false)
  const bodyEnded = useCallback(
    (ending: JournalEnding): void => {
      if (!crashed.current) end(ending)
    },
    [end],
  )
  // The deletion or keep running, if any, which outlives the drawn screens
  // should they throw: a write is never cut short.
  const writing = useRef<Promise<unknown>>(Promise.resolve())
  const { steps } = props
  const watched = useMemo(
    (): JournalSteps => ({
      ...steps,
      remove: (id) => {
        const removing = steps.remove(id)
        writing.current = removing
        return removing
      },
      record: (entry) => {
        const keeping = steps.record(entry)
        writing.current = keeping
        return keeping
      },
    }),
    [steps],
  )
  const drawingThrew = useCallback(
    (error: unknown): void => {
      crashed.current = true
      const endWithError = (): void => {
        end({ ending: 'threw', error })
      }
      writing.current.then(endWithError, endWithError)
    },
    [end],
  )
  return (
    <DrawingBoundary onError={drawingThrew}>
      <BrowserBody {...props} steps={watched} onEnd={bodyEnded} />
    </DrawingBoundary>
  )
}

/**
 * The rows the list takes besides its own: the title and the filter's row
 * above it, and the blank row and the footer's two below it.
 */
const chromeRows = 5

/** Every row of the list takes two lines. */
const linesPerRow = 2

/**
 * The screens as drawn, inside their boundary: the flow's state, the steps
 * each stage asks for, quitting, and whichever screen the stage shows.
 */
function BrowserBody(props: JournalBrowserProps): ReactElement {
  const { colour, signals } = props
  const [opening] = useState(() => openingJournal(props.listing))
  const [state, setState] = useState(opening)
  // The state as of the last event, read at once by the next, so keys read
  // together each meet the state the one before left.
  const stateRef = useRef(opening)
  const [ended, setEnded] = useState(false)
  const endedRef = useRef(false)
  // Read through refs, so a new `onEnd` or `steps` from the run never
  // starts a stage's step again: a deletion runs once.
  const onEnd = useLatest(props.onEnd)
  const latestSteps = useLatest(props.steps)

  const end = useCallback(
    (ending: JournalEnding): void => {
      if (endedRef.current) return
      endedRef.current = true
      setEnded(true)
      onEnd.current(ending)
    },
    [onEnd],
  )
  const send = useCallback((event: JournalEvent, page = 1): void => {
    if (endedRef.current) return
    const after = nextJournalState(stateRef.current, event, { page })
    stateRef.current = after
    setState(after)
  }, [])
  // A footer note lasts until the next key, whether or not the list acts
  // on it; a key the list takes clears it through the flow, any other here.
  const clearNote = useCallback((): void => {
    if (endedRef.current) return
    const { stage } = stateRef.current
    if (stage.stage !== 'list' || stage.note === undefined) return
    const after = { ...stateRef.current, stage: { ...stage, note: undefined } }
    stateRef.current = after
    setState(after)
  }, [])
  // Quitting asks first where it would lose something, a form with an
  // edit or a Readout whose keep failed, and quits at once elsewhere; it
  // does nothing under a confirmation, and is held while opening,
  // deleting, building or keeping runs, so a write is never cut short.
  // The key that opened the confirmation now asked, which a confirmed quit
  // names.
  const askedBy = useRef<QuitBy>('interrupt')
  const quit = useCallback(
    (by: QuitBy): void => {
      const latest = stateRef.current
      if (latest.confirming !== 'none') return
      if (heldStages.has(latest.stage.stage)) return
      const asked = nextJournalState(
        latest,
        { event: 'quit asked' },
        { page: 1 },
      )
      if (asked.confirming === 'none') end({ ending: 'quit', by })
      else {
        askedBy.current = by
        send({ event: 'quit asked' })
      }
    },
    [end, send],
  )
  const interrupt = useCallback((): void => {
    quit('interrupt')
  }, [quit])
  // `Y` on a confirmation; asked by `Ctrl+C`, it quits.
  const { onRecordDiscarded } = props
  const confirm = useCallback((): void => {
    const { stage: before, confirming: asked } = stateRef.current
    send({ event: 'confirmed' })
    if (before.stage === 'recorded' && asked !== 'delete') onRecordDiscarded()
    if (asked === 'discard and quit')
      end({ ending: 'quit', by: askedBy.current })
  }, [end, send, onRecordDiscarded])
  const cancel = useCallback((): void => {
    send({ event: 'cancelled' })
  }, [send])
  // `r` on the list: the form opens holding the Clock's offset, read now.
  const askRecord = useCallback((): void => {
    const read = latestSteps.current.currentOffset()
    if (read.outcome === 'read')
      send({ event: 'record asked', offset: read.offset })
    else end(failedWith(read))
  }, [latestSteps, send, end])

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
    const steps = latestSteps.current
    const run = async (): Promise<void> => {
      switch (stage.stage) {
        case 'opening': {
          const opened = await steps.open(stage.id)
          if (opened.outcome === 'opened') send({ event: 'opened', ...opened })
          else if (opened.outcome === 'gone') send({ event: 'not found' })
          else end(failedWith(opened))
          return
        }
        case 'deleting': {
          const removed = await steps.remove(stage.id)
          if (removed.outcome === 'deleted') send({ event: 'deleted' })
          else if (removed.outcome === 'not deleted')
            send({ event: 'delete failed' })
          else end(failedWith(removed))
          return
        }
        case 'listing': {
          const listed = await steps.list()
          if (listed.outcome === 'listed')
            send({ event: 'listed', listing: listed.listing })
          else end(failedWith(listed))
          return
        }
        case 'building': {
          let built: Awaited<ReturnType<JournalSteps['recordReadout']>>
          try {
            built = await steps.recordReadout(stage.entry)
          } catch (error) {
            // An error that is no port's failure never costs the Recorded
            // Consultation: it is kept first, then the screens end with it.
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
          else end(failedWith(built))
          return
        }
        case 'keeping': {
          const kept = await steps.record(stage.entry)
          if (kept.outcome === 'failed') end(failedWith(kept))
          // Without the Catalogue there is no Readout to show: kept or
          // not, the screens end with the Catalogue's failure.
          else if (stage.sections === undefined)
            end({ ending: 'failed', failure: 'catalogue' })
          else if (kept.outcome === 'kept')
            send({
              event: 'record kept',
              consultation: kept.consultation,
              file: kept.file,
            })
          else send({ event: 'record not kept' })
          return
        }
        default:
      }
    }
    run().catch((error: unknown) => {
      end({ ending: 'threw', error })
    })
  }, [stage, latestSteps, send, end])

  // The list's first key handler is `onReady`'s; each one after an opened
  // Readout is `onScreenReady`'s.
  const listShown = useRef(false)
  const { onReady, onScreenReady } = props
  const listReady = useCallback((): void => {
    if (listShown.current) onScreenReady?.()
    else onReady?.()
    listShown.current = true
  }, [onReady, onScreenReady])

  if (stage.stage === 'recording')
    return (
      <RecordScreen
        stage={stage}
        confirming={confirming}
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
        onReady={onScreenReady}
        onConfirmationReady={props.onConfirmationReady}
      />
    )
  if (
    stage.stage === 'building' ||
    (stage.stage === 'keeping' && stage.sections === undefined)
  )
    return <KeepingScreen colour={colour} />
  if (stage.stage === 'keeping' || stage.stage === 'recorded')
    return (
      <RecordedReadout
        stage={stage}
        confirming={confirming}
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
        onReady={onScreenReady}
        onConfirmationReady={props.onConfirmationReady}
      />
    )
  if (stage.stage === 'readout')
    return (
      <OpenedReadout
        stage={stage}
        colour={colour}
        wrapWidth={props.wrapWidth}
        active={!ended}
        onBack={() => {
          send({ event: 'back' })
        }}
        onQuit={interrupt}
        onReady={onScreenReady}
      />
    )
  return (
    <ListScreen
      place={stage.place}
      note={stage.stage === 'list' ? stage.note : undefined}
      confirming={confirming}
      colour={colour}
      active={!ended}
      onKey={(input, key, page) => {
        if (key.ctrl && input === 'c') {
          interrupt()
          return
        }
        const latest = stateRef.current.stage
        if (latest.stage !== 'list') return
        const filtering = latest.place.filter !== undefined
        if (key.escape && !filtering) {
          quit('escape')
          return
        }
        if (!filtering && input === 'r' && !key.ctrl && !key.meta) {
          askRecord()
          return
        }
        const event = keyEvent(input, key, filtering)
        if (event === undefined) clearNote()
        else send(event, page)
      }}
      onConfirm={confirm}
      onCancel={cancel}
      onReady={listReady}
      onConfirmationReady={props.onConfirmationReady}
    />
  )
}

/** The stages in which quitting is held: a step is running. */
const heldStages: ReadonlySet<JournalStage['stage']> = new Set([
  'opening',
  'deleting',
  'building',
  'keeping',
])

/**
 * The Record a Consultation form, its confirmation below it when leaving
 * would lose an edit. `Escape` and `Ctrl+C` are heard here, the form's
 * own keys by the form; under the confirmation the form hears none.
 */
function RecordScreen(props: {
  readonly stage: Extract<JournalStage, { readonly stage: 'recording' }>
  readonly confirming: JournalConfirming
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
}): ReactElement {
  const { stage, colour } = props
  const { columns, rows } = useWindowSize()
  const asking = props.confirming !== 'none'
  const keys = props.active && !asking
  useInput(
    (input, key) => {
      if (key.escape) props.onBack()
      else if (key.ctrl && input === 'c') props.onQuit()
    },
    { isActive: keys },
  )
  return (
    <Box flexDirection="column" width={columns} height={rows} overflow="hidden">
      <RecordForm
        draft={stage.draft}
        refusal={stage.refusal}
        colour={colour}
        active={keys}
        onEdit={props.onEdit}
        onEnter={props.onEnter}
        onReady={props.onReady}
      />
      {asking ? (
        <Box paddingX={1} flexShrink={0}>
          <Confirmation
            wording={discardRecord}
            innerColumns={Math.max(1, columns - 3)}
            colour={colour}
            onConfirm={props.onConfirm}
            onCancel={props.onCancel}
            onReady={props.onConfirmationReady}
          />
        </Box>
      ) : null}
    </Box>
  )
}

/**
 * While a Recorded Consultation's Readout is built, or kept after the
 * Catalogue failed to build it: its title and the keeping line, no tabs.
 * No key is offered, quitting being held.
 */
function KeepingScreen(props: { readonly colour: boolean }): ReactElement {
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
function RecordedReadout(props: {
  readonly stage: Extract<
    JournalStage,
    { readonly stage: 'keeping' | 'recorded' }
  >
  readonly confirming: JournalConfirming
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
}): ReactElement {
  const { stage, colour } = props
  const { columns, rows } = useWindowSize()
  const innerColumns = Math.max(1, columns - 3)
  const asking = props.confirming !== 'none'
  const failed = stage.stage === 'recorded' && stage.keep.outcome === 'failed'
  useInput(
    (input, key) => {
      if (input === 'r' && !key.ctrl && !key.meta) props.onRetry()
    },
    { isActive: props.active && !asking && failed },
  )
  const sections = stage.sections ?? emptySections
  const queryText = rowsOf(sections.query, innerColumns)
  let footer: { readonly keyHints: string; readonly bottomLine: string }
  if (stage.stage === 'keeping')
    footer = { keyHints: '', bottomLine: keepingLine }
  else if (stage.keep.outcome === 'kept')
    footer = {
      keyHints: journalKeyHints.readout,
      bottomLine: consultationKeptLine(stage.keep.file, paletteFor(false)),
    }
  else footer = { keyHints: keyHints.keepFailed, bottomLine: keepFailedLine }
  const whole = confirmationRows(discardRecorded, innerColumns)
  const confirmation = (maxRows?: number): ReactElement => (
    <Confirmation
      wording={discardRecorded}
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
  if (asking && rows < readoutChromeRows + queryText.length + 1 + whole)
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
            promptRows(discardRecorded, innerColumns),
          ),
        )}
      </Box>
    )
  return (
    <ReadoutScreen
      title={recordedConsultationTitle}
      query={() =>
        queryText.map((row, index) => (
          <Text key={index} wrap="truncate-end">
            {row}
          </Text>
        ))
      }
      queryRows={queryText.length}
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
  query: '',
  casting: '',
  transformation: '',
  standing: '',
  emerging: '',
}

/** A step's failure as the screens end with it. */
const failedWith = (failed: JournalFailure): JournalEnding => ({
  ending: 'failed',
  failure: failed.failure,
})

/**
 * An opened Consultation: the full-screen Readout, its tabs unlocked,
 * titled by its Division Method, its footer naming the file it is kept
 * in. `Escape` goes back to the list, `Ctrl+C` quits; `Ctrl+D` deletes
 * nothing here.
 */
function OpenedReadout(props: {
  readonly stage: Extract<JournalStage, { readonly stage: 'readout' }>
  readonly colour: boolean
  readonly wrapWidth: number
  readonly active: boolean
  readonly onBack: () => void
  readonly onQuit: () => void
  readonly onReady: (() => void) | undefined
}): ReactElement {
  const { stage } = props
  const { columns } = useWindowSize()
  // The Query slot gets the screen's columns less its padding and
  // scrollbar, as the screen gives its tabs.
  const innerColumns = Math.max(1, columns - 3)
  const queryText = rowsOf(stage.sections.query, innerColumns)
  const { consultation } = stage
  return (
    <ReadoutScreen
      title={openedTitle(
        consultation.origin === 'cast'
          ? consultation.divisionMethod
          : undefined,
      )}
      query={() =>
        queryText.map((row, index) => (
          <Text key={index} wrap="truncate-end">
            {row}
          </Text>
        ))
      }
      queryRows={queryText.length}
      sections={{ locked: false, sections: stage.sections }}
      dimmed={false}
      wrapWidth={props.wrapWidth}
      colour={props.colour}
      footer={{
        keyHints: journalKeyHints.readout,
        bottomLine: consultationKeptLine(stage.file, paletteFor(false)),
      }}
      keysHeld={!props.active}
      onQuit={props.onBack}
      onInterrupt={props.onQuit}
      onReady={props.onReady}
    />
  )
}

/**
 * The browse list: the title, the filter's row, the rows windowed with a
 * scrollbar beside them, the delete confirmation below them when asked,
 * and the footer. Its keys go to `onKey` with the page the window holds;
 * while the confirmation is open it alone hears them.
 */
function ListScreen(props: {
  readonly place: ListPlace
  readonly note: ListNote | undefined
  readonly confirming: JournalConfirming
  readonly colour: boolean
  readonly active: boolean
  readonly onKey: (input: string, key: Key, page: number) => void
  readonly onConfirm: () => void
  readonly onCancel: () => void
  readonly onReady: () => void
  readonly onConfirmationReady: (() => void) | undefined
}): ReactElement {
  const { place, note, colour } = props
  const { columns, rows } = useWindowSize()
  const { stdout } = useStdout()
  // The padding's two columns and the scrollbar's one.
  const innerColumns = Math.max(1, columns - 3)
  const confirmation =
    props.confirming === 'delete' ? deleteWording(place) : undefined
  const asking = confirmation !== undefined
  const layout =
    confirmation === undefined
      ? listLayout(rows)
      : askingLayout(rows, confirmation, innerColumns)
  const { viewportRows } = layout
  const page = Math.max(1, Math.floor(viewportRows / linesPerRow))

  useInput(
    (input, key) => {
      props.onKey(input, key, page)
    },
    // Hidden under the confirmation, the list hears no key.
    { isActive: props.active && !asking },
  )
  // Declared after `useInput`, so it runs once Ink has bound the handler
  // (ADR-0012), and only once the screen is drawn at its terminal's own
  // size, so a key never meets a frame a pending resize is about to
  // replace; the ref keeps it to one call.
  const ready = useRef(false)
  const { onReady } = props
  useEffect(() => {
    if (ready.current) return
    if (stdout.columns !== columns || stdout.rows !== rows) return
    ready.current = true
    onReady()
  })

  const { listing } = place
  const empty = listing.rows.length === 0 && listing.unreadable.length === 0
  const listed = listedLines(place)
  const focusedAt = listed.findIndex((each) => each.focused)
  // The list is windowed a page at a time, so the focused row is always in
  // view and the rows around it never shift while it moves within a page.
  const top =
    focusedAt === -1 ? 0 : Math.floor(focusedAt / page) * page * linesPerRow
  const lines = empty
    ? emptyJournalLines.map((text) => ({ text, dim: false, focused: false }))
    : listed.flatMap((each) => each.lines)
  const shown = lines.slice(top, top + viewportRows)
  const grey = colour ? 'gray' : undefined
  const { filter } = place

  return (
    <Box
      flexDirection="column"
      paddingX={1}
      width={columns}
      height={rows}
      overflow="hidden"
    >
      <Box height={1} flexShrink={0}>
        <Text bold color={grey} wrap="truncate-end">
          {cutAtEnd(
            journalTitle({
              consultations: listing.rows.length,
              unreadable: listing.unreadable.length,
            }),
            innerColumns,
          )}
        </Text>
      </Box>
      <Box height={1} flexShrink={0}>
        <Text wrap="truncate-end">
          {filter === undefined
            ? ''
            : cutAtEnd(
                filterRow(filter, matchesOf(place.listing, filter)),
                innerColumns,
              )}
        </Text>
      </Box>
      {viewportRows === 0 ? null : (
        <Box height={viewportRows} flexShrink={0} flexDirection="row">
          <Box width={innerColumns} flexDirection="column" overflow="hidden">
            {shown.map((line, index) => (
              <Text
                key={index}
                bold={line.focused}
                dimColor={line.dim}
                color={line.focused && colour ? 'cyan' : undefined}
                wrap="truncate-end"
              >
                {cutAtEnd(line.text, innerColumns)}
              </Text>
            ))}
          </Box>
          <Box width={1} flexShrink={0}>
            <Scrollbar
              row={top}
              rows={lines.length}
              viewportRows={viewportRows}
            />
          </Box>
        </Box>
      )}
      {confirmation === undefined ? null : (
        <Box height={layout.confirmationRows} flexShrink={0}>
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
      )}
      {layout.footer ? (
        <Footer
          content={{
            keyHints: keyHintsFor(empty, filter),
            status: [],
            bottomLine: bottomLineOf(place, note),
          }}
          innerColumns={innerColumns}
          colour={colour}
          spaced={!asking}
        />
      ) : null}
    </Box>
  )
}

/** How the list's rows are shared out among its parts. */
interface ListLayout {
  readonly viewportRows: number
  readonly confirmationRows: number
  readonly footer: boolean
}

/**
 * With no confirmation open: the title, the filter's row, the rows, the
 * blank row and the footer, the rows keeping at least one.
 */
const listLayout = (rows: number): ListLayout => ({
  viewportRows: Math.max(1, rows - chromeRows),
  confirmationRows: 0,
  footer: true,
})

/** The title's row and the filter's, kept above a confirmation. */
const headRows = 2

/** The footer's two rows, drawn whole or not at all. */
const footerRows = 2

/**
 * With the confirmation open, its prompt is always on screen: the rows
 * give way first, to none, then the footer, then the confirmation's own
 * title and body, cut from their end.
 */
function askingLayout(
  rows: number,
  wording: ConfirmationWording,
  innerColumns: number,
): ListLayout {
  const room = Math.max(0, rows - headRows)
  const whole = confirmationRows(wording, innerColumns)
  if (room >= whole + footerRows)
    return {
      viewportRows: room - whole - footerRows,
      confirmationRows: whole,
      footer: true,
    }
  return {
    viewportRows: 0,
    confirmationRows: Math.max(
      Math.min(whole, room),
      promptRows(wording, innerColumns),
    ),
    footer: false,
  }
}

/** The delete confirmation for the focused Consultation, if one is. */
function deleteWording(place: ListPlace): ConfirmationWording | undefined {
  const { focus } = place
  if (focus?.row !== 'consultation') return undefined
  const row = place.listing.rows.find(
    (each) => each.consultation.id === focus.id,
  )
  return row === undefined ? undefined : deleteConsultation(headlineOf(row))
}

/** A Consultation row's first line, its Query terminal-safe on one line. */
const headlineOf = (row: ConsultationRow): string =>
  rowHeadline(
    row.consultation.divinedAt,
    shownOnTerminal(row.consultation.query, 'one line'),
  )

/** The keys `useInput` reports that the list reads. */
type ListKey = Pick<
  Key,
  | 'escape'
  | 'upArrow'
  | 'downArrow'
  | 'pageUp'
  | 'pageDown'
  | 'return'
  | 'backspace'
  | 'delete'
  | 'ctrl'
  | 'meta'
>

/**
 * The event a key on the list sends, quitting aside: `Escape` here only
 * clears and closes an open filter. While the filter is open, a printable
 * key, the list's own among them, or a pasted chunk by the Query box's
 * rule, is typed into it, and `Backspace` takes its last character, one on
 * an empty filter changing nothing.
 */
function keyEvent(
  input: string,
  key: ListKey,
  filtering: boolean,
): JournalEvent | undefined {
  if (key.escape) return { event: 'back' }
  if (key.upArrow) return { event: 'moved', by: -1 }
  if (key.downArrow) return { event: 'moved', by: 1 }
  if (key.pageUp) return { event: 'moved', by: 'page up' }
  if (key.pageDown) return { event: 'moved', by: 'page down' }
  if (key.return) return { event: 'open asked' }
  if (key.ctrl && input === 'd') return { event: 'delete asked' }
  if (filtering && (key.backspace || key.delete))
    return { event: 'filter edited', edit: withoutLastCharacter }
  if (key.ctrl || key.meta) return undefined
  if (!filtering) return listKeys[input]
  const typed = [...input].length > 1 ? pasted(input) : input
  // Every other key that types nothing comes as no input or a control
  // character.
  if (typed === '' || /\p{Cc}/u.test(typed)) return undefined
  return { event: 'filter edited', edit: (latest) => latest + typed }
}

/** The list's own printable keys while the filter is closed. */
const listKeys: Readonly<Partial<Record<string, JournalEvent>>> = {
  g: { event: 'jumped', to: 'first' },
  G: { event: 'jumped', to: 'last' },
  '/': { event: 'filter opened' },
}

/** How many Consultations the filter keeps, by use case 4's own rule. */
const matchesOf = (listing: JournalListing, filter: string): number =>
  narrowedBy(
    listing.rows.map((row) => row.consultation),
    filter,
  ).length

/** One line of the list as drawn. */
interface ListLine {
  readonly text: string
  readonly dim: boolean
  /**
   * The focused row's first line: bold and, with colour, cyan, after the
   * marker that shows it without either.
   */
  readonly focused: boolean
}

/**
 * The list's rows as drawn, two lines each: the Consultations the filter
 * keeps, or the no-match line in their place, then the Unreadable rows.
 * Every Query, file name and reason from outside the CLI is shown
 * terminal-safe, on one line.
 */
function listedLines(place: ListPlace): readonly {
  readonly focused: boolean
  readonly lines: readonly ListLine[]
}[] {
  const { listing, filter, focus } = place
  const kept = new Set(
    narrowedBy(
      listing.rows.map((row) => row.consultation),
      filter ?? '',
    ),
  )
  const drawn = (
    focused: boolean,
    [first, second]: readonly [string, string],
  ) => ({
    focused,
    lines: [
      {
        text: `${focused ? focusMarker : unfocusedMarker}${first}`,
        dim: false,
        focused,
      },
      { text: `${unfocusedMarker}${second}`, dim: true, focused: false },
    ],
  })
  const consultations = listing.rows
    .filter((row) => kept.has(row.consultation))
    .map((row) =>
      drawn(focus?.row === 'consultation' && focus.id === row.consultation.id, [
        headlineOf(row),
        rowHexagrams(row.standing, row.emerging),
      ]),
    )
  const noMatch =
    consultations.length === 0 && listing.rows.length > 0
      ? [drawn(false, [noMatchLine, ''])]
      : []
  const unreadable = listing.unreadable.map((file) =>
    drawn(
      focus?.row === 'unreadable' && focus.location === file.location,
      unreadableRow(
        shownOnTerminal(file.location, 'one line'),
        shownOnTerminal(unreadableReasonText(file.reason), 'one line'),
      ),
    ),
  )
  return [...consultations, ...noMatch, ...unreadable]
}

function keyHintsFor(empty: boolean, filter: string | undefined): string {
  if (empty) return journalKeyHints.empty
  return filter === undefined ? journalKeyHints.list : journalKeyHints.filtering
}

/**
 * The footer's bottom line: the note a key left, or else the focused row's
 * file, a Consultation's as the Store keeps it, an Unreadable file's name.
 */
function bottomLineOf(place: ListPlace, note: ListNote | undefined): string {
  if (note !== undefined) return noteText(note)
  const { focus, listing } = place
  if (focus?.row === 'unreadable')
    return shownOnTerminal(focus.location, 'one line')
  if (focus?.row === 'consultation')
    return (
      listing.rows.find((row) => row.consultation.id === focus.id)?.file ?? ''
    )
  return ''
}

function noteText(note: ListNote): string {
  switch (note.note) {
    case 'cannotOpen':
      return journalNotes.cannotOpen(
        shownOnTerminal(unreadableReasonText(note.file.reason), 'one line'),
      )
    case 'cannotDelete':
      return journalNotes.cannotDelete(
        shownOnTerminal(note.location, 'one line'),
      )
    case 'deleted':
    case 'deleteFailed':
    case 'gone':
      return journalNotes[note.note]
  }
}
