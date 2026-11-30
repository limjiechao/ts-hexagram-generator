import { narrowedBy } from '@hexagram/application/browse-consultations'
import { Box, Text, useInput, useStdout, useWindowSize, type Key } from 'ink'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import { unreadableReasonText } from '#src/commands/maintenance-reports.js'
import { shownOnTerminal } from '#src/readout/terminal-safe.js'
import { DrawingBoundary } from '#src/viewer/casting-viewer-shell.js'
import {
  nextJournalState,
  openingJournal,
  type JournalEnding,
  type JournalEvent,
  type JournalListing,
  type JournalSteps,
  type ListNote,
  type ListPlace,
} from '#src/viewer/journal-flow.js'
import {
  emptyJournalLines,
  filterRow,
  journalKeyHints,
  journalNotes,
  journalTitle,
  noMatchLine,
  rowHeadline,
  rowHexagrams,
  unreadableRow,
} from '#src/viewer/journal-wording.js'
import { pasted, withoutLastCharacter } from '#src/viewer/playback-boxes.js'
import { Footer, Scrollbar } from '#src/viewer/readout-screen.js'
import { cutAtEnd } from '#src/viewer/terminal-text.js'
import { useLatest } from '#src/viewer/use-latest.js'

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
  const drawingThrew = useCallback(
    (error: unknown): void => {
      end({ ending: 'threw', error })
    },
    [end],
  )
  return (
    <DrawingBoundary onError={drawingThrew}>
      <BrowserBody {...props} onEnd={end} />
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

/** The marker before the focused row, text so it never relies on colour. */
const focusMarker = '> '
const unfocusedMarker = '  '

/** The screens as drawn, inside their boundary. */
function BrowserBody(props: JournalBrowserProps): ReactElement {
  const { colour, signals } = props
  const { columns, rows } = useWindowSize()
  const { stdout } = useStdout()
  // The padding's two columns and the scrollbar's one.
  const innerColumns = Math.max(1, columns - 3)
  const viewportRows = Math.max(1, rows - chromeRows)
  const page = Math.max(1, Math.floor(viewportRows / linesPerRow))

  const [opening] = useState(() => openingJournal(props.listing))
  const [state, setState] = useState(opening)
  // The state as of the last event, read at once by the next, so keys read
  // together each meet the state the one before left.
  const stateRef = useRef(opening)
  const pageRef = useLatest(page)
  const [ended, setEnded] = useState(false)
  const endedRef = useRef(false)
  const onEnd = useLatest(props.onEnd)

  const end = useCallback(
    (ending: JournalEnding): void => {
      if (endedRef.current) return
      endedRef.current = true
      setEnded(true)
      onEnd.current(ending)
    },
    [onEnd],
  )
  const send = useCallback(
    (event: JournalEvent): void => {
      if (endedRef.current) return
      const after = nextJournalState(stateRef.current, event, {
        page: pageRef.current,
      })
      stateRef.current = after
      setState(after)
    },
    [pageRef],
  )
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
  // Only the list is built: there, nothing is lost by quitting, so it
  // quits at once.
  const quit = useCallback((): void => {
    const { stage, confirming } = stateRef.current
    if (stage.stage === 'list' && confirming === 'none') end({ ending: 'quit' })
  }, [end])

  // A SIGINT from outside the terminal's keys quits as Ctrl+C does; the
  // listener goes as the screens end.
  useEffect(() => {
    if (ended) return
    signals.on('SIGINT', quit)
    return () => {
      signals.off('SIGINT', quit)
    }
  }, [signals, quit, ended])

  useInput(
    (input, key) => {
      const latest = stateRef.current.stage
      if (latest.stage !== 'list') return
      const filtering = latest.place.filter !== undefined
      if ((key.ctrl && input === 'c') || (key.escape && !filtering)) {
        quit()
        return
      }
      const event = keyEvent(input, key, filtering)
      if (event === undefined) clearNote()
      else send(event)
    },
    { isActive: !ended && state.confirming === 'none' },
  )
  // Declared after `useInput`, so it runs once Ink has bound the handler
  // (ADR-0012), and only once the screen is drawn at its terminal's own
  // size, so a key never meets a frame a pending resize is about to
  // replace; the ref keeps it to one call.
  const ready = useRef(false)
  useEffect(() => {
    if (ready.current) return
    if (stdout.columns !== columns || stdout.rows !== rows) return
    ready.current = true
    props.onReady?.()
  })

  const { stage } = state
  const place = stage.place
  const note = stage.stage === 'list' ? stage.note : undefined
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
  const filter = place.filter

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
      <Footer
        content={{
          keyHints: keyHintsFor(empty, filter),
          status: [],
          bottomLine: bottomLineOf(place, note),
        }}
        innerColumns={innerColumns}
        colour={colour}
        spaced
      />
    </Box>
  )
}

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
        rowHeadline(
          row.consultation.divinedAt,
          shownOnTerminal(row.consultation.query, 'one line'),
        ),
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
