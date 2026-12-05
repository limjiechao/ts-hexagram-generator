import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { isQuery, type Query } from '@hexagram/consultation-journal/query'
import { divinedAtText } from '@hexagram/presentation/build-readout'
import { Box, useInput, useWindowSize } from 'ink'
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import type { CommandSignals } from '#src/commands/entry-point.js'
import { paletteFor, type Palette } from '#src/readout/palette.js'
import type {
  AutomaticDivisionSteps,
  AutomaticEnding,
  AutomaticEvent,
  AutomaticStage,
  Confirming,
  KeepOutcome,
  QuitBy,
} from '#src/viewer/automatic-flow.js'
import { Confirmation, confirmationRows } from '#src/viewer/confirmation.js'
import { QueryBlock, queryBlockRows } from '#src/viewer/playback-boxes.js'
import type {
  FooterContent,
  ScreenSections,
} from '#src/viewer/readout-screen-model.js'
import { ReadoutScreen, type BelowTabsBox } from '#src/viewer/readout-screen.js'
import { useLatest } from '#src/viewer/use-latest.js'
import {
  abandonCasting,
  abandonCastingToHome,
  blankQueryLine,
  consultationKeptLine,
  discardConsultation,
  discardConsultationToHome,
  keepFailedLine,
  keepingLine,
  keptViewerTitle,
  keyHints,
  keyHintsEscapingTo,
  leaveQuery,
  leaveQueryToHome,
  queryHint,
  type ConfirmationWording,
  type EscapeTo,
} from '#src/viewer/viewer-wording.js'

/*
 * The casting Viewers' shared shell (CLI manual, sections 6.1, 6.3 and
 * 6.4): the Query block, the Readout built, the keep and the unlock, the
 * three confirmations before quitting, the footer, and the error boundary
 * that reports a Viewer failing as it is drawn. A Division Method supplies
 * the rest, through `CastingDivision`: what the Query's Enter begins, the
 * stages in which its Casting is made, the Casting tab, and the box below
 * the tabs while it is made.
 */

/** The Query box's stage, the same in every casting Viewer. */
type QueryStage = Extract<AutomaticStage, { readonly stage: 'query' }>

/** The stages after the Casting is made, the same in every casting Viewer. */
type SettlingStage = Extract<
  AutomaticStage,
  { readonly stage: 'building' | 'keeping' | 'kept' | 'keep failed' }
>

/** The stages the shell draws and runs itself. */
export type ShellStage = QueryStage | SettlingStage

/** A casting Viewer's stage: the shell's, or one its Division owns. */
export type CastingStage<Own> = ShellStage | Own

export interface CastingState<Own> {
  readonly stage: CastingStage<Own>
  readonly confirming: Confirming
}

/** The stages in which the Casting tab is shown locked. */
export type LockedStage<Own> =
  | QueryStage
  | Extract<SettlingStage, { readonly stage: 'building' | 'keeping' }>
  | Own

/** The events the shell sends; a Division's own events are beside them. */
export type ShellEvent = Extract<
  AutomaticEvent,
  {
    readonly event:
      | 'query typed'
      | 'query entered'
      | 'readout built'
      | 'kept'
      | 'keep failed'
      | 'retried'
      | 'quit asked'
      | 'confirmed'
      | 'cancelled'
  }
>

/** The steps the shell runs itself: the Readout and the keep. */
export type ShellSteps = Pick<AutomaticDivisionSteps, 'readout' | 'keep'>

/** What a Division may do to the Viewer while its Casting is made. */
export interface DivisionControls<Own, Event> {
  readonly send: (event: Event | ShellEvent) => void
  readonly end: (ending: AutomaticEnding) => void
  /**
   * The stage the last event left, not a render's, so keys read together
   * each meet what the one before left.
   */
  readonly stage: () => CastingStage<Own>
  /**
   * Whether the last event left a confirmation open, not a render, so a
   * key read together with the one that opens it meets it open.
   */
  readonly asking: () => boolean
}

/**
 * The box below the tabs while a Round is shown or awaited; `key` changes
 * with the Round, setting its pan back to 0.
 */
export interface RoundBox {
  readonly key: string
  readonly rows: number
  readonly columns: number
  readonly render: (innerColumns: number, pan: number) => ReactNode
}

/**
 * What a Division Method supplies the shell. The shell reads it afresh at
 * each event, so a wrapper may build it at each render.
 */
