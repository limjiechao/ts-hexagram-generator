import { Box, Text, useInput } from 'ink'
import { useEffect, useRef, type ReactElement } from 'react'

import type { RoundShown } from '#src/viewer/automatic-flow.js'
import { rowsOf } from '#src/viewer/terminal-text.js'
import { queryPlaceholder } from '#src/viewer/viewer-wording.js'

/*
 * The boxes the Viewer draws for the Query and below the tabs while
 * Automatic Division plays back (CLI manual, section 6.3). Each is bound to
 * the keys it takes only while `active`, so a confirmation holds the keys
 * alone, and calls `onReady` once its key handler is bound (ADR-0012).
 */

export interface QueryBoxProps {
  readonly draft: string
  /** False once the Query is entered: the box then shows it, unchangeable. */
  readonly editing: boolean
  readonly innerColumns: number
  readonly colour: boolean
  /**
   * Called with the draft after a printable key or `Backspace`; `Escape`
   * and every `Ctrl` key are left to the screen.
   */
  readonly onDraft: (draft: string) => void
  /** `Enter`, blank Query or not; the flow refuses a blank one. */
  readonly onEnter: () => void
  readonly onReady?: () => void
}

/**
 * The Query box: a `▌` bar before each wrapped line, the draft with a
 * cursor, or the placeholder, dimmed, while it is empty. A Query is typed
 * on one line; `q` and `Space` are typed like any other key.
 */
export function QueryBox(props: QueryBoxProps): ReactElement {
  const { draft, editing, innerColumns, colour, onReady } = props
  useInput(
    (input, key) => {
      if (key.return) {
        props.onEnter()
        return
      }
      if (key.backspace || key.delete) {
        if (draft !== '') props.onDraft([...draft].slice(0, -1).join(''))
        return
      }
      if (key.escape || key.ctrl || key.meta) return
      // Every other key that types nothing (Tab, the arrows, the page keys)
      // comes as no input or a control character, and is the screen's.
      if (input !== '' && !/\p{Cc}/u.test(input)) props.onDraft(draft + input)
    },
    { isActive: editing },
  )
  useReadyOnce(editing, onReady)

  const empty = draft === ''
  const cursor = editing ? <Text inverse> </Text> : null
  const rows = queryRowsOf(draft, innerColumns)
  return (
    <Box flexDirection="column">
      {rows.map((row, index) => (
        <Text key={index} wrap="truncate-end">
          <Text dimColor>{queryBar}</Text>
          {empty && index === 0 ? cursor : null}
          {empty ? (
            <Text dimColor>{row}</Text>
          ) : (
            <Text bold color={colour ? 'whiteBright' : undefined}>
              {row}
            </Text>
          )}
          {!empty && index === rows.length - 1 ? cursor : null}
        </Text>
      ))}
    </Box>
  )
}

/** The bar before each of the Query box's rows. */
const queryBar = '▌ '

/**
 * The Query box's rows at `innerColumns`: the draft, or the placeholder
 * while it is empty, wrapped inside the bar with a column kept for the
 * cursor.
 */
function queryRowsOf(draft: string, innerColumns: number): readonly string[] {
  const width = Math.max(1, innerColumns - queryBar.length - 1)
  return rowsOf(draft === '' ? queryPlaceholder : draft, width)
}

/**
 * The rows the Query box takes at `innerColumns`, for the Query slot above
 * the tabs, so the box is never cut.
 */
export function queryBoxRows(draft: string, innerColumns: number): number {
  return queryRowsOf(draft, innerColumns).length
}

/**
 * Calls `onReady` once, the first time `bound` is true. Called after the
 * box's `useInput`, so its effect runs once Ink has bound the key handler
 * (ADR-0012); the ref keeps it to one call however often `onReady`'s
 * identity changes.
 */
function useReadyOnce(bound: boolean, onReady: (() => void) | undefined): void {
  const ready = useRef(false)
  useEffect(() => {
    if (ready.current || !bound) return
    ready.current = true
    onReady?.()
  })
}

export interface SettlingSliderProps {
  readonly round: RoundShown
  /** The time of one step, from `sliderStepMs`. */
  readonly stepMs: number
  /** How long it moves before it may settle (`--cast-bounce-ms`). */
  readonly bounceMs: number
  /** How long the settled heaps stay before `onShown`. */
  readonly settledHoldMs: number
  readonly innerColumns: number
  /** The box's pan, which `<` and `>` move on a narrow terminal. */
  readonly pan: number
  readonly colour: boolean
  /** False while a confirmation is open: the slider stops and hears nothing. */
  readonly active: boolean
  /** The Round is shown: the slider has settled on its Pick and held. */
  readonly onShown: () => void
  /** `Space`. */
  readonly onSkip: () => void
  readonly onReady?: () => void
}

/**
 * The settling slider: a bar of the Round's valid Picks with a cursor that
 * sweeps it end to end, one step at a time, showing no number while it
 * moves; once `bounceMs` has passed, it settles where its sweep next
 * passes the machine's Pick, never jumping there, and the heaps appear
 * under it. A box wider than the terminal pans.
 */
export function SettlingSlider(props: SettlingSliderProps): ReactElement {
  return <Text>{`not built: ${String(props.round.pick)}`}</Text>
}

export interface TypedRevealProps {
  readonly round: RoundShown
  /** The pause before the Pick appears (`--cast-reveal-ms`). */
  readonly revealMs: number
  readonly innerColumns: number
  /** False while a confirmation is open: the pause stops and hears nothing. */
  readonly active: boolean
  /** The Pick has appeared: the Round is shown. */
  readonly onShown: () => void
  /** `Space`. */
  readonly onSkip: () => void
  readonly onReady?: () => void
}

/**
 * The typed reveal, with typed input in place of the slider (CLI manual,
 * section 2): three rows, the heading, the Round with its Pick once it
 * appears, and how to skip. Nothing moves, so a screen reader or a script
 * is never left watching an animation (ADR-0010, ADR-0044).
 */
export function TypedReveal(props: TypedRevealProps): ReactElement {
  return <Text>{`not built: ${String(props.round.pick)}`}</Text>
}
