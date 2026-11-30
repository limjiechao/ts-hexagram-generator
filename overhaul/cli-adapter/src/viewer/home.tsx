import type { LineValue } from '@hexagram/oracle/line-value'
import type { Transformation } from '@hexagram/oracle/transformation'
import { Box, Text, useInput, useStdout, useWindowSize } from 'ink'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import { lineGlyph } from '#src/readout/figure-rows.js'
import { DrawingBoundary } from '#src/viewer/casting-viewer-shell.js'
import {
  homeItems,
  nextHomeState,
  openingHome,
  type HomeEnding,
  type HomeEvent,
  type HomeItem,
  type HomeState,
} from '#src/viewer/home-flow.js'
import {
  homeIdentity,
  homeItemLabels,
  homeItemNotes,
  homeKeyHints,
  tooShortForPhysical,
} from '#src/viewer/home-wording.js'
import { focusMarker, unfocusedMarker } from '#src/viewer/journal-wording.js'
import { useReadyOnce } from '#src/viewer/playback-boxes.js'
import { Footer } from '#src/viewer/readout-screen.js'
import { cutAtEnd } from '#src/viewer/terminal-text.js'
import { useLatest } from '#src/viewer/use-latest.js'

export interface HomeProps {
  /** The item focused as the menu opens: the first, or the one just left. */
  readonly focus: HomeItem | undefined
  /** False under `NO_COLOR`: the banner and the chrome carry no colour. */
  readonly colour: boolean
  /**
   * Whether the banner moves. False under `NO_COLOR`, so a screen reader
   * is never left watching an animation (CLI manual, section 2): the
   * banner then draws one still Figure.
   */
  readonly animated: boolean
  /** `--banner-interval-ms`, 2160 when not given: the banner's pace. */
  readonly bannerIntervalMs: number
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys
   * quits as `Ctrl+C` does. Home removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then takes it down. */
  readonly onEnd: (ending: HomeEnding) => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * Home (CLI manual, section 6.2), full-screen: the banner, then the
 * menu, then the two-line footer, `homeKeyHints` over the focused item's
 * `homeItemNotes`, or the `tooShortForPhysical` note. `home-flow.ts` runs
 * the menu; the terminal's height at `Enter` is read from the screen.
 *
 * The banner draws `homeIdentity`'s three lines over a Figure whose
 * Moving Lines pulse at `bannerIntervalMs`. Which Figure it draws, and
 * how it moves, are the banner's own; it reads no port, so no Random
 * Source failure can end Home. A Moving Line is marked by text as well
 * as colour, as every Figure's is (ADR-0010).
 *
 * The menu lists `homeItems` with `homeItemLabels`, the focused one
 * marked by text. Content that does not fit the terminal is cut at the
 * bottom, the footer kept.
 *
 * It is not a Viewer: it runs no casting (CONTEXT.md, Viewer). Should
 * drawing it throw, it ends with `threw`.
 */
export function Home(props: HomeProps): ReactElement {
  const ended = useRef(false)
  const onEnd = useLatest(props.onEnd)
  const end = useCallback(
    (ending: HomeEnding): void => {
      if (ended.current) return
      ended.current = true
      onEnd.current(ending)
    },
    [onEnd],
  )
  // Set once the boundary has caught a throw: from then on the drawn
  // menu's own endings, gone with it, are not heard.
  const crashed = useRef(false)
  const bodyEnded = useCallback(
    (ending: HomeEnding): void => {
      if (!crashed.current) end(ending)
    },
    [end],
  )
  const drawingThrew = useCallback(
    (error: unknown): void => {
      crashed.current = true
      end({ ending: 'threw', error })
    },
    [end],
  )
  return (
    <DrawingBoundary onError={drawingThrew}>
      <HomeBody {...props} onEnd={bodyEnded} />
    </DrawingBoundary>
  )
}

/** The menu as drawn, inside its boundary. */
function HomeBody(props: HomeProps): ReactElement {
  const { colour, signals } = props
  const { columns, rows } = useWindowSize()
  const { stdout } = useStdout()
  const [state, setState] = useState(() => openingHome(props.focus))
  // The state as of the last key, read at once by the next, so keys read
  // together each meet the state the one before left.
  const stateRef = useRef(state)
  const [ended, setEnded] = useState(false)
  const endedRef = useRef(false)
  const onEnd = useLatest(props.onEnd)

  const end = useCallback(
    (ending: HomeEnding): void => {
      if (endedRef.current) return
      endedRef.current = true
      setEnded(true)
      onEnd.current(ending)
    },
    [onEnd],
  )
  const quit = useCallback((): void => {
    end({ ending: 'quit' })
  }, [end])
  const apply = (after: HomeState): void => {
    stateRef.current = after
    setState(after)
  }

  // A SIGINT from outside the terminal's keys quits as Ctrl+C does; the
  // listener goes as Home ends.
  useEffect(() => {
    if (ended) return
    signals.on('SIGINT', quit)
    return () => {
      signals.off('SIGINT', quit)
    }
  }, [signals, quit, ended])

  useInput(
    (input, key) => {
      if (endedRef.current) return
      if (key.escape || (key.ctrl && input === 'c')) {
        quit()
        return
      }
      const latest = stateRef.current
      let event: HomeEvent | undefined
      if (key.upArrow) event = { event: 'moved', by: -1 }
      else if (key.downArrow) event = { event: 'moved', by: 1 }
      // The terminal's height as Ink knows it now, at `Enter`.
      else if (key.return) event = { event: 'chosen', rows }
      if (event === undefined) {
        // Any other key clears the note, and does nothing else.
        if (latest.note !== undefined) apply({ ...latest, note: undefined })
        return
      }
      const after = nextHomeState(latest, event)
      if ('ending' in after) end(after)
      else apply(after)
    },
    { isActive: !ended },
  )
  // Declared after `useInput`, so it runs once Ink has bound the handler
  // (ADR-0012), and only once drawn at the terminal's own size.
  useReadyOnce(
    stdout.columns === columns && stdout.rows === rows,
    props.onReady,
  )

  const footerColumns = Math.max(1, columns - 2)
  // A note is prose, so it is cut at its end and its start kept; the
  // footer cuts its bottom line at the start, which suits a file's path.
  const bottomLine = cutAtEnd(
    state.note === undefined
      ? homeItemNotes[state.focus]
      : tooShortForPhysical(state.note.rows),
    footerColumns,
  )
  return (
    <Box
      flexDirection="column"
      paddingX={1}
      width={columns}
      height={rows}
      overflow="hidden"
    >
      <Box flexDirection="column" flexGrow={1} flexShrink={1} overflow="hidden">
        <Banner
          colour={colour}
          animated={props.animated && !ended}
          intervalMs={props.bannerIntervalMs}
        />
        <Text> </Text>
        {homeItems.map((item) => {
          const focused = item === state.focus
          return (
            <Text key={item} bold={focused} wrap="truncate-end">
              {focused ? focusMarker : unfocusedMarker}
              {homeItemLabels[item]}
            </Text>
          )
        })}
      </Box>
      <Footer
        content={{ keyHints: homeKeyHints, status: [], bottomLine }}
        innerColumns={footerColumns}
        colour={colour}
        spaced
      />
    </Box>
  )
}

/**
 * The Figure the banner draws, Line Position 1 first: two Moving Lines
 * among four that stand still, so the banner shows what moves without
 * standing for any Consultation.
 */
const bannerFigure: Transformation = [7, 9, 8, 6, 7, 8]

/** The Line each Line Value becomes, which a Moving Line's pulse shows. */
const becomes: Readonly<Record<LineValue, LineValue>> = {
  6: 7,
  7: 7,
  8: 8,
  9: 8,
}

/**
 * `homeIdentity`'s three lines, each on a row of its own, over the
 * banner's Figure, Line 6 at the top. Animated, each Moving Line pulses
 * at `intervalMs` between its own glyph, which carries its mark, and the
 * Line it becomes; still, it shows its own glyph alone (ADR-0010).
 */
function Banner(props: {
  readonly colour: boolean
  readonly animated: boolean
  readonly intervalMs: number
}): ReactElement {
  const { colour, animated, intervalMs } = props
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    if (!animated) return
    const timer = setInterval(() => {
      setChanged((was) => !was)
    }, intervalMs)
    return () => {
      clearInterval(timer)
    }
  }, [animated, intervalMs])
  return (
    <Box flexDirection="column" flexShrink={0}>
      <Text bold color={colour ? 'yellow' : undefined}>
        {homeIdentity.name}
      </Text>
      <Text>{homeIdentity.tagline}</Text>
      <Text dimColor>{homeIdentity.englishName}</Text>
      <Text> </Text>
      {bannerFigure.toReversed().map((value, index) => {
        const moving = value === 6 || value === 9
        return (
          <Text
            key={`line ${String(6 - index)}`}
            color={colour && moving ? 'yellow' : undefined}
          >
            {lineGlyph(moving && changed ? becomes[value] : value)}
          </Text>
        )
      })}
    </Box>
  )
}
