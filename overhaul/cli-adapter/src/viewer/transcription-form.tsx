import { Box, Text, useInput, useWindowSize } from 'ink'
import { useState, type ReactElement, type ReactNode } from 'react'

import {
  countOrder,
  transcriptionOf,
  type RoundTranscribed,
  type TranscriptionDraft,
} from '#src/viewer/physical-flow.js'
import { useReadyOnce } from '#src/viewer/playback-boxes.js'
import { Scrollbar } from '#src/viewer/readout-screen.js'
import { columnsOf, columnWindow, rowsOf } from '#src/viewer/terminal-text.js'
import {
  countPrompts,
  countRange,
  diagramLabels,
  goBackHint,
  missingStalksValue,
  physicalHelpHints,
  physicalHelpLines,
  physicalHelpTitle,
  roundResolved,
  roundResolvedWait,
  stripText,
  transcriptionStep,
  transcriptionTitle,
  verticalStatus,
  type CountName,
  type PhysicalHelpLine,
  type StripState,
} from '#src/viewer/viewer-wording.js'

/*
 * The Transcription form below the tabs (CLI manual, section 6.5; ADR-0011's
 * four-field entry): the title row; the diagram, the Round's stalks
 * branching into the left and right heap cards, each its piles of four,
 * Remainder and total, the Hung Stalk on the right, joining into the
 * counted stalks and the `MISSING STALKS` gauge; beside the cards the
 * prompt for the focused count, its hint, the count typed so far, and
 * one dot for each count; and the strip. Its rows are built pure and the
 * box pans with `<` and `>` on a terminal narrower than its natural width,
 * as today. It draws the same rows whether the counts are being typed or
 * the Round is resolved; while resolved the cards are highlighted and the
 * prompt gives way to `roundResolved`. As the legacy form's, the body is
 * centred in a wider box and the title on its own.
 */

