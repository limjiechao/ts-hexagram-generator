import type { Hexagram } from '@hexagram/oracle/hexagram'
import type { ReceivedSequenceNumber } from '@hexagram/scripture-catalogue/received-sequence-number'
import { Box, Text, useInput, useStdout, useWindowSize } from 'ink'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import { numberedName } from '#src/readout/readout-sections.js'
import { textWidth } from '#src/readout/text-width.js'
import { DrawingBoundary } from '#src/viewer/casting-viewer-shell.js'
import {
  bannerOpening,
  drawnBanner,
  namedHexagram,
  nextBannerFrame,
  stillBannerFrame,
  type BannerPace,
  type BannerRandom,
  type BannerRole,
  type BannerState,
} from '#src/viewer/home-banner.js'
import {
  homeItems,
  nextHomeState,
  openingHome,
  type HomeEnding,
  type HomeEvent,
  type HomeItem,
  type HomeState,
} from '#src/viewer/home-flow.js'
import { homeFit, type HomeFit } from '#src/viewer/home-layout.js'
import {
  homeFocusMarker,
  homeIdentity,
  homeItemLabels,
  homeKeyHints,
  homeTitle,
  homeWordmark,
  tooShortForPhysical,
} from '#src/viewer/home-wording.js'
import { useReadyOnce } from '#src/viewer/playback-boxes.js'
import { useLatest } from '#src/viewer/use-latest.js'