export interface CastingDivision<
  Own extends { readonly stage: string },
  Event,
> {
  /** The line above the Query. */
  readonly title: string
  readonly opening: CastingState<Own>
  /** The Division's state machine, the shell's events among its own. */
  readonly next: (
    state: CastingState<Own>,
    event: Event | ShellEvent,
  ) => CastingState<Own>
  /** What quitting asks first, by the stage. */
  readonly confirmationFor: (
    stage: CastingStage<Own>,
  ) => Exclude<Confirming, 'none'> | 'nothing' | 'held'
  /** Tells the shell's stages from the Division's own. */
  readonly split: (
    stage: CastingStage<Own>,
  ) => { readonly shell: ShellStage } | { readonly own: Own }
  /** The Query's Enter on a Query that is not blank: the Casting begins. */
  readonly begin: (query: Query, controls: DivisionControls<Own, Event>) => void
  /** The Query the Query box shows in the Division's own stages. */
  readonly queryOf: (stage: Own) => string
  /**
   * The locked Casting tab's text, and the ledger row it keeps in view
   * once the Casting begins; while the Query is typed the tab shows its
   * top, whatever row is given.
   */
  readonly casting: (
    stage: LockedStage<Own>,
    palette: Palette,
  ) => { readonly text: string; readonly follow: number }
  readonly footer: (stage: Own) => Omit<FooterContent, 'status'>
  /**
   * The event `Escape` sends in the Division's own stage, if any, in place
   * of asking to quit, as when it closes an overlay the Division draws.
   * Unset, or giving undefined, `Escape` asks to quit as `Ctrl+C` does.
   */
  readonly escape?: (stage: Own) => Event | undefined
  /**
   * Whether the Division's box holds every key from the screen, as the
   * Query box does; quitting is then heard by the shell.
   */
  readonly holdsKeys: (stage: Own) => boolean
  /**
   * A screen of the Division's own in place of the whole casting screen,
   * if any, a confirmation opening on it. Unset, or giving undefined, the
   * casting screen is drawn; it stays mounted, hidden, under the other, so
   * it goes on where it was once the other closes.
   */
  readonly screen?: (
    stage: Own,
    options: {
      readonly confirmation: ReactNode
      readonly controls: DivisionControls<Own, Event>
    },
  ) => ReactNode
  /**
   * The Round's box below the tabs, if any; hidden, not unmounted, while
   * a confirmation is open, so the Round goes on once it closes.
   */
  readonly roundBox: (
    stage: Own,
    options: {
      readonly innerColumns: number
      readonly asking: boolean
      readonly controls: DivisionControls<Own, Event>
    },
  ) => RoundBox | undefined
}

export interface CastingViewerShellProps<
  Own extends { readonly stage: string },
  Event,
> {
  readonly steps: ShellSteps
  readonly division: CastingDivision<Own, Event>
  /** False under `NO_COLOR`: the Readout and the chrome carry no colour. */
  readonly colour: boolean
  /** `--wrap-width`, capped to the terminal's width. */
  readonly wrapWidth: number
  /**
   * Where `Escape` goes where it would end the Viewer, as its key lines and
   * the confirmations it opens say: `quit` when not given, `Home` when Home
   * opened it (CLI manual, section 6.1).
   */
  readonly escapeTo?: EscapeTo
  /**
   * The run's interrupt: a `SIGINT` from outside the terminal's keys asks
   * to quit as `Ctrl+C` does. The Viewer removes its listener as it ends.
   */
  readonly signals: CommandSignals
  /** Called once, with how it ended; the run then closes the screen. */
  readonly onEnd: (ending: AutomaticEnding) => void
  /** Called once the screen's key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * Called each time a confirmation's key handler is bound, once for each
   * confirmation opened (ADR-0012).
   */
  readonly onConfirmationReady?: () => void
}

/**
 * A casting Viewer: it opens with an empty Query box; on a Query its
 * Division begins the Casting, on the locked Casting tab; once the Casting
 * is made it builds the Readout, keeps the Consultation, and unlocks the
 * tabs on the Readout, the footer naming the file it was kept in. A failed
 * keep leaves the Readout shown with the failure, `r` retrying; quitting
 * then asks to discard it.
 *
 * Should drawing it throw, it ends with `screen failed`, so the run can
 * take it down: a keep already running completes first, and the ending
 * carries the last keep's outcome; a keep owed but not yet started is not
 * run.
 */
