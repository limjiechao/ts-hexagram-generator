import { narrowedBy } from '@hexagram/application/browse-consultations'
import { divinedAtText } from '@hexagram/presentation/build-readout'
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
import { paletteFor } from '#src/readout/palette.js'
import { shownOnTerminal } from '#src/readout/terminal-safe.js'
import { textWidth } from '#src/readout/text-width.js'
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
  emptyJournalLines,
  filterCursor,
  filterLabel,
  filterMatches,
  journalKeyHints,
  journalNotes,
  journalTitle,
  noMatchLine,
  openedTitle,
  rowHeadline,
  rowHexagrams,
  unreadableRow,
} from '#src/viewer/journal-wording.js'
import {
  KeptQueryBlock,
  keptQueryBlockRows,
  pasted,
  withoutLastCharacter,
} from '#src/viewer/playback-boxes.js'
import { ReadoutScreen, Scrollbar } from '#src/viewer/readout-screen.js'
import {
  KeepingScreen,
  RecordedReadout,
  RecordScreen,
  runRecordStep,
} from '#src/viewer/record-screens.js'
import { cutAtEnd, cutAtStart } from '#src/viewer/terminal-text.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  keptViewerTitle,
  keyHintsEscapingTo,
  verticalStatus,
  type ConfirmationWording,
  type EscapeTo,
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
   * Where `Escape` on the list goes, as its key line says: `quit` when not
   * given, `Home` when Home opened it (CLI manual, section 6.1). Where
   * `Escape` goes back to the list, the screens say so as they do from
   * either.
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
 * drawing it throw, it ends with `screen failed`, a deletion or keep
 * already running completing first; a keep not yet started is not run.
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
  // Set once the boundary has caught a throw: from then on no keep starts,
  // and the drawn screens' own endings, gone with them, are not heard.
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
      <BrowserBody {...props} steps={watched} onEnd={bodyEnded} />
    </DrawingBoundary>
  )
}

/**
 * The rows above the list: the title, then the open filter's row with a
 * blank row above and below it. The rows run from them to the footer.
 */