export interface TranscriptionFormProps {
  readonly round: RoundTranscribed
  readonly draft: TranscriptionDraft
  /** What the strip names, from `transcribe`'s outcome on the draft. */
  readonly strip: StripState
  /** Whether the form shows the Round resolved. */
  readonly resolved: boolean
  readonly innerColumns: number
  readonly pan: number
  /** The run's `--manual-reveal-ms`, which a resolved Round names. */
  readonly revealMs: number
  readonly colour: boolean
  /**
   * Whether the form hears keys: false while a confirmation is open and
   * while the terminal is too short. Under the help it is not drawn.
   */
  readonly active: boolean
  /** An edit of the focused count, applied to the latest draft. */
  readonly onTyped: (edit: (typed: string) => string) => void
  readonly onMoved: (by: 1 | -1) => void
  readonly onEnter: () => void
  /** `Ctrl+R`. */
  readonly onRetract: () => void
  /** `?`. */
  readonly onHelp: () => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * The form. Its own keys: ASCII digits, typed into the focused count up to
 * its length (two for a pile count, one for a Remainder), a chunk holding
 * anything else typing nothing; `Backspace` and `Forward-Delete`; `Tab`
 * and `Shift+Tab`; `Enter`; `Ctrl+R`; `?`. It leaves every other key to
 * the screen, so `↑`, `↓` and the rest scroll the ledger and `<` and `>`
 * pan the form. While the Round is shown resolved it hears `Enter` and `?`
 * alone.
 */
export function TranscriptionForm(props: TranscriptionFormProps): ReactElement {
  const { resolved, innerColumns, pan, colour, active } = props
  useInput(
    (input, key) => {
      if (key.return) {
        props.onEnter()
        return
      }
      if (resolved) {
        if (input === '?' && !key.ctrl && !key.meta) props.onHelp()
        return
      }
      // The cursor always sits at the end of the count, so Forward-Delete
      // has nothing after it to take and takes the digit before it.
      if (key.backspace || key.delete) {
        props.onTyped(withoutLastDigit)
        return
      }
      if (key.tab) {
        props.onMoved(key.shift ? -1 : 1)
        return
      }
      if (key.ctrl && input === 'r') {
        props.onRetract()
        return
      }
      if (key.ctrl || key.meta) return
      if (input === '?') {
        props.onHelp()
        return
      }
      // A chunk of ASCII digits, one key or a paste, is typed; any other
      // chunk, even one mixing digits with anything else, types nothing.
      // A chunk longer than the count's room is refused by the flow.
      if (/^\d+$/u.test(input)) props.onTyped((latest) => latest + input)
    },
    { isActive: active },
  )
  useReadyOnce(active, props.onReady)

  const contentColumns = Math.max(1, innerColumns - borderColumns)
  const rows = transcriptionRows({
    round: props.round,
    draft: props.draft,
    strip: props.strip,
    resolved,
    cursor: active && !resolved,
    revealMs: props.revealMs,
    tones: tonesFor(colour),
    contentColumns,
  })
  return (
    <Box
      borderStyle="round"
      borderColor={colour ? 'gray' : undefined}
      width={innerColumns}
      flexShrink={0}
      flexDirection="column"
    >
      {rows.map((row, index) => (
        <Text key={index} wrap="truncate-end">
          {columnWindow(row, pan, contentColumns)}
        </Text>
      ))}
    </Box>
  )
}

/** A count less its last digit; an empty count stays empty. */
const withoutLastDigit = (typed: string): string => typed.slice(0, -1)

/**
 * The stalks the counts so far account for: each pile of four, both
 * Remainders and the Hung Stalk, an empty count taken as 0. The
 * `MISSING STALKS` gauge is the Round's stalks less these, and the strip's
 * `conservation` names them.
 */
export function countedStalks(draft: TranscriptionDraft): number {
  const counts = transcriptionOf(draft)
  return (
    4 * (counts.pilesLeft ?? 0) +
    (counts.remainderLeft ?? 0) +
    4 * (counts.pilesRight ?? 0) +
    (counts.remainderRight ?? 0) +
    1
  )
}

/**
 * The escape codes the form's rows carry, the legacy form's: a typed count
 * bold bright white, a computed value cyan, a failure and a pass bright
 * red and green. Without colour a count, a failure and a pass are bold
 * alone, their `✗` and `✓` marking the last two (ADR-0010), and a computed
 * value plain; dim and inverse carry no colour, so they stay.
 */
interface Tones {
  readonly failing: string
  readonly passing: string
  readonly typed: string
  readonly computed: string
  readonly dim: string
  readonly inverse: string
  readonly reset: string
}

const tonesFor = (colour: boolean): Tones => ({
  failing: colour ? '\u001B[1;91m' : '\u001B[1m',
  passing: colour ? '\u001B[1;92m' : '\u001B[1m',
  typed: colour ? '\u001B[1;97m' : '\u001B[1m',
  computed: colour ? '\u001B[36m' : '',
  dim: '\u001B[2m',
  inverse: '\u001B[7m',
  reset: '\u001B[0m',
})

/** `text` in `tone`, closed after it, so no tone runs into the next. */
const toned = (tone: string, text: string, tones: Tones): string =>
  tone === '' ? text : `${tone}${text}${tones.reset}`

/** The columns a box's border takes from its width, one each side. */
const borderColumns = 2

/*
 * The diagram's geometry, as today's: two heap cards side by side, each
 * a 17-column interior inside its border, four columns apart; the right
 * pane eight columns beyond them; the readouts above and below the cards
 * 22 columns wide, their values ending where the connectors' stubs point.
 */
const cardInterior = 17
const cardOuter = cardInterior + 2
const cardGap = 4
const diagramColumns = cardOuter * 2 + cardGap
const paneGap = 8
const labelColumns = 13
const valueColumns = 3
const readoutColumns = 22
const teeOffset = 1 + Math.floor((cardInterior - 1) / 2)
const leftTee = teeOffset
const rightTee = cardOuter + cardGap + teeOffset
const stub = readoutColumns - 1
const inputInterior = 13
/** The rows the strip may wrap onto, the form's last. */
const stripRowCount = 3

/** What a draw of the form takes. */
interface FormContent {
  readonly round: RoundTranscribed
  readonly draft: TranscriptionDraft
  readonly strip: StripState
  readonly resolved: boolean
  /** Whether the focused count shows the cursor. */
  readonly cursor: boolean
  readonly revealMs: number
  readonly tones: Tones
  /** The columns inside the border the body is centred in. */
  readonly contentColumns: number
}

/**
 * The form's rows inside its border, each as wide as the wider of its
 * natural size and the columns inside the border: the title, the Round's
 * stalks branching into the two heap cards with the right pane beside
 * them, the join into the counted stalks and the gauge, and the strip.
 * As the legacy form's, the body is centred in the columns inside the
 * border and the title on its own, either flush left when it does not
 * fit, where the form pans as before.
 */
function transcriptionRows(content: FormContent): readonly string[] {
  const { round, draft, strip, resolved, tones, contentColumns } = content
  const counted = countedStalks(draft)
  const gauge = gaugeOf(strip)
  const gaugeTone = gaugeToneOf(gauge, tones)
  const cards = cardRows(content)
  const pane = paneRows(content)
  const naturalColumns = transcriptionFormSize.columns - borderColumns
  const rowColumns = Math.max(contentColumns, naturalColumns)
  const centred = (columns: number): string =>
    ' '.repeat(Math.max(0, Math.floor((contentColumns - columns) / 2)))
  const bodyPad = centred(naturalColumns)
  const title =
    transcriptionTitle(round.line, round.round) +
    transcriptionStep(countOrder.indexOf(draft.focus) + 1)
  const body = [
    readoutRow(diagramLabels.roundStalks, String(round.stalks)),
    connectorRow('┌', '┐', '┴'),
    ...cards.map(
      (card, index) =>
        padTo(card, diagramColumns + paneGap) + (pane[index] ?? ''),
    ),
    connectorRow('└', '┘', '┬'),
    readoutRow(diagramLabels.counted, `- ${String(counted)}`),
    '─'.repeat(readoutColumns),
    readoutRow(
      diagramLabels.missing,
      toned(
        gaugeTone,
        missingStalksValue(round.stalks - counted, gauge),
        tones,
      ),
    ),
    '',
  ]
  // Inside its border, the form is the diagram and the right pane; the
  // strip, longer than they are wide when it names both Remainders, wraps
  // within its rows. A row is never empty, so each is drawn and the form
  // never shrinks.
  const stripRows = rowsOf(
    toned(stripTone(strip, tones), stripText(strip), tones),
    naturalColumns,
  )
  const strips = Array.from(
    { length: stripRowCount },
    (_, index) => bodyPad + (stripRows[index] ?? ''),
  )
  const last = strips.length - 1
  if (!resolved)
    strips[last] =
      padTo(strips[last] ?? '', rowColumns - goBackHint.length) + goBackHint
  return [
    centred(title.length) + toned(tones.dim, title, tones),
    '',
    ...body.map((row) => bodyPad + row),
    ...strips,
  ].map((row) => padTo(row, rowColumns))
}

/**
 * The gauge's mark, by the refusal rule alone: failing only when
 * `conservation` is the first check to fail, passing once every check
 * passes and while resolved, plain otherwise.
 */
function gaugeOf(strip: StripState): 'plain' | 'failing' | 'passing' {
  switch (strip.strip) {
    case 'conservation':
      return 'failing'
    case 'passes':
    case 'resolved':
      return 'passing'
    default:
      return 'plain'
  }
}

/** The gauge's tone, by its mark. */
function gaugeToneOf(
  gauge: 'plain' | 'failing' | 'passing',
  tones: Tones,
): string {
  if (gauge === 'failing') return tones.failing
  return gauge === 'passing' ? tones.passing : ''
}

/** The strip's tone: a failing check's, a pass's, or none for the placeholder. */
function stripTone(strip: StripState, tones: Tones): string {
  switch (strip.strip) {
    case 'complete':
      return ''
    case 'passes':
    case 'resolved':
      return tones.passing
    default:
      return tones.failing
  }
}

/** `text` right-aligned in `columns`, its escape codes taking none. */
function alignedRight(text: string, columns: number): string {
  return ' '.repeat(Math.max(0, columns - columnsOf(text))) + text
}

/** `text` followed by spaces to `columns`, its escape codes taking none. */
function padTo(text: string, columns: number): string {
  return text + ' '.repeat(Math.max(0, columns - columnsOf(text)))
}

/** A readout: its label, then its value ending at the readout's last column. */
function readoutRow(label: string, value: string): string {
  const gap = Math.max(1, readoutColumns - label.length - columnsOf(value))
  return `${label}${' '.repeat(gap)}${value}`
}

/**
 * The connector between the readouts and the cards: a corner over each
 * card's tee, a bar between them, and a stub under the readout's value.
 */
function connectorRow(left: string, right: string, stubGlyph: string): string {
  const cells = Array.from({ length: diagramColumns }, () => ' ')
  for (let column = leftTee + 1; column < rightTee; column += 1)
    cells[column] = '─'
  cells[leftTee] = left
  cells[rightTee] = right
  cells[stub] = stubGlyph
  return cells.join('')
}

/**
 * The two heap cards side by side, ten rows: the heading, the piles and
 * fours, their subtotal, the Remainder, the Hung Stalk on the right, and
 * the total. Each total counts an empty count as 0. While resolved the
 * cards are highlighted whole.
 */
function cardRows(content: FormContent): readonly string[] {
  const { draft, resolved, tones } = content
  const counts = transcriptionOf(draft)
  const left = heapCard(content, {
    heading: diagramLabels.leftHeap,
    piles: 'pilesLeft',
    remainder: 'remainderLeft',
    hungStalk: false,
    subtotal: fours(counts.pilesLeft),
    total: fours(counts.pilesLeft) + (counts.remainderLeft ?? 0),
  })
  const right = heapCard(content, {
    heading: diagramLabels.rightHeap,
    piles: 'pilesRight',
    remainder: 'remainderRight',
    hungStalk: true,
    subtotal: fours(counts.pilesRight),
    total: fours(counts.pilesRight) + (counts.remainderRight ?? 0) + 1,
  })
  return left.map((row, index) => {
    const both = `${row}${' '.repeat(cardGap)}${right[index] ?? ''}`
    return resolved ? toned(tones.passing, both, tones) : both
  })
}

/** The stalks a heap's piles of four hold, an empty count taken as 0. */
const fours = (piles: number | undefined): number => 4 * (piles ?? 0)

/** One heap card's ten rows. */
function heapCard(
  content: FormContent,
  heap: {
    readonly heading: string
    readonly piles: CountName
    readonly remainder: CountName
    readonly hungStalk: boolean
    readonly subtotal: number
    readonly total: number
  },
): readonly string[] {
  const { resolved, tones } = content
  // While resolved the card is highlighted whole, so nothing inside it
  // opens a tone of its own that would close the highlight early.
  const quiet = (text: string): string =>
    resolved ? text : toned(tones.dim, text, tones)
  const computed = (value: number): string =>
    resolved ? String(value) : toned(tones.computed, String(value), tones)
  const field = (label: string, value: string): string =>
    `│${quiet(label.padEnd(labelColumns))}${alignedRight(value, valueColumns)}${' '.repeat(cardInterior - labelColumns - valueColumns)}│`
  const separator = `│  ${'─'.repeat(cardInterior - 4)}  │`
  const headingText = `── ${heap.heading} `
  const half = Math.floor((cardInterior - 1) / 2)
  return [
    `┌${headingText}${'─'.repeat(cardInterior - headingText.length)}┐`,
    field(`  ${diagramLabels.piles}`, countCell(content, heap.piles)),
    field(`  ${diagramLabels.fours}`, quiet('× 4')),
    separator,
    field(`  ${diagramLabels.subtotal}`, computed(heap.subtotal)),
    field(
      `  ${diagramLabels.remainder}`,
      `+ ${countCell(content, heap.remainder)}`,
    ),
    heap.hungStalk
      ? field(`  ${diagramLabels.hungStalk}`, quiet('+ 1'))
      : `│${' '.repeat(cardInterior)}│`,
    separator,
    field(`  ${diagramLabels.total}`, computed(heap.total)),
    `└${'─'.repeat(half)}┬${'─'.repeat(cardInterior - 1 - half)}┘`,
  ]
}

/**
 * The form's rows and natural columns, border included: the same for every
 * Round, so the tabs never jump. Its rows leave the ledger at least one
 * row on a 34-row terminal with a one-row Query (ADR-0010).
 */
export const transcriptionFormSize: {
  readonly rows: number
  readonly columns: number
} = { rows: 24, columns: 97 }

/** The help, a screen of its own in place of the casting screen. */
export interface PhysicalHelpProps {
  readonly colour: boolean
  /**
   * A confirmation, drawn under the title in place of the text, which then
   * hears no key and opens again at its top once it closes.
   */
  readonly confirmation?: ReactNode
  /**
   * `?`. `Escape` closes it too, but is the Viewer's to hear, since the
   * screen hears it while the help holds every other key.
   */
  readonly onClose: () => void
  /** Called each time its text has its key handler bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * The help, as a Readout scrolls: `physicalHelpTitle` bold and grey, then
 * the text windowed to the terminal's rows less two beside the scrollbar,
 * then `physicalHelpHints` dim, with the scroll status when the text
 * overflows. No border, one column of padding, and drawn at any height.
 */
export function PhysicalHelp(props: PhysicalHelpProps): ReactElement {
  const { columns } = useWindowSize()
  return (
    <Box width={columns} paddingX={1} flexDirection="column">
      <Text bold color={props.colour ? 'gray' : undefined} wrap="truncate-end">
        {physicalHelpTitle}
      </Text>
      {props.confirmation ?? (
        <HelpText
          colour={props.colour}
          onClose={props.onClose}
          onReady={props.onReady}
        />
      )}
    </Box>
  )
}

/**
 * The help's text and key line. `↑`, `↓`, `PgUp`, `PgDn`, `g` and `G`
 * scroll it; it holds every key but `Ctrl+C` and `Escape`.
 */
function HelpText(
  props: Omit<PhysicalHelpProps, 'confirmation'>,
): ReactElement {
  const { colour } = props
  const { columns, rows } = useWindowSize()
  // The padding each side and the scrollbar; the title and the key line.
  const textColumns = Math.max(1, columns - 3)
  const viewportRows = Math.max(1, rows - 2)
  const lines = physicalHelpLines.flatMap((line) => helpRows(line, textColumns))
  const lastTop = Math.max(0, lines.length - viewportRows)
  const [top, setTop] = useState(0)
  useInput((input, key) => {
    if (input === '?') {
      props.onClose()
      return
    }
    const page = Math.max(1, viewportRows - 1)
    const by = (moved: number): void => {
      setTop((latest) => Math.min(lastTop, Math.max(0, latest + moved)))
    }
    if (key.upArrow) by(-1)
    else if (key.downArrow) by(1)
    else if (key.pageUp) by(-page)
    else if (key.pageDown) by(page)
    else if (key.home || input === 'g') setTop(0)
    else if (key.end || input === 'G') setTop(lastTop)
  })
  useReadyOnce(true, props.onReady)

  const shown = Math.min(top, lastTop)
  const last = Math.min(shown + viewportRows, lines.length)
  const status =
    lines.length > viewportRows
      ? `   ${verticalStatus(shown + 1, last, lines.length)}`
      : ''
  return (
    <>
      <Box height={viewportRows} flexShrink={0}>
        <Box width={textColumns} flexDirection="column" overflow="hidden">
          {lines.slice(shown, last).map((row, index) => (
            <Text
              key={index}
              bold={row.style === 'heading'}
              color={colour ? helpColours[row.style] : undefined}
            >
              {row.text === '' ? ' ' : row.text}
            </Text>
          ))}
        </Box>
        <Box width={1} flexShrink={0}>
          <Scrollbar
            row={shown}
            rows={lines.length}
            viewportRows={viewportRows}
          />
        </Box>
      </Box>
      <Text dimColor wrap="truncate-end">
        {physicalHelpHints}
        {status}
      </Text>
    </>
  )
}

type HelpStyle = 'plain' | 'heading' | 'closing'

/** Headings bold bright white, the closing lines grey, as the legacy guide's. */
const helpColours: Readonly<Record<HelpStyle, string | undefined>> = {
  plain: undefined,
  heading: 'whiteBright',
  closing: 'gray',
}

/** A help line's rows at `width`, each with its line's style. */
function helpRows(
  line: PhysicalHelpLine,
  width: number,
): readonly { readonly text: string; readonly style: HelpStyle }[] {
  const styled = (text: string, style: HelpStyle) =>
    rowsOf(text, width).map((row) => ({ text: row, style }))
  if (typeof line === 'string') return styled(line, 'plain')
  if ('quotation' in line) return []
  if ('heading' in line) return styled(line.heading, 'heading')
  return styled(line.closing, 'closing')
}

/**
 * A count's cell in its card: the digits typed, or `?` while empty, in
 * the typed tone; the focused count inverse, a space holding its place
 * while it is empty. While resolved each is plain, inside the highlight.
 */
function countCell(content: FormContent, count: CountName): string {
  const { draft, resolved, tones } = content
  const typed = draft.counts[count]
  if (resolved) return typed === '' ? '?' : typed
  if (draft.focus !== count)
    return toned(tones.typed, typed === '' ? '?' : typed, tones)
  return toned(tones.inverse, typed === '' ? ' ' : typed, tones)
}

/**
 * The right pane beside the cards, row for row, nothing beside their
 * headings: the prompt for the focused count beside `Piles`, its
 * range dim beside `Fours`, the count typed so far in its box from
 * `Subtotal` to the Hung Stalk's row, and one dot for each count, filled up
 * to the focused one, beside `Total`. While resolved, `roundResolved` and
 * `roundResolvedWait` beside `Piles` and `Fours`.
 */
function paneRows(content: FormContent): readonly string[] {
  const { round, draft, resolved, cursor, revealMs, tones } = content
  if (resolved) return ['', roundResolved, roundResolvedWait(revealMs)]
  const typed = draft.counts[draft.focus]
  const caret = cursor ? toned(tones.inverse, ' ', tones) : ' '
  const step = countOrder.indexOf(draft.focus)
  return [
    '',
    countPrompts[draft.focus],
    toned(tones.dim, countRange(draft.focus, round.stalks), tones),
    '',
    `┌${'─'.repeat(inputInterior)}┐`,
    `│${padTo(` ${typed}${caret}`, inputInterior)}│`,
    `└${'─'.repeat(inputInterior)}┘`,
    '',
    countOrder.map((_, index) => (index <= step ? '●' : '○')).join(' '),
  ]
}