export function CastingViewerShell<
  Own extends { readonly stage: string },
  Event,
>(props: CastingViewerShellProps<Own, Event>): ReactElement {
  const ended = useRef(false)
  const onEnd = useLatest(props.onEnd)
  const end = useCallback(
    (ending: AutomaticEnding): void => {
      if (ended.current) return
      ended.current = true
      onEnd.current(ending)
    },
    [onEnd],
  )
  // Set once the boundary has caught a throw: from then on no keep starts,
  // and the drawn Viewer's own endings, gone with it, are not heard.
  const crashed = useRef(false)
  const bodyEnded = useCallback(
    (ending: AutomaticEnding): void => {
      if (!crashed.current) end(ending)
    },
    [end],
  )
  // The keep running, if any, and the last one's outcome, which outlive
  // the drawn Viewer should it throw.
  const keeps = useRef<{
    running: Promise<unknown> | undefined
    last: KeepOutcome | undefined
  }>({ running: undefined, last: undefined })
  const { steps } = props
  const watched = useMemo(
    (): ShellSteps => ({
      readout: (consultation) => steps.readout(consultation),
      keep: (consultation) => {
        if (crashed.current)
          return Promise.reject(
            new Error('the Viewer failed as it was drawn; no keep starts'),
          )
        const keeping = steps.keep(consultation).then((outcome) => {
          keeps.current.last = outcome
          return outcome
        })
        keeps.current.running = keeping
        return keeping
      },
    }),
    [steps],
  )
  const drawingFailed = useCallback((): void => {
    crashed.current = true
    const endWithKeep = (): void => {
      const keep = keeps.current.last
      end(
        keep === undefined
          ? { ending: 'screen failed' }
          : { ending: 'screen failed', keep },
      )
    }
    // Whether the keep settles or rejects, the screen's failure is the
    // ending.
    Promise.resolve(keeps.current.running).then(endWithKeep, endWithKeep)
  }, [end])
  return (
    <DrawingBoundary onFailed={drawingFailed}>
      <ShellBody {...props} steps={watched} onEnd={bodyEnded} />
    </DrawingBoundary>
  )
}

/**
 * Catches an error thrown while a screen is drawn, a Viewer or
 * `hexagram-history`'s, or by its effects, draws nothing after it, and
 * says the screen failed. The error itself is not handed on: a screen's
 * failure ends the run with one line, never the error's stack.
 */
export class DrawingBoundary extends Component<
  { readonly onFailed: () => void; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false }

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true }
  }

  override componentDidCatch(): void {
    this.props.onFailed()
  }

  override render(): ReactNode {
    return this.state.failed ? null : this.props.children
  }
}

