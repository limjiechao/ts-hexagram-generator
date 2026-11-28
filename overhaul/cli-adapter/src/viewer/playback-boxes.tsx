import { Box, Text, useInput } from 'ink'
import { useEffect, useRef, useState, type ReactElement } from 'react'

import { centre, textWidth } from '#src/readout/text-width.js'
import type { RoundShown } from '#src/viewer/automatic-flow.js'
import { columnWindow, rowsOf } from '#src/viewer/terminal-text.js'
import {
  queryPlaceholder,
  sliderHeaps,
  sliderTitle,
  typedRevealHeading,
  typedRevealPick,
  typedRevealRound,
  typedRevealSkip,
} from '#src/viewer/viewer-wording.js'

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
   * Called with an edit of the draft after a printable key or `Backspace`,
   * for the caller to apply to its latest draft, so keys read together each
   * meet the draft the one before left; `Escape` and every `Ctrl` key are
   * left to the screen.
   */
  readonly onDraft: (edit: (draft: string) => string) => void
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
      // The cursor always sits at the end of the draft, so Forward-Delete
      // has nothing after it to take and takes the character before it.
      if (key.backspace || key.delete) {
        props.onDraft(withoutLastCharacter)
        return
      }
      if (key.escape || key.ctrl || key.meta) return
      const typed = [...input].length > 1 ? pasted(input) : input
      // Every other key that types nothing (Tab, the arrows, the page keys)
      // comes as no input or a control character, and is the screen's.
      if (typed !== '' && !/\p{Cc}/u.test(typed))
        props.onDraft((latest) => latest + typed)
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

/**
 * A chunk of more than one character, as a paste comes, typed on the
 * Query's one line: each run of line breaks and each tab becomes one space,
 * and every other control character is dropped.
 */
function pasted(chunk: string): string {
  return chunk
    .replaceAll(/[\r\n]+/gu, ' ')
    .replaceAll('\t', ' ')
    .replaceAll(/\p{Cc}/gu, '')
}

/** A draft less its last character; an empty draft stays empty. */
const withoutLastCharacter = (draft: string): string =>
  [...draft].slice(0, -1).join('')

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
  const { round, stepMs, settledHoldMs, innerColumns, pan, colour, active } =
    props
  const { min, max } = round.validPicks
  const settling = settlingStepOf(round, Math.ceil(props.bounceMs / stepMs))
  // The step taken, kept in a ref too so the timers read and advance it
  // without waiting for a render.
  const [step, setStep] = useState(0)
  const stepRef = useRef(0)
  const shownRef = useRef(false)
  const onShown = useLatest(props.onShown)

  useEffect(() => {
    if (!active) return
    let hold: ReturnType<typeof setTimeout> | undefined
    const holdThenShow = (): void => {
      hold = setTimeout(() => {
        if (shownRef.current) return
        shownRef.current = true
        onShown.current()
      }, settledHoldMs)
    }
    // Stopped by a confirmation and started again, the wait cut short starts
    // again in full: the next step, or the whole hold.
    if (stepRef.current >= settling) {
      holdThenShow()
      return () => {
        clearTimeout(hold)
      }
    }
    const sweep = setInterval(() => {
      stepRef.current += 1
      setStep(stepRef.current)
      if (stepRef.current < settling) return
      clearInterval(sweep)
      holdThenShow()
    }, stepMs)
    return () => {
      clearInterval(sweep)
      clearTimeout(hold)
    }
  }, [active, settling, stepMs, settledHoldMs, onShown])

  useInput(
    (input, key) => {
      if (input === ' ' && !key.ctrl && !key.meta) props.onSkip()
    },
    { isActive: active },
  )
  useReadyOnce(active, props.onReady)

  const settled = step >= settling
  const heaps = sliderHeaps(
    round.stalks,
    settled
      ? { settled, leftHeap: round.pick, rightHeap: round.stalks - round.pick }
      : { settled, glyph: turningGlyphs[step % turningGlyphs.length] ?? '' },
  )
  const rows = [
    sliderTitle(round.line, round.round),
    '',
    sliderBar(sweptTo(step, min, max), min, max),
    '',
    heaps,
  ]
  const contentColumns = Math.max(1, innerColumns - borderColumns)
  const drawnColumns = Math.max(contentColumns, ...rows.map(textWidth))
  return (
    <Box
      borderStyle="round"
      borderColor={colour ? 'gray' : undefined}
      width={innerColumns}
      flexShrink={0}
      flexDirection="column"
    >
      {rows.map((row, index) => (
        <Text key={index} bold={index === 0} wrap="truncate-end">
          {columnWindow(centre(row, drawnColumns), pan, contentColumns)}
        </Text>
      ))}
    </Box>
  )
}

