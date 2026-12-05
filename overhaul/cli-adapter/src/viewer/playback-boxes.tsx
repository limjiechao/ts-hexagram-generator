import { Box, Text, useInput } from 'ink'
import { useEffect, useRef, useState, type ReactElement } from 'react'

import {
  invalidPickLine,
  pickPrompt,
} from '#src/commands/plain-casting-wording.js'
import { wording } from '#src/readout/readout-sections.js'
import { shownOnTerminal } from '#src/readout/terminal-safe.js'
import { centre, textWidth } from '#src/readout/text-width.js'
import type { RoundShown } from '#src/viewer/automatic-flow.js'
import { columnWindow, rowsOf } from '#src/viewer/terminal-text.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  queryPlaceholder,
  sliderHeaps,
  sliderTitle,
  sweepingSliderTitle,
  typedPickHeading,
  typedRevealHeading,
  typedRevealRound,
  typedRevealSkip,
} from '#src/viewer/viewer-wording.js'
import type { RoundAwaited } from '#src/viewer/virtual-flow.js'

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
export function pasted(chunk: string): string {
  return chunk
    .replaceAll(/[\r\n]+/gu, ' ')
    .replaceAll('\t', ' ')
    .replaceAll(/\p{Cc}/gu, '')
}

/** A draft less its last character; an empty draft stays empty. */
export const withoutLastCharacter = (draft: string): string =>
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
 * The Query block above a full-screen Readout's tabs, the same on every
 * one: `QUERY:`, bold and grey, a blank row, then the Query box (CLI
 * manual, section 5).
 */
export function QueryBlock(props: QueryBoxProps): ReactElement {
  return (
    <>
      <Text bold color={props.colour ? 'gray' : undefined}>
        {`${wording.query}:`}
      </Text>
      <Box height={1} />
      <QueryBox {...props} />
    </>
  )
}

/** The rows `QueryBlock` takes at `innerColumns`, its box never cut. */
export function queryBlockRows(draft: string, innerColumns: number): number {
  return queryHeadingRows + queryBoxRows(draft, innerColumns)
}

/** The Query block's rows above the box: `QUERY:` and a blank. */
const queryHeadingRows = 2

/**
 * The Query block of a Consultation already kept, unchangeable: its Query
 * as a terminal may be given it, a Query of several lines in full, each
 * line and each wrapped row with its own `▌` (CLI manual, section 3).
 */
export function KeptQueryBlock(props: {
  readonly query: string
  readonly innerColumns: number
  readonly colour: boolean
}): ReactElement {
  return (
    <QueryBlock
      draft={shownOnTerminal(props.query, 'kept')}
      editing={false}
      innerColumns={props.innerColumns}
      colour={props.colour}
      onDraft={unchangeable}
      onEnter={unchangeable}
    />
  )
}

/** The rows `KeptQueryBlock` takes at `innerColumns`. */
export function keptQueryBlockRows(
  query: string,
  innerColumns: number,
): number {
  return queryBlockRows(shownOnTerminal(query, 'kept'), innerColumns)
}

/** A kept Query's box never edits: it is bound to no key. */
const unchangeable = (): void => undefined

/**
 * Calls `onReady` once, the first time `bound` is true. Called after the
 * box's `useInput`, so its effect runs once Ink has bound the key handler
 * (ADR-0012); the ref keeps it to one call however often `onReady`'s
 * identity changes.
 */
export function useReadyOnce(
  bound: boolean,
  onReady: (() => void) | undefined,
): void {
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
      ? {
          settled,
          leftHeap: round.pick,
          rightHeap: round.stalks - 1 - round.pick,
        }
      : turningHeaps(step),
  )
  return (
    <SliderBox
      rows={[
        sliderTitle(round.line, round.round),
        '',
        sliderBar(sweptTo(step, min, max), min, max),
        '',
        heaps,
      ]}
      innerColumns={innerColumns}
      pan={pan}
      colour={colour}
    />
  )
}

/**
 * A slider's box: its five rows, the title dim, each centred on the
 * widest and panned, inside a round border.
 */
function SliderBox(props: {
  readonly rows: readonly string[]
  readonly innerColumns: number
  readonly pan: number
  readonly colour: boolean
}): ReactElement {
  const { rows, innerColumns, pan, colour } = props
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
        <Text key={index} dimColor={index === 0} wrap="truncate-end">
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
  return sliderSize(sliderTitle(round.line, round.round), round)
}

