import { useInput, useWindowSize, type Key } from 'ink'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type { ExploredSections } from '#src/readout/ink-sections.js'
import { paletteFor } from '#src/readout/palette.js'
import { transformationTabNames } from '#src/readout/readout-sections.js'
import { DrawingBoundary } from '#src/viewer/casting-viewer-shell.js'
import { lineValues } from '#src/viewer/line-stepping.js'
import { LinesPane, linesPaneRows } from '#src/viewer/lines-pane.js'
import { ShortNotice } from '#src/viewer/physical-viewer.js'
import { useReadyOnce } from '#src/viewer/playback-boxes.js'
import {
  nextPlaygroundState,
  openingPlayground,
  readoutWanted,
  typingRunOpen,
  type PlaygroundEnding,
  type PlaygroundEvent,
  type PlaygroundSteps,
} from '#src/viewer/playground-flow.js'
import {
  linesKeyHints,
  paneLabels,
  playgroundNote,
  playgroundTitle,
  playgroundTooShortNotice,
} from '#src/viewer/playground-wording.js'
import { paneChromeRows, ReadoutScreen } from '#src/viewer/readout-screen.js'
import { columnsOf } from '#src/viewer/terminal-text.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  horizontalStatus,
  keyHints,
  keyHintsEscapingTo,
  physicalKeyHints,
  type EscapeTo,
} from '#src/viewer/viewer-wording.js'

export interface PlaygroundProps {
  /**
   * The Readout of `openingTransformation`, which the run builds before
   * mounting, so a Catalogue that cannot be read ends the run with no
   * screen at all.
   */
  readonly opening: ExploredSections
  readonly steps: PlaygroundSteps
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** The Readout's wrap width, 120, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * Where `Escape` goes where it would end the screen, as its key lines
   * say: `quit` when not given, `Home` when Home opened it (CLI manual,
   * section 6.6).
   */
  readonly escapeTo?: EscapeTo
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys
   * quits as `Ctrl+C` does. The screen removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: PlaygroundEnding) => void
  /** Called once its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time a Readout built after a change is drawn, so a test
   * reads the screen only once it shows the Transformation now set
   * (ADR-0012).
   */
  readonly onReadoutShown?: () => void
}

/**
 * The Playground's screen (CLI manual, section 6.6): the
 * `playgroundTitle` line, then two stacked `BorderedPane`s. On top the
 * Lines pane, `linesPaneRows`: the Transformation tab's grid drawn from
 * the Lines set, the chosen one marked `› `, and the names of the Readout
 * shown. Below it the Readout pane, the full-screen Readout of the
 * Transformation set, `ReadoutScreen`, with three tabs, Transformation,
 * Standing Hexagram and Emerging Hexagram, and no Casting tab, since
 * nothing is cast (CLI manual, section 5), opening on the Standing
 * Hexagram tab. Then the footer: the active pane's key hints, the Lines
 * pane's `linesKeyHints` with its own pan status or the casting Viewers'
 * `keyHints.readout` with the Readout's, over `playgroundNote`.
 * `playground-flow.ts` runs the Lines.
 *
 * Two panes take the keys, one at a time, the Lines pane at the start:
 * the Lines pane the Line keys and `<` and `>`, which pan it, and the
 * Readout pane every full-screen Readout's (CLI manual, section 6.1), `1`
 * to `3` jumping to the tabs. `E` and `V` switch from either, keeping
 * every scroll, pan and tab and the chosen Line. `Escape` reverts a
 * typing run, else quits; `Ctrl+C` quits from either pane.
 *
 * On a short terminal the Lines pane leaves out its names once keeping
 * them would leave the Readout pane fewer than `fewestReadoutRows` rows
 * of text; shorter still, `playgroundTooShortNotice` replaces both panes
 * and the tab bar, and only `Escape` and `Ctrl+C` act, both quitting,
 * until the terminal is taller. Nothing is lost.
 *
 * As the Lines change, the Readout updates: both Hexagrams and every
 * Applicable Passage (ADR-0024). The tab shown stays, and each tab's
 * scroll and pan are kept, clamped to the new text as after a resize.
 *
 * It is not a Viewer: it runs no casting (CONTEXT.md, Viewer). Should
 * drawing it throw, it ends with `screen failed`. A Readout being built
 * when it ends is dropped: nothing is owed, since nothing is kept.
 */