/** The Viewer as drawn, inside its boundary. */
function ShellBody<Own extends { readonly stage: string }, Event>(
  props: CastingViewerShellProps<Own, Event>,
): ReactElement {
  const { steps, colour, division } = props
  const { columns } = useWindowSize()
  // The Query slot and the box below the tabs get the screen's columns less
  // its padding and scrollbar, as the screen gives its tabs.
  const innerColumns = Math.max(1, columns - 3)
  const palette = paletteFor(colour)

  const [state, setState] = useState(division.opening)
  // The state as of the last event, read at once by the next: two keys in
  // one read, or a key and the confirmation's, each meet the state the one
  // before left.
  const stateRef = useRef(division.opening)
  const ended = useRef(false)
  // Read through refs, so a new `onEnd`, `steps` or `division` from the
  // run never starts a stage's steps again: a keep runs once.
  const onEnd = useLatest(props.onEnd)
  const latestSteps = useLatest(steps)
  const latestDivision = useLatest(division)

  const end = useCallback(
    (ending: AutomaticEnding): void => {
      if (ended.current) return
      ended.current = true
      onEnd.current(ending)
    },
    [onEnd],
  )
  const send = useCallback(
    (event: Event | ShellEvent): CastingState<Own> => {
      if (ended.current) return stateRef.current
      const after = latestDivision.current.next(stateRef.current, event)
      stateRef.current = after
      setState(after)
      return after
    },
    [latestDivision],
  )
  const controls: DivisionControls<Own, Event> = {
    send,
    end,
    stage: () => stateRef.current.stage,
    asking: () => stateRef.current.confirming !== 'none',
  }

  const onEnter = (): void => {
    const after = send({ event: 'query entered' })
    if (after.confirming !== 'none') return
    const entered = division.split(after.stage)
    if (!('shell' in entered) || entered.shell.stage !== 'query') return
    // The draw and the one Clock read happen in the Division's steps, at
    // the Query's Enter or after, never before.
    const query = entered.shell.draft
    if (!isQuery(query)) return
    division.begin(query, controls)
  }

  // The key that opened the confirmation now asked, which a confirmed quit
  // names: read at once by `confirm`, and drawn, since the box says where
  // `Y` goes by the key that opened it.
  const askedBy = useRef<QuitBy>('escape')
  const [openedBy, setOpenedBy] = useState<QuitBy>('escape')
  const quit = useCallback(
    (by: QuitBy): void => {
      const { stage, confirming } = stateRef.current
      if (confirming !== 'none' || ended.current) return
      const asked = latestDivision.current.confirmationFor(stage)
      if (asked === 'held') return
      if (asked !== 'nothing') {
        askedBy.current = by
        setOpenedBy(by)
        send({ event: 'quit asked' })
        return
      }
      const quitting = latestDivision.current.split(stage)
      end(
        'shell' in quitting && quitting.shell.stage === 'kept'
          ? { ending: 'quit once kept', file: quitting.shell.file, by }
          : { ending: 'quit', by },
      )
    },
    [end, send, latestDivision],
  )
  const interrupt = useCallback((): void => {
    quit('interrupt')
  }, [quit])

  // `Escape` is the Division's first, should it claim it in its own stage;
  // otherwise it asks to quit.
  const escape = (): void => {
    const { stage: latest, confirming: open } = stateRef.current
    if (open === 'none' && !ended.current) {
      const escaping = latestDivision.current.split(latest)
      const claimed =
        'own' in escaping
          ? latestDivision.current.escape?.(escaping.own)
          : undefined
      if (claimed !== undefined) {
        send(claimed)
        return
      }
    }
    quit('escape')
  }

  const confirm = (): void => {
    const { confirming } = stateRef.current
    if (confirming === 'none') return
    send({ event: 'confirmed' })
    end({ ending: endingConfirmed[confirming], by: askedBy.current })
  }

  // A SIGINT from outside the terminal's keys asks to quit as Ctrl+C does.
  const { signals } = props
  useEffect(() => {
    signals.on('SIGINT', interrupt)
    return () => {
      signals.off('SIGINT', interrupt)
    }
  }, [signals, interrupt])

  // The steps each stage asks for, run once as the stage is entered.
  const { stage, confirming } = state
  useEffect(() => {
    const entered = latestDivision.current.split(stage)
    if (!('shell' in entered)) return
    const { shell } = entered
    if (shell.stage === 'building') {
      const { consultation } = shell
      const buildThenKeep = async (): Promise<void> => {
        let readout: Awaited<ReturnType<ShellSteps['readout']>>
        try {
          readout = await latestSteps.current.readout(consultation)
        } catch (error) {
          // An error that is no port's failure never costs the
          // Consultation: it is kept first, then the Viewer ends with the
          // error.
          let keep: KeepOutcome | undefined
          try {
            keep = await latestSteps.current.keep(consultation)
          } catch {
            // The keep threw too: the first error is the one to end with.
          }
          end(
            keep === undefined
              ? { ending: 'threw', error }
              : { ending: 'threw', error, keep },
          )
          return
        }
        if (readout.outcome === 'built') {
          send({ event: 'readout built', sections: readout.sections })
          return
        }
        // Without the Catalogue there is no Readout to show, but the
        // Consultation is kept all the same, as plain casting keeps it.
        const keep = await latestSteps.current.keep(consultation)
        end({ ending: 'catalogue failed', keep })
      }
      buildThenKeep().catch((error: unknown) => {
        end({ ending: 'threw', error })
      })
    } else if (shell.stage === 'keeping') {
      latestSteps.current
        .keep(shell.consultation)
        .then((keep) => {
          send(
            keep.outcome === 'kept'
              ? { event: 'kept', file: keep.file }
              : { event: 'keep failed' },
          )
        })
        .catch((error: unknown) => {
          end({ ending: 'threw', error })
        })
    }
  }, [stage, latestSteps, latestDivision, send, end])

  const split = division.split(stage)
  const own = 'own' in split ? split.own : undefined
  // The `kept` stage carries the Readout and the file alone, so the
  // Consultation the stages before it carried is held here: its Query stays
  // in the box, and its Divined At joins the title.
  const [consultation, setConsultation] = useState<CastConsultation>()
  const carried =
    'shell' in split && 'consultation' in split.shell
      ? split.shell.consultation
      : undefined
  if (carried !== undefined && carried !== consultation)
    setConsultation(carried)
  const kept = 'shell' in split && split.shell.stage === 'kept'
  const boxHoldsKeys =
    own === undefined ? stage.stage === 'query' : division.holdsKeys(own)
  const heldKeys = boxHoldsKeys && confirming === 'none'
  const retryKey = stage.stage === 'keep failed' && confirming === 'none'
  // While the Query box is open it holds every key from the screen, so
  // typing never scrolls the tabs; quitting is heard here instead.
  useInput(
    (input, key) => {
      if (key.escape) {
        if (heldKeys) escape()
      } else if (key.ctrl && input === 'c') {
        if (heldKeys) interrupt()
      } else if (retryKey && input === 'r' && !key.ctrl && !key.meta)
        send({ event: 'retried' })
    },
    { isActive: heldKeys || retryKey },
  )

  const shown = shownBy(split)
  let sections: ScreenSections
  let follow: number | undefined
  if ('unlocked' in shown)
    sections = { locked: false, sections: shown.unlocked.sections }
  else {
    const casting = division.casting(shown.locked, palette)
    sections = { locked: true, casting: casting.text }
    // No Line is being cast yet, so the tab opens at its heading.
    follow = stage.stage === 'query' ? undefined : casting.follow
  }
  const draft =
    'own' in split
      ? division.queryOf(split.own)
      : queryOf(split.shell, consultation)

  const queryBlock = (columnsInside: number): ReactNode => (
    <QueryBlock
      draft={draft}
      // Kept bound while a confirmation is open, its keys then changing
      // nothing in the flow, so it hears the next key the moment the
      // confirmation closes.
      editing={stage.stage === 'query'}
      innerColumns={columnsInside}
      colour={colour}
      onDraft={(edit) => {
        // Applied to the draft the last event left, not this render's.
        const latest = stateRef.current.stage
        const typing = division.split(latest)
        if ('shell' in typing && typing.shell.stage === 'query')
          send({ event: 'query typed', draft: edit(typing.shell.draft) })
      }}
      onEnter={onEnter}
    />
  )
  const escapeTo = props.escapeTo ?? 'quit'
  const confirmation =
    confirming === 'none'
      ? undefined
      : (escapeTo === 'Home' && openedBy === 'escape'
          ? confirmationWordingToHome
          : confirmationWording)[confirming]
  const footer =
    'own' in split ? division.footer(split.own) : footerFor(split.shell)
  const confirmationBox =
    confirmation === undefined ? null : (
      <Confirmation
        wording={confirmation}
        innerColumns={innerColumns}
        colour={colour}
        onConfirm={confirm}
        onCancel={() => {
          send({ event: 'cancelled' })
        }}
        onReady={props.onConfirmationReady}
      />
    )
  const asking = confirmationBox !== null
  const ownScreen =
    own === undefined
      ? undefined
      : division.screen?.(own, { confirmation: confirmationBox, controls })
  const box = belowTabs({
    round:
      own === undefined
        ? undefined
        : division.roundBox(own, { innerColumns, asking, controls }),
    innerColumns,
    // Drawn on the Division's screen instead, so only one hears its keys.
    confirming: ownScreen === undefined ? confirmationBox : null,
    confirmationHeight:
      confirmation === undefined
        ? 0
        : confirmationRows(confirmation, innerColumns),
  })

  const screen = (
    <ReadoutScreen
      title={
        kept && consultation !== undefined
          ? keptViewerTitle(
              division.title,
              divinedAtText(consultation.divinedAt),
            )
          : division.title
      }
      // The Query block stays from the first frame until the screen closes,
      // never replaced by the Readout's Query section, so nothing below it
      // moves (CLI manual, section 6.3).
      query={queryBlock}
      queryRows={queryBlockRows(draft, innerColumns)}
      sections={sections}
      dimmed={stage.stage === 'query'}
      wrapWidth={props.wrapWidth}
      colour={colour}
      box={box}
      follow={follow}
      footer={{
        ...footer,
        keyHints: keyHintsEscapingTo(footer.keyHints, escapeTo),
      }}
      // A Division's own screen hides the Readout, which must hear no key.
      keysHeld={
        confirming !== 'none' || boxHoldsKeys || ownScreen !== undefined
      }
      onQuit={escape}
      onInterrupt={interrupt}
      onReady={props.onReady}
    />
  )
  return (
    <Box flexDirection="column">
      <Box display={ownScreen === undefined ? 'flex' : 'none'}>{screen}</Box>
      {ownScreen}
    </Box>
  )
}