/** The columns a box's border takes from its width, one each side. */
const borderColumns = 2

/** The rows a box's border takes, one above and one below. */
const borderRows = 2

/**
 * The rows and the whole width the settling slider takes for a Round, its
 * border included: wider than the terminal, the box pans.
 */
export function settlingSliderSize(round: RoundShown): {
  readonly rows: number
  readonly columns: number
} {
  const { min, max } = round.validPicks
  const widest = Math.max(
    textWidth(sliderTitle(round.line, round.round)),
    textWidth(sliderBar(min, min, max)),
    textWidth(
      sliderHeaps(round.stalks, { settled: false, glyph: turningGlyphs[0] }),
    ),
  )
  return { rows: 5 + borderRows, columns: widest + borderColumns }
}

/** The glyphs each heap turns through while the slider moves, as today. */
const turningGlyphs = [
  '⠋',
  '⠙',
  '⠹',
  '⠸',
  '⠼',
  '⠴',
  '⠦',
  '⠧',
  '⠇',
  '⠏',
] as const

/** The bar of valid Picks, `█` on the cursor's, between `▕` and `▏`. */
function sliderBar(cursor: number, min: number, max: number): string {
  const before = cursor - min
  return `▕${'░'.repeat(before)}█${'░'.repeat(max - cursor)}▏`
}

/**
 * Where the cursor sits after `step` steps over `[min, max]`: at `min`
 * first, one cell a step towards `max`, turning back at each end without
 * passing it.
 */
function sweptTo(step: number, min: number, max: number): number {
  const span = max - min
  if (span <= 0) return min
  const phase = step % (span * 2)
  return min + (phase <= span ? phase : span * 2 - phase)
}

/**
 * The step the slider settles at: the first, once `bounceSteps` have been
 * taken, at which its sweep is on the Round's Pick, so it never jumps
 * there. A sweep there and back passes every valid Pick.
 */
function settlingStepOf(round: RoundShown, bounceSteps: number): number {
  const { min, max } = round.validPicks
  const period = Math.max(1, (max - min) * 2)
  for (let step = bounceSteps; step < bounceSteps + period; step += 1)
    if (sweptTo(step, min, max) === round.pick) return step
  return bounceSteps
}

/**
 * A ref always holding the latest `value`, so a timer reads the caller's
 * latest callback without starting again when its identity changes.
 */
function useLatest<Value>(value: Value): { readonly current: Value } {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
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
  const { round, revealMs, innerColumns, active } = props
  const [appeared, setAppeared] = useState(false)
  const onShown = useLatest(props.onShown)

  useEffect(() => {
    if (!active || appeared) return
    // Stopped by a confirmation and started again, the pause starts again
    // in full.
    const pause = setTimeout(() => {
      setAppeared(true)
      onShown.current()
    }, revealMs)
    return () => {
      clearTimeout(pause)
    }
  }, [active, appeared, revealMs, onShown])

  useInput(
    (input, key) => {
      if (input === ' ' && !key.ctrl && !key.meta) props.onSkip()
    },
    { isActive: active },
  )
  useReadyOnce(active, props.onReady)

  const rows = [
    typedRevealHeading,
    appeared
      ? typedRevealPick(round.line, round.round, round.pick)
      : typedRevealRound(round.line, round.round),
    typedRevealSkip,
  ]
  return (
    <Box
      borderStyle="round"
      width={innerColumns}
      flexShrink={0}
      flexDirection="column"
    >
      {rows.map((row, index) => (
        <Text key={index} bold={index === 0} wrap="truncate-end">
          {row}
        </Text>
      ))}
    </Box>
  )
}

/** The rows the typed reveal takes: its three and its border's two. */
export const typedRevealRows: number = 3 + borderRows
