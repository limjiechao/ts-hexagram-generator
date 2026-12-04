import type { LineValue } from '@hexagram/oracle/line-value'
import { Box, Text, useInput, useWindowSize, type Key } from 'ink'
import type { ReactElement } from 'react'

import {
  divinedAtHint,
  divinedAtPlaceholders,
  focusMarker,
  recordLabels,
  recordLine,
  recordTitle,
  transformationHint,
} from '#src/viewer/journal-wording.js'
import {
  flippedValue,
  lineValues,
  nextLine,
  steppedValue,
} from '#src/viewer/line-stepping.js'
import { QueryBox, useReadyOnce } from '#src/viewer/playback-boxes.js'
import type { FormField, RecordDraft } from '#src/viewer/record-flow.js'
import { useLatest } from '#src/viewer/use-latest.js'

export interface RecordFormProps {
  readonly draft: RecordDraft
  readonly colour: boolean
  /**
   * False while a confirmation is open: the form then hears no key. Once
   * `Enter` is taken the form gives way to the Readout, which shows the
   * keep and its outcome.
   */
  readonly active: boolean
  /**
   * Called with an edit of the draft after a key that types or sets
   * something, `Tab` and `Shift+Tab` among them, for the caller to apply to
   * its latest draft, so keys read together each meet the draft the one
   * before left.
   */
  readonly onEdit: (edit: (draft: RecordDraft) => RecordDraft) => void
  /** `Enter`, in any field; the caller checks the draft. */
  readonly onEnter: () => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * The Record a Consultation form (CLI manual, section 6.8), full-screen
 * below the `recordTitle` line: the Query, in the casting Viewers' Query
 * box; Divined At's date, time and UTC offset, each with its placeholder
 * while empty, and `divinedAtHint`; the Transformation's six Lines, Line 6
 * at the top, with `transformationHint`. The footer below it, the refusal
 * in its bottom line, is the caller's, as is cutting the form to the rows
 * there are. `Tab` and `Shift+Tab` move between the fields, wrapping; the
 * Transformation field takes the Line keys of `withLine`. `Escape` and
 * `Ctrl+C` are the caller's.
 *
 * Shared with Home, which reaches the same form (CLI manual, section 6.2),
 * so it takes no port and knows nothing of the list.
 */
export function RecordForm(props: RecordFormProps): ReactElement {
  const { draft, colour, active, onEdit, onEnter } = props
  const { columns } = useWindowSize()
  // The padding's two columns and the column kept beside the text, as the
  // Readout's screen keeps one for its scrollbar.
  const innerColumns = Math.max(1, columns - 3)
  // The draft as of the last render, so Enter goes to the field shown.
  const latestDraft = useLatest(draft)
  useInput(
    (input, key) => {
      if (key.tab) {
        onEdit((latest) => ({
          ...latest,
          focus: nextField(latest.focus, key.shift ? -1 : 1),
        }))
        return
      }
      if (key.escape || (key.ctrl && input === 'c')) return
      // The Query box takes the Query's own keys, its Enter among them.
      if (key.return) {
        if (latestDraft.current.focus !== 'query') onEnter()
        return
      }
      onEdit((latest) => edited(latest, input, key))
    },
    { isActive: active },
  )
  useReadyOnce(active, props.onReady)

  const grey = colour ? 'gray' : undefined
  const focused = (field: FormField | 'divinedAt'): boolean =>
    field === 'divinedAt'
      ? draft.focus === 'date' ||
        draft.focus === 'time' ||
        draft.focus === 'offset'
      : draft.focus === field
  const label = (
    field: FormField | 'divinedAt',
    text: string,
  ): ReactElement => (
    <Text bold={focused(field)}>
      {focused(field) ? focusMarker : indent}
      {text}
    </Text>
  )
  const part = (field: 'date' | 'time' | 'offset'): ReactElement => {
    const value = draft[field]
    const cursor = draft.focus === field ? fieldCursor : ''
    return value === '' ? (
      <Text>
        {cursor}
        <Text dimColor>{divinedAtPlaceholders[field]}</Text>
      </Text>
    ) : (
      <Text bold={draft.focus === field}>
        {value}
        {cursor}
      </Text>
    )
  }
  // Never shrunk, so a caller short of rows cuts it from its end.
  return (
    <Box flexDirection="column" flexShrink={0} paddingX={1} width={columns}>
      <Text bold color={grey} wrap="truncate-end">
        {recordTitle}
      </Text>
      <Text> </Text>
      {label('query', recordLabels.query)}
      <Box paddingLeft={indent.length}>
        <QueryBox
          draft={draft.query}
          editing={active && draft.focus === 'query'}
          innerColumns={Math.max(1, innerColumns - indent.length)}
          colour={colour}
          onDraft={(edit) => {
            onEdit((latest) => {
              const query = edit(latest.query)
              return query === latest.query ? latest : { ...latest, query }
            })
          }}
          onEnter={onEnter}
        />
      </Box>
      <Text> </Text>
      {label('divinedAt', recordLabels.divinedAt)}
      <Text>
        {indent}
        {part('date')}
        {partGap}
        {part('time')}
        {partGap}
        {part('offset')}
      </Text>
      <Text dimColor wrap="truncate-end">
        {indent}
        {divinedAtHint}
      </Text>
      <Text> </Text>
      {label('transformation', recordLabels.transformation)}
      {linePositionsTopDown.map((position) => {
        const chosen =
          draft.focus === 'transformation' && draft.line === position
        return (
          <Text key={position} bold={chosen}>
            {indent}
            {chosen ? focusMarker : indent}
            {recordLine(position, draft.lines[position - 1])}
          </Text>
        )
      })}
      <Text dimColor wrap="truncate-end">
        {indent}
        {transformationHint}
      </Text>
    </Box>
  )
}

/** Where no `focusMarker` stands: as wide, so every label lines up. */
const indent = ' '.repeat(focusMarker.length)

/** The cursor after the focused part of Divined At. */
const fieldCursor = '█'

/** The space between Divined At's three parts. */
const partGap = '   '

const linePositionsTopDown = [6, 5, 4, 3, 2, 1] as const

const fieldOrder: readonly FormField[] = [
  'query',
  'date',
  'time',
  'offset',
  'transformation',
]

/** The field `by` steps from `field` in Tab order, wrapping. */
function nextField(field: FormField, by: 1 | -1): FormField {
  const at = fieldOrder.indexOf(field)
  return fieldOrder[(at + by + fieldOrder.length) % fieldOrder.length] ?? field
}

/** What each part of Divined At takes, and its room. */
const partRules = {
  date: { taken: /^[\d-]$/u, room: 'YYYY-MM-DD'.length },
  time: { taken: /^[\d:]$/u, room: 'HH:MM'.length },
  offset: { taken: /^[\d:+-]$/u, room: '±HH:MM'.length },
} as const

/** The draft after a key in a field other than the Query. */
function edited(
  draft: RecordDraft,
  input: string,
  key: Pick<
    Key,
    | 'backspace'
    | 'delete'
    | 'upArrow'
    | 'downArrow'
    | 'leftArrow'
    | 'rightArrow'
    | 'ctrl'
    | 'meta'
  >,
): RecordDraft {
  const { focus } = draft
  if (focus === 'query') return draft
  if (focus === 'transformation') return withLine(draft, input, key)
  const text = draft[focus]
  if (key.backspace || key.delete)
    return text === ''
      ? draft
      : { ...draft, [focus]: [...text].slice(0, -1).join('') }
  if (key.ctrl || key.meta) return draft
  const rule = partRules[focus]
  // A key, or a pasted chunk, types only when every character is one the
  // part takes and all of it fits the part's room; otherwise nothing.
  const typed = [...input]
  if (
    typed.length === 0 ||
    typed.some((character) => !rule.taken.test(character)) ||
    [...text].length + typed.length > rule.room
  )
    return draft
  return { ...draft, [focus]: text + input }
}

/**
 * A key on the Transformation field, the Playground's Line keys (CLI
 * manual, section 6.8): `↑` and `↓` choose the Line, wrapping; `→` steps
 * it 7, 9, 8, 6 and `←` back, wrapping, an unset Line starting at 7 on `→`
 * and at 6 on `←`; `Space` flips a set Line; `6` to `9` set it and choose
 * the Line above, Line 6 staying chosen. With `Shift` an arrow acts as
 * itself. A pasted chunk of several characters sets nothing.
 */
function withLine(
  draft: RecordDraft,
  input: string,
  key: Pick<Key, 'upArrow' | 'downArrow' | 'leftArrow' | 'rightArrow'>,
): RecordDraft {
  const { line } = draft
  if (key.upArrow) return { ...draft, line: nextLine(line, 1) }
  if (key.downArrow) return { ...draft, line: nextLine(line, -1) }
  const current = draft.lines[line - 1]
  let value: LineValue | undefined
  let next = line
  if (key.rightArrow)
    value = current === undefined ? 7 : steppedValue(current, 1)
  else if (key.leftArrow)
    value = current === undefined ? 6 : steppedValue(current, -1)
  else if (input === ' ')
    value = current === undefined ? undefined : flippedValue(current)
  else {
    value = lineValues.find((each) => String(each) === input)
    if (line !== 6) next = nextLine(line, 1)
  }
  if (value === undefined) return draft
  const lines: [
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
    LineValue | undefined,
  ] = [...draft.lines]
  lines[line - 1] = value
  return { ...draft, lines, line: next }
}