/** How the Viewer ends once a confirmation is answered yes. */
const endingConfirmed: Readonly<
  Record<Exclude<Confirming, 'none'>, 'quit' | 'abandoned' | 'discarded'>
> = {
  'leave query': 'quit',
  'abandon casting': 'abandoned',
  'discard consultation': 'discarded',
}

const confirmationWording: Readonly<
  Record<Exclude<Confirming, 'none'>, ConfirmationWording>
> = {
  'leave query': leaveQuery,
  'abandon casting': abandonCasting,
  'discard consultation': discardConsultation,
}

const confirmationWordingToHome: Readonly<
  Record<Exclude<Confirming, 'none'>, ConfirmationWording>
> = {
  'leave query': leaveQueryToHome,
  'abandon casting': abandonCastingToHome,
  'discard consultation': discardConsultationToHome,
}

/** The stages in which the tabs are unlocked on the Readout. */
type UnlockedStage = Extract<
  SettlingStage,
  { readonly stage: 'kept' | 'keep failed' }
>

/** Whether the tabs are unlocked on the Readout, or locked on the Casting. */
function shownBy<Own>(
  split: { readonly shell: ShellStage } | { readonly own: Own },
):
  | { readonly unlocked: UnlockedStage }
  | { readonly locked: LockedStage<Own> } {
  if ('own' in split) return { locked: split.own }
  const { shell } = split
  return shell.stage === 'kept' || shell.stage === 'keep failed'
    ? { unlocked: shell }
    : { locked: shell }
}