/** A slider's rows and whole width, by its title and its Round's bar. */
function sliderSize(
  title: string,
  round: Pick<RoundShown, 'stalks' | 'validPicks'>,
): { readonly rows: number; readonly columns: number } {
  const { min, max } = round.validPicks
  const widest = Math.max(
    textWidth(title),
    textWidth(sliderBar(min, min, max)),
    textWidth(sliderHeaps(round.stalks, turningHeaps(0))),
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

/**
 * The heaps' glyphs at `step`: the left turning forward, the right
 * backward, both at the first glyph at step 0, as today.
 */
function turningHeaps(step: number): {
  readonly settled: false
  readonly leftGlyph: string
  readonly rightGlyph: string
} {
  const { length } = turningGlyphs
  return {
    settled: false,
    leftGlyph: turningGlyphs[step % length] ?? '',
    rightGlyph: turningGlyphs[(length - (step % length)) % length] ?? '',
  }
}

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

export interface TypedRevealProps {
  readonly round: RoundShown
  /**
   * The pause before the Round is shown, its Pick then appearing in the
   * Casting tab's ledger (`--cast-reveal-ms`).
   */
  readonly revealMs: number
  readonly innerColumns: number
  /** False while a confirmation is open: the pause stops and hears nothing. */
  readonly active: boolean
  /** The pause is over: the Round is shown. */
  readonly onShown: () => void
  /** `Space`. */
  readonly onSkip: () => void
  readonly onReady?: () => void
}

/**
 * The typed reveal, with typed input in place of the slider (CLI manual,
 * section 2): three rows, the heading, the Round, and how to skip. The
 * Pick is never named here: once the pause is over the Round is shown and
 * its Pick appears in the Casting tab's ledger. Nothing moves, so a screen reader or a script
 * is never left watching an animation (ADR-0010).
 */
export function TypedReveal(props: TypedRevealProps): ReactElement {
  const { round, revealMs, innerColumns, active } = props
  const shownRef = useRef(false)
  const onShown = useLatest(props.onShown)

  useEffect(() => {
    if (!active || shownRef.current) return
    // Stopped by a confirmation and started again, the pause starts again
    // in full.
    const pause = setTimeout(() => {
      shownRef.current = true
      onShown.current()
    }, revealMs)
    return () => {
      clearTimeout(pause)
    }
  }, [active, revealMs, onShown])

  useInput(
    (input, key) => {
      if (input === ' ' && !key.ctrl && !key.meta) props.onSkip()
    },
    { isActive: active },
  )
  useReadyOnce(active, props.onReady)

  const rows = [
    typedRevealHeading,
    typedRevealRound(round.line, round.round),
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

/*
 * The boxes below the tabs while the user makes Virtual Division's
 * Divisions (CLI manual, section 6.4). The sweeping slider shares the
 * settling slider's bar, sweep, turning glyphs and heaps row, the same
 * drawing of a Round; only who stops the cursor differs.
 */

export interface SweepingSliderProps {
  readonly round: RoundAwaited
  /** The time of one step, from `sliderStepMs`. */
  readonly stepMs: number
  /**
   * The Pick `Space` made, once made: the cursor stays on it and the heaps
   * show it. Undefined while the cursor sweeps.
   */
  readonly pick: number | undefined
  /** How long the Pick's heaps stay before `onShown`. */
  readonly pickShownMs: number
  readonly innerColumns: number
  /** The box's pan, which `<` and `>` move on a narrow terminal. */
  readonly pan: number
  readonly colour: boolean
  /**
   * False while a confirmation is open: the cursor stops, or the Pick's
   * while stops, and the box hears nothing.
   */
  readonly active: boolean
  /**
   * `Space` while the cursor sweeps, with the Pick it stands on as drawn;
   * it gives `false` when the Pick was not taken, as when a confirmation
   * is opening, and `Space` is then heard again.
   */
  readonly onPick: (pick: number) => boolean | void
  /** The Pick has been shown for its while. */
  readonly onShown: () => void
  readonly onReady?: () => void
}

/**
 * The sweeping slider: a bar of the Round's valid Picks with a cursor that
 * sweeps it end to end, from the lowest, one step at a time, turning back
 * at each end, showing no number while it moves. `Space` makes the
 * Division where the cursor stands as drawn; the cursor then stays and the
 * heaps appear under it for `pickShownMs`, a second `Space` doing nothing.
 * Stopped by a confirmation and started again, the cursor goes on from
 * where it stood, and the Pick's while starts again in full. A box wider
 * than the terminal pans.
 */
export function SweepingSlider(props: SweepingSliderProps): ReactElement {
  const {
    round,
    stepMs,
    pick,
    pickShownMs,
    innerColumns,
    pan,
    colour,
    active,
  } = props
  const { min, max } = round.validPicks
  // The step taken, kept in a ref too so the timer reads and advances it
  // without waiting for a render.
  const [step, setStep] = useState(0)
  const stepRef = useRef(0)
  // Set once `Space` has made a Division that was taken: a second `Space`,
  // even in the same chunk or before the Pick comes back, makes none.
  const pickedRef = useRef(false)
  const shownRef = useRef(false)
  const onShown = useLatest(props.onShown)
  const shown = pick !== undefined

  useEffect(() => {
    if (!active || shown) return
    const sweep = setInterval(() => {
      stepRef.current += 1
      setStep(stepRef.current)
    }, stepMs)
    return () => {
      clearInterval(sweep)
    }
  }, [active, shown, stepMs])

  useEffect(() => {
    if (!active || !shown || shownRef.current) return
    // Stopped by a confirmation and started again, the while starts again
    // in full.
    const hold = setTimeout(() => {
      shownRef.current = true
      onShown.current()
    }, pickShownMs)
    return () => {
      clearTimeout(hold)
    }
  }, [active, shown, pickShownMs, onShown])

  const cursor = pick ?? sweptTo(step, min, max)
  useInput(
    (input, key) => {
      if (key.ctrl || key.meta || !/^ +$/u.test(input)) return
      if (pickedRef.current || shown) return
      pickedRef.current = props.onPick(cursor) !== false
    },
    { isActive: active },
  )
  useReadyOnce(active, props.onReady)

  const heaps = sliderHeaps(
    round.stalks,
    shown
      ? { settled: true, leftHeap: pick, rightHeap: round.stalks - 1 - pick }
      : turningHeaps(step),
  )
  return (
    <SliderBox
      rows={[
        sweepingSliderTitle(round.line, round.round),
        '',
        sliderBar(cursor, min, max),
        '',
        heaps,
      ]}
      innerColumns={innerColumns}
      pan={pan}
      colour={colour}
    />
  )
}

/**
 * The rows and the whole width the sweeping slider takes for a Round, its
 * border included, as `settlingSliderSize` measures, with its own title.
 */
export function sweepingSliderSize(round: RoundAwaited): {
  readonly rows: number
  readonly columns: number
} {
  return sliderSize(sweepingSliderTitle(round.line, round.round), round)
}

export interface TypedPickProps {
  readonly round: RoundAwaited
  /** The Pick typed so far. */
  readonly typed: string
  /** Whether the last `Enter` refused it, until the next key. */
  readonly refused: boolean
  readonly innerColumns: number
  readonly colour: boolean
  /** False while a confirmation is open: the box hears nothing. */
  readonly active: boolean
  /**
   * Called with an edit of the Pick typed after a digit or `Backspace`,
   * for the caller to apply to its latest, so keys read together each meet
   * what the one before left. Any other key types nothing.
   */
  readonly onTyped: (edit: (typed: string) => string) => void
  /** `Enter`; the caller checks the Pick by plain casting's rule. */
  readonly onEnter: () => void
  readonly onReady?: () => void
}

/**
 * The typed Pick box, with typed input in place of the slider (CLI
 * manual, section 6.4): the Round's heading, dim, plain casting's Pick
 * prompt with the Pick typed and a cursor, and, after a refused Pick until
 * the next key, plain casting's invalid-Pick line, bold, and red unless
 * without colour. Its border is grey with colour. Nothing moves
 * (ADR-0010).
 */
export function TypedPick(props: TypedPickProps): ReactElement {
  const { round, typed, refused, innerColumns, colour, active } = props
  useInput(
    (input, key) => {
      if (key.return) {
        props.onEnter()
        return
      }
      // The cursor always sits at the end of the Pick, so Forward-Delete
      // has nothing after it to take and takes the digit before it.
      if (key.backspace || key.delete) {
        props.onTyped(withoutLastCharacter)
        return
      }
      if (key.ctrl || key.meta) return
      // A chunk of ASCII digits, one key or a paste, is typed; any other
      // chunk, even one mixing digits with anything else, types nothing.
      if (/^\d+$/u.test(input)) props.onTyped((latest) => latest + input)
    },
    { isActive: active },
  )
  useReadyOnce(active, props.onReady)

  return (
    <Box
      borderStyle="round"
      borderColor={colour ? 'gray' : undefined}
      width={innerColumns}
      flexShrink={0}
      flexDirection="column"
    >
      <Text dimColor wrap="truncate-end">
        {typedPickHeading(round.line, round.round)}
      </Text>
      <Text wrap="truncate-end">
        {pickPrompt(round.validPicks)}
        {typed}
        {active ? <Text inverse> </Text> : null}
      </Text>
      {refused ? (
        <Text bold color={colour ? 'red' : undefined} wrap="truncate-end">
          {invalidPickLine(round.validPicks)}
        </Text>
      ) : null}
    </Box>
  )
}

/**
 * The rows kept below the tabs for the typed Pick box: its rows with a
 * refusal, so the tabs never jump. Without one it is a row shorter, and
 * that row stays blank above it.
 */
export const typedPickRows: number = 3 + borderRows