export interface HomeProps {
  /** The item focused as the menu opens: the first, or the one just left. */
  readonly focus: HomeItem | undefined
  /** False under `NO_COLOR`: the banner and the chrome carry no colour. */
  readonly colour: boolean
  /**
   * Whether the banner moves. False under `NO_COLOR`, so a screen reader
   * is never left watching an animation (CLI manual, section 2): the
   * banner's Lines then stand still.
   */
  readonly animated: boolean
  /** Draws the banner's Hexagrams and plans which of their Lines move. */
  readonly random: BannerRandom
  /** Each half of the banner's cycle, and one beat of its pulse. */
  readonly bannerPace: BannerPace
  /**
   * The banner's Hexagram's number and names, read before Home is drawn;
   * for a Hexagram they leave out, the banner draws its Lines alone.
   */
  readonly names: (hexagram: Hexagram) => BannerNames | undefined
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

/** A Hexagram's number, and its name in each Edition the Reading Preference shows. */
export interface BannerNames {
  readonly number: ReceivedSequenceNumber
  readonly names: readonly string[]
}

/**
 * Home (CLI manual, section 6.2), full-screen, laid out as the legacy app
 * laid it out: `homeTitle` on the first row; then, centred, the identity
 * block (ADR-0014), the banner and the menu; then the two-row footer,
 * `homeKeyHints` over a bottom line that is blank but for the
 * `tooShortForPhysical` note. `home-flow.ts` runs the menu; the
 * terminal's height at `Enter` is read from the screen.
 *
 * The banner draws a random Hexagram's Lines, cycling as `home-banner.ts`
 * says, over its number and names. `random` is no Random Source port
 * (ADR-0037), and the names are read before Home is drawn, so no port
 * failure can end Home. A Moving Line is marked by text as well as by
 * its pulse (ADR-0010).
 *
 * It is not a Viewer: it runs no casting (CONTEXT.md, Viewer). Should
 * drawing it throw, it ends with `screen failed`.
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
  const drawingFailed = useCallback((): void => {
    crashed.current = true
    end({ ending: 'screen failed' })
  }, [end])
  return (
    <DrawingBoundary onFailed={drawingFailed}>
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

  const banner = useBanner(
    props.random,
    props.bannerPace,
    props.animated && !ended,
  )
  // The padded width less the one-column slot the legacy app kept for a
  // scrollbar, so each row centres where it did.
  const contentColumns = Math.max(1, columns - 3)
  const contentRows = Math.max(0, rows - 3)
  const names = nameRows(props.names(namedHexagram(banner)))
  const fit = homeFit(
    contentRows,
    contentColumns,
    wordmarkColumns,
    names.length,
  )
  const content = [
    ...identityRows(fit, colour),
    ...bannerRows(fit, colour, banner, props.bannerPace, names),
    ...menuRows(state.focus, colour),
  ]
  // An odd spare row goes below; content that does not fit is cut at its
  // bottom.
  const above = Math.max(0, Math.floor((contentRows - content.length) / 2))
  return (
    <Box
      flexDirection="column"
      paddingX={1}
      width={columns}
      height={rows}
      overflow="hidden"
    >
      <Text bold color={colour ? 'gray' : undefined} wrap="truncate-end">
        {homeTitle}
      </Text>
      <Box
        flexDirection="column"
        height={contentRows}
        flexShrink={0}
        overflow="hidden"
      >
        <Box flexDirection="column" flexShrink={0} marginTop={above}>
          {content.map((row) => (
            <CentredRow key={row.key} row={row} columns={contentColumns} />
          ))}
        </Box>
      </Box>
      <Text dimColor wrap="truncate-end">
        {homeKeyHints}
      </Text>
      <Box height={1}>
        <Text wrap="truncate-end">
          {state.note === undefined ? '' : tooShortForPhysical(state.note.rows)}
        </Text>
      </Box>
    </Box>
  )
}

/** One row of Home's content: its key, the columns it takes, and what it draws. */
interface HomeRow {
  readonly key: string
  readonly columns: number
  readonly text: ReactNode
}

/** A row centred on its own, the odd spare column on its right; one too wide is cut at its end. */
function CentredRow(props: {
  readonly row: HomeRow
  readonly columns: number
}): ReactElement {
  const { row, columns } = props
  return (
    <Box
      width={columns}
      height={1}
      flexShrink={0}
      paddingLeft={Math.max(0, Math.floor((columns - row.columns) / 2))}
    >
      <Text wrap="truncate-end">{row.text}</Text>
    </Box>
  )
}

const textRow = (key: string, text: string, color?: string): HomeRow => ({
  key,
  columns: textWidth(text),
  text: <Text color={color}>{text}</Text>,
})

const gapRows = (key: string, fit: HomeFit): readonly HomeRow[] =>
  Array.from({ length: fit.gap }, (_each, index) => ({
    key: `${key} ${String(index)}`,
    columns: 0,
    text: '',
  }))

const wordmarkColumns = Math.max(...homeWordmark.map(textWidth))

/** The identity block, in the legacy colours, and its gap; no rows when it is all left out. */
function identityRows(fit: HomeFit, colour: boolean): readonly HomeRow[] {
  const white = colour ? 'white' : undefined
  const grey = colour ? 'gray' : undefined
  const rows = [
    ...(fit.sealAndMotto
      ? [
          textRow('seal', homeIdentity.seal, white),
          textRow('motto', homeIdentity.motto, grey),
        ]
      : []),
    ...(fit.dividerAndTagline
      ? [textRow('divider', homeIdentity.divider, grey)]
      : []),
    ...(fit.wordmark
      ? homeWordmark.map((each, index) =>
          textRow(`wordmark ${String(index)}`, each, white),
        )
      : []),
    ...(fit.dividerAndTagline
      ? [textRow('tagline', homeIdentity.tagline, grey)]
      : []),
  ]
  return rows.length === 0 ? [] : [...rows, ...gapRows('identity gap', fit)]
}

/** The banner's Lines, Line 6 at the top, its names, and its gap; no rows when its Lines are left out. */
function bannerRows(
  fit: HomeFit,
  colour: boolean,
  banner: BannerState,
  pace: BannerPace,
  names: readonly string[],
): readonly HomeRow[] {
  if (!fit.lines) return []
  const lines = drawnBanner(banner, pace).map((row, index): HomeRow => {
    const styles = roleStyles(row.role, colour)
    const digit = String(row.value)
    return {
      key: `line ${String(6 - index)}`,
      columns: textWidth(`${digit}  ${row.glyph}`),
      text: (
        <>
          <Text {...styles.digit}>{digit}</Text>
          {'  '}
          <Text {...styles.glyph}>{row.glyph}</Text>
        </>
      ),
    }
  })
  const grey = colour ? 'gray' : undefined
  return [
    ...lines,
    ...(fit.names
      ? names.map((name, index) => textRow(`name ${String(index)}`, name, grey))
      : []),
    ...gapRows('banner gap', fit),
  ]
}

interface TextStyle {
  readonly bold?: boolean
  readonly dimColor?: boolean
  readonly color?: string
}

/**
 * How a Line's digit and glyph are drawn: a Static Line grey, its bar
 * bold; a Moving Line red, bold on the pulse's bright beat and dim on
 * the other. Without colour, bold and dim are kept (ADR-0010).
 */
function roleStyles(
  role: BannerRole,
  colour: boolean,
): { readonly digit: TextStyle; readonly glyph: TextStyle } {
  if (role === 'static') {
    const color = colour ? 'gray' : undefined
    return { digit: { color }, glyph: { bold: true, color } }
  }
  const moving: TextStyle = {
    color: colour ? 'redBright' : undefined,
    ...(role === 'moving-bright' ? { bold: true } : { dimColor: true }),
  }
  return { digit: moving, glyph: moving }
}

/** The menu: the focused item on an inverse bar with its marker, the others bold. */
function menuRows(focus: HomeItem, colour: boolean): readonly HomeRow[] {
  return homeItems.map((item): HomeRow => {
    const focused = item === focus
    const text = `${focused ? homeFocusMarker : '  '}${homeItemLabels[item]}  `
    return {
      key: item,
      columns: textWidth(text),
      text: focused ? (
        <Text bold inverse>
          {text}
        </Text>
      ) : (
        <Text bold color={colour ? 'whiteBright' : undefined}>
          {text}
        </Text>
      ),
    }
  })
}

/**
 * The banner's state, moving one frame each beat while `animated`; still,
 * the frame `stillBannerFrame` gives.
 */
function useBanner(
  random: BannerRandom,
  pace: BannerPace,
  animated: boolean,
): BannerState {
  const { halfMs, beatMs } = pace
  const [state, setState] = useState(() => {
    const opening = bannerOpening(random)
    return animated ? opening : stillBannerFrame(opening, pace)
  })
  useEffect(() => {
    if (!animated) return
    const timer = setInterval(() => {
      setState((was) => nextBannerFrame(was, random, { halfMs, beatMs }))
    }, beatMs)
    return () => {
      clearInterval(timer)
    }
  }, [animated, random, halfMs, beatMs])
  return state
}

/** The number with the first name, then one row per other name; the number alone when no name is shown. */
function nameRows(named: BannerNames | undefined): readonly string[] {
  if (named === undefined) return []
  const [first = '', ...others] = named.names
  return [numberedName(named.number, first), ...others]
}