const headRowsFor = (filter: string | undefined): number =>
  filter === undefined ? 1 : 4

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
        case 'building':
        case 'keeping':
          await runRecordStep(stage, steps, { send, end })
          return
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
        asking={confirming !== 'none'}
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
        asking={confirming !== 'none'}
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
      escapeTo={props.escapeTo ?? 'quit'}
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
  const { consultation } = stage
  return (
    <ReadoutScreen
      title={keptViewerTitle(
        openedTitle(
          consultation.origin === 'cast'
            ? consultation.divisionMethod
            : undefined,
        ),
        divinedAtText(consultation.divinedAt),
      )}
      query={(columnsInside) => (
        <KeptQueryBlock
          query={consultation.query}
          innerColumns={columnsInside}
          colour={props.colour}
        />
      )}
      queryRows={keptQueryBlockRows(consultation.query, innerColumns)}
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
  readonly escapeTo: EscapeTo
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
  const headRows = headRowsFor(place.filter)
  const layout =
    confirmation === undefined
      ? listLayout(rows, headRows)
      : askingLayout(rows, headRows, confirmation, innerColumns)
  const { viewportRows } = layout
  // Whole rows only: an odd line left over stays blank.
  const rowsInView = Math.floor(viewportRows / linesPerRow)
  const page = Math.max(1, rowsInView)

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
  const listed = listedLines(place, innerColumns)
  const focusedAt = listed.findIndex((each) => each.focused)
  // The list is windowed a page at a time, so the focused row is always in
  // view and the rows around it never shift while it moves within a page.
  const first = focusedAt === -1 ? 0 : Math.floor(focusedAt / page) * page
  const top = first * linesPerRow
  const span = rowsInView * linesPerRow
  const lines = empty
    ? emptyJournalCentred(viewportRows, innerColumns)
    : listed.flatMap((each) => each.lines)
  const shown = lines.slice(top, top + span)
  const grey = colour ? 'gray' : undefined
  const { filter } = place
  // Of the notes, only `Cannot open —` is red, as the legacy app drew it.
  const bottomColour = note?.note === 'cannotOpen' ? 'redBright' : 'gray'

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
      {filter === undefined ? null : (
        <Box height={3} flexShrink={0} paddingY={1}>
          <FilterRow
            filter={filter}
            matches={matchesOf(place.listing, filter)}
            innerColumns={innerColumns}
          />
        </Box>
      )}
      {viewportRows === 0 ? null : (
        <Box height={viewportRows} flexShrink={0} flexDirection="row">
          <Box width={innerColumns} flexDirection="column" overflow="hidden">
            {shown.map((line, index) => (
              <Text key={index} inverse={line.inverse}>
                {line.runs.length === 0 ? ' ' : drawnRuns(line.runs, colour)}
              </Text>
            ))}
          </Box>
          <Box width={1} flexShrink={0}>
            <Scrollbar row={top} rows={lines.length} viewportRows={span} />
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
        // The list draws its own footer, not the Readout's: its status comes
        // first, its arrows may be grey inside the dim line, and its bottom
        // line can carry a red note.
        <Box height={footerRows} flexShrink={0} flexDirection="column">
          <Text dimColor>
            {drawnRuns(
              cutRuns(
                [
                  { text: ' ' },
                  ...(empty ? [] : statusRuns(listed, first, rowsInView)),
                  {
                    text: keyHintsEscapingTo(
                      keyHintsFor(empty, filter),
                      props.escapeTo,
                    ),
                  },
                ],
                innerColumns,
              ),
              colour,
            )}
          </Text>
          <Text bold color={colour ? bottomColour : undefined}>
            {` ${cutAtStart(bottomLineOf(place, note), innerColumns - 1)}`}
          </Text>
        </Box>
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

/** The footer's two rows, drawn whole or not at all. */
const footerRows = 2

/** With no confirmation open: the head rows, the rows and the footer. */
const listLayout = (rows: number, headRows: number): ListLayout => ({
  viewportRows: Math.max(0, rows - headRows - footerRows),
  confirmationRows: 0,
  footer: true,
})

/**
 * With the confirmation open, its prompt is always on screen: the rows
 * give way first, to none, then the footer, then the confirmation's own
 * title and body, cut from their end; the head rows stay above it.
 */
function askingLayout(
  rows: number,
  headRows: number,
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
 * clears an open filter's text, or closes the filter when it is empty.
 * While the filter is open, a printable key, the list's own among them, or
 * a pasted chunk by the Query box's rule, is typed into it, and
 * `Backspace` takes its last character, one on an empty filter changing
 * nothing.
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

/**
 * The open filter's row across the inner width, as today: the label, the
 * text and cursor, then the count at the row's end, one space at least
 * before it. A text too long for its field is cut at its start, so what
 * was typed last, the cursor and the count stay in view; on a terminal too
 * narrow for even that, the whole row is cut at its end.
 */
function FilterRow(props: {
  readonly filter: string
  readonly matches: number
  readonly innerColumns: number
}): ReactElement {
  const count = filterMatches(props.matches)
  const field = Math.max(
    0,
    props.innerColumns - textWidth(filterLabel) - textWidth(count) - 1,
  )
  const typed = `${cutAtStart(props.filter, field - 1)}${filterCursor}`
  const gap = Math.max(
    1,
    props.innerColumns -
      textWidth(filterLabel) -
      textWidth(typed) -
      textWidth(count),
  )
  return (
    <Text wrap="truncate-end">
      <Text dimColor>{filterLabel}</Text>
      <Text bold>{typed}</Text>
      {' '.repeat(gap)}
      <Text dimColor>{count}</Text>
    </Text>
  )
}

/**
 * A stretch of a list line drawn one way. Its colour shows only with
 * colour on; its bold and dim stay without (ADR-0010).
 */
interface Run {
  readonly text: string
  readonly bold?: boolean
  readonly dim?: boolean
  readonly color?: 'gray' | 'whiteBright' | 'redBright'
}

/** One line of the list as drawn, already cut to the inner width. */
interface ListLine {
  readonly runs: readonly Run[]
  readonly inverse: boolean
}

/** A row of the list: its two lines, and whether the status counts it. */
interface ListEntry {
  readonly focused: boolean
  readonly counted: boolean
  readonly lines: readonly [ListLine, ListLine]
}

const plainLine = (
  runs: readonly Run[],
  innerColumns: number,
  inverse = false,
): ListLine => ({ runs: cutRuns(runs, innerColumns), inverse })

/**
 * The empty Journal's two lines centred on both axes in the rows between
 * the title and the key line; the first plain, the second dim, as the
 * legacy app drew them.
 */
function emptyJournalCentred(
  viewportRows: number,
  innerColumns: number,
): readonly ListLine[] {
  const above = Math.max(0, Math.floor((viewportRows - 2) / 2))
  const centred = emptyJournalLines.map((text, at) => {
    const indent = Math.floor((innerColumns - textWidth(text)) / 2)
    const runs = [
      { text: `${' '.repeat(Math.max(0, indent))}${text}`, dim: at === 1 },
    ]
    return plainLine(runs, innerColumns)
  })
  return [
    ...Array.from({ length: above }, () => plainLine([], innerColumns)),
    ...centred,
  ]
}

/**
 * `runs` cut at their end to `columns`, `…` marking the cut in the run it
 * falls in.
 */
function cutRuns(runs: readonly Run[], columns: number): readonly Run[] {
  const whole = runs.map((run) => run.text).join('')
  const cut = [...cutAtEnd(whole, columns)]
  if (cut.join('') === whole) return runs
  return runs
    .map((run) => ({
      ...run,
      text: cut.splice(0, [...run.text].length).join(''),
    }))
    .filter((run) => run.text !== '')
}

const drawnRuns = (runs: readonly Run[], colour: boolean): ReactElement[] =>
  runs.map((run, index) => (
    <Text
      key={index}
      bold={run.bold}
      dimColor={run.dim}
      color={colour ? run.color : undefined}
    >
      {run.text}
    </Text>
  ))

/**
 * The key line's scroll status and the three spaces after it: the rows
 * listed and the whole rows in view, `▲ 0–0 of 0 ▼` while none are, its
 * arrows grey while every row is in view, as the legacy app drew it. The
 * no-match line is no row.
 */
function statusRuns(
  listed: readonly ListEntry[],
  first: number,
  rowsInView: number,
): readonly Run[] {
  const counted = (entries: readonly ListEntry[]): number =>
    entries.filter((each) => each.counted).length
  const before = counted(listed.slice(0, first))
  const inView = counted(listed.slice(first, first + rowsInView))
  const status =
    inView === 0
      ? verticalStatus(0, 0, counted(listed))
      : verticalStatus(before + 1, before + inView, counted(listed))
  const arrow = listed.length <= rowsInView ? ('gray' as const) : undefined
  // The status's first and last characters are its two arrows.
  return [
    { text: status.slice(0, 1), color: arrow },
    { text: status.slice(1, -1) },
    { text: status.slice(-1), color: arrow },
    { text: '   ' },
  ]
}

/**
 * The list's rows as drawn, two lines each: the Consultations the filter
 * keeps, or the no-match line in their place, then the Unreadable rows,
 * in the legacy app's colours. The focused Consultation is a bold inverse
 * bar across the inner width; a focused Unreadable row is inverse over
 * its text alone. Every Query, file name and reason from outside the CLI
 * is shown terminal-safe, on one line.
 */
function listedLines(
  place: ListPlace,
  innerColumns: number,
): readonly ListEntry[] {
  const { listing, filter, focus } = place
  const kept = new Set(
    narrowedBy(
      listing.rows.map((row) => row.consultation),
      filter ?? '',
    ),
  )
  const line = (runs: readonly Run[], inverse = false): ListLine =>
    plainLine(runs, innerColumns, inverse)
  const bar = (text: string): ListLine => {
    const cut = cutAtEnd(text, innerColumns)
    const padding = ' '.repeat(Math.max(0, innerColumns - textWidth(cut)))
    return { runs: [{ text: `${cut}${padding}`, bold: true }], inverse: true }
  }
  const consultations = listing.rows
    .filter((row) => kept.has(row.consultation))
    .map((row): ListEntry => {
      const focused =
        focus?.row === 'consultation' && focus.id === row.consultation.id
      // Each part is the wording's own text, cut where the shorter call ends,
      // since the wording builds each line by appending.
      const divinedAt = rowHeadline(row.consultation.divinedAt, '')
      const query = headlineOf(row).slice(divinedAt.length)
      // oxlint-disable-next-line no-useless-undefined -- the Standing Hexagram alone, to colour the rest
      const standing = rowHexagrams(row.standing, undefined)
      const emerging = rowHexagrams(row.standing, row.emerging).slice(
        standing.length,
      )
      return {
        focused,
        counted: true,
        lines: focused
          ? [bar(divinedAt + query), bar(standing + emerging)]
          : [
              line([
                { text: divinedAt, color: 'gray' },
                { text: query, bold: true, color: 'whiteBright' },
              ]),
              line([
                { text: standing },
                { text: emerging, bold: true, color: 'redBright' },
              ]),
            ],
      }
    })
  const noMatch: readonly ListEntry[] =
    consultations.length === 0 && listing.rows.length > 0
      ? [
          {
            focused: false,
            counted: false,
            lines: [line([{ text: noMatchLine }]), line([])],
          },
        ]
      : []
  const unreadable = listing.unreadable.map((file): ListEntry => {
    const focused =
      focus?.row === 'unreadable' && focus.location === file.location
    const [first, second] = unreadableRow(
      shownOnTerminal(file.location, 'one line'),
      shownOnTerminal(unreadableReasonText(file.reason), 'one line'),
    )
    return {
      focused,
      counted: true,
      lines: [
        line([{ text: first, bold: true, color: 'redBright' }], focused),
        line([{ text: second, dim: true }], focused),
      ],
    }
  })
  return [...consultations, ...noMatch, ...unreadable]
}

function keyHintsFor(empty: boolean, filter: string | undefined): string {
  if (empty) return journalKeyHints.empty
  if (filter === undefined) return journalKeyHints.list
  return filter === ''
    ? journalKeyHints.filterEmpty
    : journalKeyHints.filterTyped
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
