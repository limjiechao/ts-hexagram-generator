import { Box, Text, useInput, useStdout, useWindowSize } from 'ink'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import { textWidth } from '#src/readout/text-width.js'
import {
  following,
  moved,
  openingScreenOf,
  screenMoveFor,
  tabsOf,
  wrapsText,
  type FooterContent,
  type ScreenSections,
  type TabExtent,
  type TabId,
  type Tabs,
} from '#src/viewer/readout-screen-model.js'
import {
  columnsOf,
  columnWindow,
  cutAtEnd,
  cutAtStart,
  rowsOf,
  withoutCodes,
} from '#src/viewer/terminal-text.js'
import {
  collapsedTabCount,
  horizontalStatus,
  numberedTabLabel,
  tabLabels,
  verticalStatus,
  wrapChip,
} from '#src/viewer/viewer-wording.js'

/**
 * A box drawn between the tabs' text and the footer: the settling slider,
 * the typed reveal, or a confirmation. `render` takes the columns inside
 * the screen's padding and the box's pan, which `<` and `>` move when the
 * box is wider than the terminal; `panResetKey` changing (a new Round)
 * sets the pan back to 0.
 */
export interface BelowTabsBox {
  /** The rows it takes; a confirmation's are `confirmationRows`'. */
  readonly rows: number
  readonly columns: number
  readonly panResetKey: string
  readonly render: (innerColumns: number, pan: number) => ReactNode
}

export interface ReadoutScreenProps {
  /** The line above the Query. */
  readonly title: string
  /**
   * The slot above the tabs: a Consultation's Query block, the same from
   * the first frame until the screen closes, or the Playground's Lines.
   * `queryRows` is the rows it takes, so the tabs sit right below it.
   */
  readonly query: (innerColumns: number) => ReactNode
  readonly queryRows: number
  readonly sections: ScreenSections
  /** Whether the tabs' text is dimmed, as while the Query is typed. */
  readonly dimmed: boolean
  /** The content wrap width (`--wrap-width`), capped to the terminal's. */
  readonly wrapWidth: number
  /**
   * Whether the screen's own chrome is coloured. Without colour, as under
   * `NO_COLOR`, it keeps bold, inverse and dim, which carry no colour, so
   * the active tab and a dimmed placeholder still show (ADR-0010).
   */
  readonly colour: boolean
  readonly box?: BelowTabsBox
  /** The ledger row the Casting tab keeps in view while it plays back. */
  readonly follow?: number
  /** The footer's key hints and bottom line; the screen adds the status. */
  readonly footer: Omit<FooterContent, 'status'>
  /** While true, every key is left to the confirmation that holds them. */
  readonly keysHeld: boolean
  /**
   * Whether the screen takes the key that has just arrived, asked as each
   * one does, so a key read in one chunk with the key that changed the
   * answer meets the new one; every key when not given. The Playground's
   * Readout pane takes them only while it is active.
   */
  readonly takesKeys?: () => boolean
  /** The tab it opens on, else its tabs' first. */
  readonly openingTab?: TabId
  /** `Escape`. */
  readonly onQuit: () => void
  /** `Ctrl+C`. */
  readonly onInterrupt: () => void
  /**
   * Called once, after the screen's key handler is bound, so a test writes
   * its first key only then (ADR-0012).
   */
  readonly onReady?: () => void
}

/**
 * The full-screen Readout: the title, the Query, the tab bar, the active
 * tab's text scrolled and panned with a scrollbar beside it, the box below
 * the tabs, and the two-line footer, all within the terminal's rows and
 * columns, which a resize changes (CLI manual, sections 5 and 6.1). It
 * owns the tabs, scroll and pan (`readout-screen-model.ts`), and nothing
 * of the Casting or the keep.
 */