/**
 * The Query in the shell's stages, which the Query box shows; once kept,
 * the kept Consultation's.
 */
function queryOf(
  stage: ShellStage,
  consultation: CastConsultation | undefined,
): string {
  if (stage.stage === 'kept') return consultation?.query ?? ''
  if (stage.stage === 'query') return stage.draft
  return stage.consultation.query
}

/** The footer's key hints and bottom line in the shell's stages. */
function footerFor(stage: ShellStage): Omit<FooterContent, 'status'> {
  switch (stage.stage) {
    case 'query':
      return {
        keyHints: keyHints.query,
        bottomLine: stage.blankRefused ? blankQueryLine : queryHint,
      }
    case 'building':
    case 'keeping':
      // Quitting is held until the keep settles, so no key is offered.
      return { keyHints: '', bottomLine: keepingLine }
    case 'kept':
      return {
        keyHints: keyHints.readout,
        bottomLine: consultationKeptLine(stage.file, paletteFor(false)),
      }
    case 'keep failed':
      return { keyHints: keyHints.keepFailed, bottomLine: keepFailedLine }
  }
}

/**
 * The box below the tabs: the Division's Round box, if any; a confirmation
 * when one is open. A confirmation opened while a Round is shown hides the
 * Round's box rather than unmounting it, so the Round goes on from where
 * it stopped once the confirmation closes.
 */
function belowTabs(options: {
  readonly round: RoundBox | undefined
  readonly innerColumns: number
  readonly confirming: ReactNode
  readonly confirmationHeight: number
}): BelowTabsBox | undefined {
  const { round, innerColumns, confirming, confirmationHeight } = options
  const asking = confirming !== null
  if (round === undefined)
    return asking
      ? {
          rows: confirmationHeight,
          columns: innerColumns,
          panResetKey: 'confirmation',
          render: () => confirming,
        }
      : undefined
  return {
    rows: asking ? confirmationHeight : round.rows,
    columns: asking ? innerColumns : round.columns,
    panResetKey: round.key,
    render: (columnsInside, pan) => (
      <Box flexDirection="column">
        <Box display={asking ? 'none' : 'flex'}>
          {round.render(columnsInside, pan)}
        </Box>
        {confirming}
      </Box>
    ),
  }
}
