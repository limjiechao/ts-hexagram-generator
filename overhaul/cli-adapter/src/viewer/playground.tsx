import { Text, useInput, type Key } from 'ink'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import type { ExploredSections } from '#src/readout/ink-sections.js'
import { DrawingBoundary } from '#src/viewer/casting-viewer-shell.js'
import {
  focusMarker,
  recordLine,
  unfocusedMarker,
} from '#src/viewer/journal-wording.js'
import { lineValues } from '#src/viewer/line-stepping.js'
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
  linesHint,
  playgroundNote,
  playgroundTitle,
} from '#src/viewer/playground-wording.js'
import { ReadoutScreen } from '#src/viewer/readout-screen.js'
import { useLatest } from '#src/viewer/use-latest.js'
import { keyHints } from '#src/viewer/viewer-wording.js'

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
 * `playgroundTitle` line; where a Consultation's Readout draws its Query,
 * the six Lines, Line 6 at the top, each `recordLine`'s row, the chosen
 * one marked by text, then `linesHint`; then the full-screen Readout of
 * the Transformation set, `ReadoutScreen`, with three tabs,
 * Transformation, Standing Hexagram and Emerging Hexagram, and no Casting
 * tab, since nothing is cast (CLI manual, section 5), unlocked from the
 * start and opening on the Standing Hexagram tab; and the footer, the
 * casting Viewers' `keyHints.readout` over `playgroundNote`.
 * `playground-flow.ts` runs the Lines.
 *
 * Two panes take the keys, one at a time, the Lines pane at the start:
 * the Lines pane the Line keys, and the Readout pane every full-screen
 * Readout's (CLI manual, section 6.1), `1` to `3` jumping to the tabs.
 * `E` and `V` switch from either, keeping every scroll, pan and tab and
 * the chosen Line. `Escape` reverts a typing run, else quits; `Ctrl+C`
 * quits from either pane.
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

/** The Lines, Line 6 at the top, as the Readout draws a Figure. */
const linePositionsTopDown = [6, 5, 4, 3, 2, 1] as const

/** The rows the Lines take in the Query slot: one each, and `linesHint`'s. */
const linesRows = linePositionsTopDown.length + 1

/**
 * The event a key asks of the flow, which ignores the Line keys while the
 * Readout pane is active: `E` and `V`, either case, choose the pane; `↑`
 * and `↓` choose the Line, `→` and `←` step it, shifted or not; `Space`
 * flips it; `6` to `9` set it; `Backspace` and `Delete` take back a digit;
 * `r` resets. A pasted run of digits arrives as one input and sets nothing.
 */
function playgroundEventFor(
  input: string,
  key: Key,
): PlaygroundEvent | undefined {
  if (key.ctrl || key.meta) return undefined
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

  // `E` and `V` from either pane, and the Lines pane's keys; the Readout
  // screen's handler takes the Readout pane's. Both read the pane from the
  // ref, not this render, so a key read in one chunk with `E` or `V` meets
  // the pane it chose, whichever handler hears it first (ADR-0012).
  useInput(
    (input, key) => {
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
      }
      const event = playgroundEventFor(input, key)
      if (event !== undefined) send(event)
    },
    { isActive: !ended },
  )
  const readoutPaneActive = useCallback(
    (): boolean => stateRef.current.pane === 'readout',
    [],
  )
  // Ready once the Readout screen's handler is bound too, which it says
  // only once drawn at the terminal's own size (ADR-0012).
  const [screenReady, setScreenReady] = useState(false)
  const markScreenReady = useCallback((): void => {
    setScreenReady(true)
  }, [])
  useReadyOnce(screenReady, props.onReady)

  return (
    <ReadoutScreen
      title={playgroundTitle}
      query={() => [
        ...linePositionsTopDown.map((position) => {
          const chosen = state.line === position
          return (
            <Text key={position} bold={chosen} wrap="truncate-end">
              {chosen ? focusMarker : unfocusedMarker}
              {recordLine(position, state.transformation[position - 1])}
            </Text>
          )
        }),
        <Text key="hint" dimColor wrap="truncate-end">
          {unfocusedMarker}
          {linesHint}
        </Text>,
      ]}
      queryRows={linesRows}
      sections={{ locked: false, explored: state.shown.sections }}
      dimmed={false}
      wrapWidth={props.wrapWidth}
      colour={colour}
      footer={{ keyHints: keyHints.readout, bottomLine: playgroundNote }}
      keysHeld={ended}
      takesKeys={readoutPaneActive}
      openingTab="standing"
      onQuit={escape}
      onInterrupt={interrupt}
      onReady={markScreenReady}
    />
  )
}