export function ReadoutScreen(props: ReadoutScreenProps): ReactElement {
  const { sections, box, colour } = props
  const { columns, rows } = useWindowSize()
  const { stdout } = useStdout()
  // The padding's two columns and the scrollbar's one.
  const innerColumns = Math.max(1, columns - 3)
  const viewportRows = Math.max(
    1,
    rows - chromeRows - props.queryRows - (box?.rows ?? 0),
  )
  const tabs = tabsOf(sections)
  const [state, setState] = useState(() =>
    openingScreenOf(tabs, props.openingTab),
  )
  const active: TabId = sections.locked ? 'casting' : state.active
  const wrapWidth = Math.max(1, Math.min(innerColumns, props.wrapWidth))

  const views = useTabViews(sections, wrapWidth)
  const view = views[active]
  const boxOverflow =
    box === undefined ? 0 : Math.max(0, box.columns - innerColumns)
  const extentOf = (tab: TabView): TabExtent => ({
    rows: tab.rows.length,
    columns: tab.columns,
    viewportRows,
    viewportColumns: innerColumns,
    boxOverflow,
  })
  const extent = extentOf(view)

  // A new Round's box starts unpanned.
  const [panResetKey, setPanResetKey] = useState(box?.panResetKey)
  if (box?.panResetKey !== panResetKey) {
    setPanResetKey(box?.panResetKey)
    setState((screen) => ({ ...screen, boxPan: 0 }))
  }

  // The followed row is seated again only when it, or the viewport it is
  // seated in, changes, so the user's own scrolling between Lines is kept.
  const followKey =
    props.follow === undefined
      ? undefined
      : `${String(props.follow)}:${String(viewportRows)}`
  const [followedKey, setFollowedKey] = useState<string>()
  if (followKey !== followedKey) {
    setFollowedKey(followKey)
    const { follow } = props
    if (follow !== undefined) {
      const castingExtent = extentOf(views.casting)
      // The screen's first row is a blank one above the text.
      setState((screen) => following(screen, follow + 1, castingExtent))
    }
  }

  useInput(
    (input, key) => {
      if (props.takesKeys?.() === false) return
      const move = screenMoveFor(input, key, {
        tabs,
        locked: sections.locked,
        boxPans: boxOverflow > 0,
        viewportRows,
      })
      if (move === undefined) return
      if (move.move === 'quit') props.onQuit()
      else if (move.move === 'interrupt') props.onInterrupt()
      // A key read with another in one chunk meets the tab the first one
      // chose, so the extent is that tab's, not this render's.
      else
        setState((screen) => {
          const tab = sections.locked ? 'casting' : screen.active
          return moved(screen, move, extentOf(views[tab]), tabs)
        })
    },
    { isActive: !props.keysHeld },
  )
  // Declared after `useInput`, so it runs once Ink has bound the handler
  // (ADR-0012), and only once the screen is drawn at its terminal's own
  // size, so a key never meets a frame a pending resize is about to
  // replace; the ref keeps it to one call.
  const ready = useRef(false)
  useEffect(() => {
    if (ready.current) return
    if (stdout.columns !== columns || stdout.rows !== rows) return
    ready.current = true
    props.onReady?.()
  })

  // Scrolling by nothing clamps the tab's position to what the terminal
  // now shows, as after a resize, without moving it.
  const { row, column } = moved(
    { ...state, active },
    { move: 'scroll', by: 0 },
    extent,
    tabs,
  ).positions[active]
  const shown = view.rows
    .slice(row, row + viewportRows)
    .map((line) => columnWindow(line, column, innerColumns))
  const status = [
    ...(extent.rows > viewportRows
      ? [
          verticalStatus(
            row + 1,
            Math.min(row + viewportRows, extent.rows),
            extent.rows,
          ),
        ]
      : []),
    ...(extent.columns > innerColumns
      ? [
          horizontalStatus(
            column + 1,
            Math.min(column + innerColumns, extent.columns),
            extent.columns,
          ),
        ]
      : []),
    ...(view.wrappedAt === undefined ? [] : [wrapChip(view.wrappedAt)]),
  ]
  const grey = colour ? 'gray' : undefined

  return (
    <Box
      flexDirection="column"
      paddingX={1}
      width={columns}
      height={rows}
      overflow="hidden"
    >
      <Box height={1} flexShrink={0}>
        <Text bold color={grey} wrap="truncate-end">
          {props.title}
        </Text>
      </Box>
      <Box
        height={props.queryRows}
        width={innerColumns}
        flexShrink={0}
        flexDirection="column"
        overflow="hidden"
      >
        {props.query(innerColumns)}
      </Box>
      <Box marginTop={1} height={1} flexShrink={0}>
        <TabBar
          tabs={tabs}
          active={active}
          locked={sections.locked}
          innerColumns={innerColumns}
        />
      </Box>
      <Box height={viewportRows} flexShrink={0} flexDirection="row">
        <Box width={innerColumns} flexDirection="column" overflow="hidden">
          {props.dimmed ? (
            <Text dimColor>{withoutCodes(shown.join('\n'))}</Text>
          ) : (
            <Text>{shown.join('\n')}</Text>
          )}
        </Box>
        <Box width={1} flexShrink={0}>
          <Scrollbar row={row} rows={extent.rows} viewportRows={viewportRows} />
        </Box>
      </Box>
      {box === undefined ? null : (
        <Box marginTop={1} height={box.rows} flexShrink={0} overflow="hidden">
          {box.render(innerColumns, Math.min(state.boxPan, boxOverflow))}
        </Box>
      )}
      <Footer
        content={{ ...props.footer, status }}
        innerColumns={innerColumns}
        colour={colour}
        spaced={box === undefined}
      />
    </Box>
  )
}

/**
 * The rows the screen takes besides the Query slot, the tabs' text and the
 * box: the title, the blank row and the tab bar above the text, and the
 * blank row and the footer's two below it.
 */
export const chromeRows = 6

/**
 * A tab's text as the screen scrolls through it: its rows, wrapped or not,
 * between a blank row above and one below, as today; the widest row's
 * columns; and the width it wraps at when that is narrower than its text.
 */
interface TabView {
  readonly rows: readonly string[]
  readonly columns: number
  readonly wrappedAt: number | undefined
}

/**
 * A tab's text; while locked, only the Casting tab has any, and a
 * Transformation explored has no Casting tab.
 */