export function Playground(props: PlaygroundProps): ReactElement {
  const ended = useRef(false)
  const onEnd = useLatest(props.onEnd)
  const end = useCallback(
    (ending: PlaygroundEnding): void => {
      if (ended.current) return
      ended.current = true
      onEnd.current(ending)
    },
    [onEnd],
  )
  // Set once the boundary has caught a throw: from then on the drawn
  // screen's own endings, gone with it, are not heard.
  const crashed = useRef(false)
  const bodyEnded = useCallback(
    (ending: PlaygroundEnding): void => {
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
      <PlaygroundBody {...props} onEnd={bodyEnded} />
    </DrawingBoundary>
  )
}

/** The fewest rows of text the Readout pane shows beside the Lines pane. */
const fewestReadoutRows = 3

/**
 * The rows the Lines pane takes: its two edges, the headings and the six
 * Lines, and, when drawn, a blank and `nameRows` names.
 */
const linesPaneHeight = (nameRows: number): number =>
  2 + 7 + (nameRows > 0 ? 1 + nameRows : 0)

/**
 * The event a key asks of the flow, which ignores the Line keys while the
 * Readout pane is active: `E` and `V`, either case, choose the pane; `↑`
 * and `↓` choose the Line, `→` and `←` step it, shifted or with `Ctrl` or
 * `Meta` or not; `Space` flips it; `6` to `9` set it; `Backspace` and
 * `Delete` take back a digit; `r` resets. A pasted run of digits arrives
 * as one input and sets nothing.
 */
function playgroundEventFor(
  input: string,
  key: Key,
): PlaygroundEvent | undefined {
  if ((key.ctrl || key.meta) && !key.leftArrow && !key.rightArrow)
    return undefined
  if (input === 'e' || input === 'E')
    return { event: 'pane chosen', pane: 'lines' }
  if (input === 'v' || input === 'V')
    return { event: 'pane chosen', pane: 'readout' }
  if (key.upArrow) return { event: 'line chosen', by: 1 }
  if (key.downArrow) return { event: 'line chosen', by: -1 }
  if (key.rightArrow) return { event: 'value stepped', by: 1 }
  if (key.leftArrow) return { event: 'value stepped', by: -1 }
  if (key.backspace || key.delete) return { event: 'digit taken back' }
  if (input === ' ') return { event: 'value flipped' }
  if (input === 'r') return { event: 'reset' }
  const value = lineValues.find((each) => String(each) === input)
  return value === undefined ? undefined : { event: 'value set', value }
}

/** The screen as drawn, inside its boundary. */
function PlaygroundBody(props: PlaygroundProps): ReactElement {
  const { colour, signals } = props
  const [opening] = useState(() => openingPlayground(props.opening))
  const [state, setState] = useState(opening)
  // The state as of the last event, read at once by the next, so keys read
  // together each meet the state the one before left.
  const stateRef = useRef(opening)
  const [ended, setEnded] = useState(false)
  const endedRef = useRef(false)
  // Read through refs, so a new `onEnd` or `steps` from the run never
  // builds a Readout again.
  const onEnd = useLatest(props.onEnd)
  const latestSteps = useLatest(props.steps)
  const onReadoutShown = useLatest(props.onReadoutShown)

  const end = useCallback(
    (ending: PlaygroundEnding): void => {
      if (endedRef.current) return
      endedRef.current = true
      setEnded(true)
      onEnd.current(ending)
    },
    [onEnd],
  )
  const send = useCallback((event: PlaygroundEvent): void => {
    if (endedRef.current) return
    const after = nextPlaygroundState(stateRef.current, event)
    if (after === stateRef.current) return
    stateRef.current = after
    setState(after)
  }, [])
  const interrupt = useCallback((): void => {
    end({ ending: 'quit', by: 'interrupt' })
  }, [end])
  const escape = useCallback((): void => {
    end({ ending: 'quit', by: 'escape' })
  }, [end])

  // A SIGINT from outside the terminal's keys quits as Ctrl+C does; the
  // listener goes as the screen ends.
  useEffect(() => {
    if (ended) return
    signals.on('SIGINT', interrupt)
    return () => {
      signals.off('SIGINT', interrupt)
    }
  }, [signals, interrupt, ended])

  // The Readout each change asks for, built once for each Transformation
  // wanted. One built for a Transformation no longer set is dropped by the
  // flow, but its Catalogue failure still ends the screen.
  const wantedKey = readoutWanted(state)?.join('')
  useEffect(() => {
    // Read from the ref, the state as of the last key, not this render's:
    // after a burst of keys two runs of this effect may ask for the same
    // Readout. Neither is ever shown stale, since `readoutWanted` and the
    // flow's dropping of a Readout no longer set decide what is shown.
    const transformation = readoutWanted(stateRef.current)
    if (transformation === undefined) return
    latestSteps.current.readout(transformation).then(
      (built) => {
        if (built.outcome === 'failed')
          end({ ending: 'failed', failure: built.failure })
        else
          send({
            event: 'readout built',
            transformation,
            sections: built.sections,
          })
      },
      (error: unknown) => {
        end({ ending: 'threw', error })
      },
    )
  }, [wantedKey, latestSteps, end, send])

  // Each Readout built after a change, once it is drawn.
  useEffect(() => {
    if (state.shown === opening.shown) return
    onReadoutShown.current?.()
  }, [state.shown, opening.shown, onReadoutShown])

  const { columns, rows } = useWindowSize()
  const names = useMemo(
    () => transformationTabNames(state.shown.sections.transformation),
    [state.shown.sections.transformation],
  )
  // The names go first, then both panes, as the terminal grows shorter.
  const readoutRowsBeside = (nameRows: number): number =>
    rows - paneChromeRows - linesPaneHeight(nameRows)
  const withNames = readoutRowsBeside(names.rows.length) >= fewestReadoutRows
  const neededRows = paneChromeRows + linesPaneHeight(0) + fewestReadoutRows
  const tooShort = rows < neededRows
  const tooShortRef = useRef(tooShort)
  tooShortRef.current = tooShort
  const linesRows = linesPaneRows({
    transformation: state.transformation,
    chosen: state.line,
    names,
    namesOf: state.shown.transformation,
    withNames,
    palette: paletteFor(colour),
  })
  // The panes are as wide as the screen less its padding, the Lines
  // pane's window that less its side borders.
  const paneColumns = Math.max(3, columns - 2)
  const linesWindow = paneColumns - 2
  const linesColumns = Math.max(0, ...linesRows.map(columnsOf))
  const linesPanMost = Math.max(0, linesColumns - linesWindow)
  const linesPanMostRef = useRef(linesPanMost)
  linesPanMostRef.current = linesPanMost
  const [linesPan, setLinesPan] = useState(0)
  const linesPanShown = Math.min(linesPan, linesPanMost)
  const linesStatus =
    linesPanMost === 0
      ? []
      : [
          horizontalStatus(
            linesPanShown + 1,
            linesPanShown + linesWindow,
            linesColumns,
          ),
        ]

  // `E` and `V` from either pane, and the Lines pane's keys; the Readout
  // screen's handler takes the Readout pane's. Both read the pane from the
  // ref, not this render, so a key read in one chunk with `E` or `V` meets
  // the pane it chose, whichever handler hears it first (ADR-0012).
  useInput(
    (input, key) => {
      if (tooShortRef.current) {
        if (key.escape) escape()
        else if (key.ctrl && input === 'c') interrupt()
        return
      }
      if (stateRef.current.pane === 'lines') {
        if (key.escape) {
          if (typingRunOpen(stateRef.current))
            send({ event: 'typing reverted' })
          else escape()
          return
        }
        if (key.ctrl && input === 'c') {
          interrupt()
          return
        }
        if (input === '<' || input === '>') {
          const by = input === '<' ? -1 : 1
          // From the pan shown, which a resize may have clamped.
          const most = linesPanMostRef.current
          setLinesPan((pan) =>
            Math.max(0, Math.min(Math.min(pan, most) + by, most)),
          )
          return
        }
      }
      const event = playgroundEventFor(input, key)
      if (event !== undefined) send(event)
    },
    { isActive: !ended },
  )
  const readoutPaneActive = useCallback(
    (): boolean => stateRef.current.pane === 'readout' && !tooShortRef.current,
    [],
  )
  // Ready once the Readout screen's handler is bound too, which it says
  // only once drawn at the terminal's own size (ADR-0012).
  const [screenReady, setScreenReady] = useState(false)
  const markScreenReady = useCallback((): void => {
    setScreenReady(true)
  }, [])
  useReadyOnce(screenReady, props.onReady)

  const linesActive = state.pane === 'lines'
  // The Readout's own status shows only while its pane is active.
  let footerHints: string = keyHints.readout
  let footerStatus: readonly string[] | undefined
  if (tooShort) {
    footerHints = physicalKeyHints.tooShort
    footerStatus = []
  } else if (linesActive) {
    footerHints = linesKeyHints
    footerStatus = linesStatus
  }
  return (
    <ReadoutScreen
      title={playgroundTitle}
      query={(width) => (
        <LinesPane
          rows={linesRows}
          label={paneLabels.lines}
          active={linesActive}
          colour={colour}
          width={width}
          pan={linesPanShown}
        />
      )}
      queryRows={linesPaneHeight(withNames ? names.rows.length : 0)}
      pane={{
        label: paneLabels.readout,
        active: !linesActive,
        status: footerStatus,
      }}
      notice={
        tooShort ? (
          <ShortNotice
            lines={playgroundTooShortNotice(rows, neededRows)}
            innerColumns={paneColumns}
            colour={colour}
          />
        ) : undefined
      }
      sections={{ locked: false, explored: state.shown.sections }}
      dimmed={false}
      wrapWidth={props.wrapWidth}
      colour={colour}
      footer={{
        keyHints: keyHintsEscapingTo(footerHints, props.escapeTo ?? 'quit'),
        bottomLine: playgroundNote,
      }}
      keysHeld={ended}
      takesKeys={readoutPaneActive}
      openingTab="standing"
      onQuit={escape}
      onInterrupt={interrupt}
      onReady={markScreenReady}
    />
  )
}