function textOf(sections: ScreenSections, tab: TabId): string {
  if (sections.locked) return tab === 'casting' ? sections.casting : ''
  if ('explored' in sections)
    return tab === 'casting' ? '' : sections.explored[tab]
  return sections.sections[tab]
}

/** Every tab's view, built again only when its text or the width changes. */
function useTabViews(
  sections: ScreenSections,
  wrapWidth: number,
): Readonly<Record<TabId, TabView>> {
  const casting = textOf(sections, 'casting')
  const transformation = textOf(sections, 'transformation')
  const standing = textOf(sections, 'standing')
  const emerging = textOf(sections, 'emerging')
  return useMemo(
    () => ({
      casting: tabView(casting, 'casting', wrapWidth),
      transformation: tabView(transformation, 'transformation', wrapWidth),
      standing: tabView(standing, 'standing', wrapWidth),
      emerging: tabView(emerging, 'emerging', wrapWidth),
    }),
    [casting, transformation, standing, emerging, wrapWidth],
  )
}

function tabView(text: string, tab: TabId, wrapWidth: number): TabView {
  const wraps = wrapsText(tab)
  const textColumns = Math.max(0, ...text.split('\n').map(columnsOf))
  const wrappedAt = wraps && wrapWidth < textColumns ? wrapWidth : undefined
  const rows = ['', ...rowsOf(text, wraps ? wrapWidth : undefined), '']
  return { rows, columns: Math.max(...rows.map(columnsOf)), wrappedAt }
}

/**
 * Every tab, numbered, the active one bold and inverse and the others dim
 * between dim ` · `; when too narrow for them all, the active one and its
 * count; while locked, the active one alone. As today.
 */
function TabBar(props: {
  readonly tabs: Tabs
  readonly active: TabId
  readonly locked: boolean
  readonly innerColumns: number
}): ReactElement {
  const tabIds: readonly TabId[] = props.tabs
  const position = tabIds.indexOf(props.active) + 1
  const cell = (tab: TabId): string =>
    ` ${numberedTabLabel(tabIds.indexOf(tab) + 1, tabLabels[tab])} `
  const activeCell = (
    <Text bold inverse>
      {cell(props.active)}
    </Text>
  )
  if (props.locked) return activeCell
  const separator = ' · '
  const allColumns =
    tabIds.reduce((sum, tab) => sum + textWidth(cell(tab)), 0) +
    textWidth(separator) * (tabIds.length - 1)
  if (allColumns > props.innerColumns)
    return (
      <Text wrap="truncate-end">
        {activeCell}
        <Text dimColor>{collapsedTabCount(position, tabIds.length)}</Text>
      </Text>
    )
  return (
    <Text>
      {tabIds.map((tab, index) => (
        <Text key={tab}>
          {index === 0 ? '' : <Text dimColor>{separator}</Text>}
          {tab === props.active ? (
            activeCell
          ) : (
            <Text dimColor>{cell(tab)}</Text>
          )}
        </Text>
      ))}
    </Text>
  )
}

/**
 * The scrollbar beside the tabs' text: a handle the share of the text in
 * view, over a track, when the text is taller than the viewport; blank
 * otherwise, so nothing beside it moves. As today.
 */
export function Scrollbar(props: {
  readonly row: number
  readonly rows: number
  readonly viewportRows: number
}): ReactElement {
  const { row, rows, viewportRows } = props
  if (rows <= viewportRows)
    return (
      <Text>{Array.from({ length: viewportRows }, () => ' ').join('\n')}</Text>
    )
  const handleRows = Math.max(
    1,
    Math.floor((viewportRows * viewportRows) / rows),
  )
  // Clamped, so a row past the last full viewport, as the browse list's
  // last page shows, keeps the handle in the bottom cell.
  const handleTop = Math.min(
    viewportRows - handleRows,
    Math.floor(
      (row * (viewportRows - handleRows)) / Math.max(1, rows - viewportRows),
    ),
  )
  const cells = Array.from({ length: viewportRows }, (_, index) =>
    index >= handleTop && index < handleTop + handleRows ? '█' : '░',
  )
  return <Text dimColor>{cells.join('\n')}</Text>
}

/**
 * The footer's two rows: the key hints, dim, with the status to their
 * right, cut at the end; then the bottom line, bold and grey (bold alone
 * without colour), cut at its start. A blank row sets it off from the
 * tabs' text unless a box stands between them.
 */
export function Footer(props: {
  readonly content: FooterContent
  readonly innerColumns: number
  readonly colour: boolean
  readonly spaced: boolean
}): ReactElement {
  const { keyHints, status, bottomLine } = props.content
  const hintRow =
    status.length === 0 ? keyHints : `${keyHints}   ${status.join('   ')}`
  return (
    <Box
      marginTop={props.spaced ? 1 : 0}
      height={2}
      flexShrink={0}
      flexDirection="column"
    >
      <Text dimColor wrap="truncate-end">
        {cutAtEnd(hintRow, props.innerColumns)}
      </Text>
      <Text
        bold
        color={props.colour ? 'gray' : undefined}
        wrap="truncate-start"
      >
        {cutAtStart(bottomLine, props.innerColumns)}
      </Text>
    </Box>
  )
}
