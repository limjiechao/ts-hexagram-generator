import { Box, Text, useInput } from 'ink'
import { useEffect, useRef, type ReactElement } from 'react'

import { rowsOf } from '#src/viewer/terminal-text.js'
import type { ConfirmationWording } from '#src/viewer/viewer-wording.js'

/** The columns the box's border takes from its width, one each side. */
const borderColumns = 2

/** The rows the box's border takes from its height, one above and below. */
const borderRows = 2

/**
 * The box's title, body and prompt, each wrapped inside its border; the
 * body's last line, saying where `Y` goes, apart as `whereY`.
 */
function wrappedWording(
  wording: ConfirmationWording,
  innerColumns: number,
): {
  readonly title: readonly string[]
  readonly body: readonly string[]
  readonly whereY: readonly string[]
  readonly prompt: readonly string[]
} {
  const width = Math.max(1, innerColumns - borderColumns)
  const wrap = (line: string): readonly string[] => rowsOf(line, width)
  return {
    title: wrap(wording.title),
    body: wording.body.slice(0, -1).flatMap(wrap),
    whereY: wording.body.slice(-1).flatMap(wrap),
    prompt: wrap(wording.prompt),
  }
}

/**
 * The rows a confirmation takes at `innerColumns`, its border's two
 * included: its wording wrapped inside the border, so a narrow terminal
 * cuts none of it. A caller showing it below the tabs sets
 * `BelowTabsBox.rows` from this, so the tabs above never jump.
 */
export function confirmationRows(
  wording: ConfirmationWording,
  innerColumns: number,
): number {
  const { title, body, whereY, prompt } = wrappedWording(wording, innerColumns)
  return title.length + body.length + whereY.length + prompt.length + 2
}

/**
 * The fewest rows a confirmation takes at `innerColumns`: its border and
 * its prompt, which is never cut.
 */
export function promptRows(
  wording: ConfirmationWording,
  innerColumns: number,
): number {
  return wrappedWording(wording, innerColumns).prompt.length + borderRows
}

export interface ConfirmationProps {
  readonly wording: ConfirmationWording
  readonly innerColumns: number
  /**
   * Whether its border and title are red, and the line saying where `Y`
   * goes bright red, as the legacy box's was; the title and that line are
   * bold either way (ADR-0010).
   */
  readonly colour: boolean
  /** `y` or `Y`. */
  readonly onConfirm: () => void
  /** `n`, `N` or `Escape`. */
  readonly onCancel: () => void
  /** Called once, after its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
  /**
   * The rows it may take, its border's two included, where fewer than
   * `confirmationRows` gives: its title and body are cut from their end to
   * fit, never its prompt, which is always drawn whole.
   */
  readonly maxRows?: number
}

/**
 * A bordered box above the footer asking before quitting or leaving would
 * lose something: its title, its body lines and its key prompt. It answers
 * only `y`, `n` and `Escape`, case aside; a key held with `Ctrl` or `Meta`,
 * `Ctrl+C` among them, does nothing while it is open, and the screen
 * behind it hears no key.
 */
export function Confirmation(props: ConfirmationProps): ReactElement {
  const { wording, innerColumns, colour, onConfirm, onCancel, onReady } = props
  useInput((input, key) => {
    if (key.ctrl || key.meta) return
    const pressed = input.toLowerCase()
    if (pressed === 'y') onConfirm()
    else if (pressed === 'n' || key.escape) onCancel()
  })
  // Declared after `useInput`, so it runs once Ink has bound the handler
  // (ADR-0012); the ref keeps it to one call however often `onReady`'s
  // identity changes.
  const ready = useRef(false)
  useEffect(() => {
    if (ready.current) return
    ready.current = true
    onReady?.()
  })
  const red = colour ? 'red' : undefined
  // The rows `confirmationRows` counts, each drawn alone, cut to `maxRows`.
  const wrapped = wrappedWording(wording, innerColumns)
  const { prompt } = wrapped
  const kept = Math.max(
    0,
    (props.maxRows ?? Number.POSITIVE_INFINITY) - borderRows - prompt.length,
  )
  const title = wrapped.title.slice(0, kept)
  const body = wrapped.body.slice(0, kept - title.length)
  const whereY = wrapped.whereY.slice(0, kept - title.length - body.length)
  return (
    <Box
      borderStyle="round"
      borderColor={red}
      width={innerColumns}
      flexShrink={0}
      flexDirection="column"
    >
      {title.map((row, index) => (
        <Text key={index} bold color={red} wrap="truncate-end">
          {row}
        </Text>
      ))}
      {body.map((row, index) => (
        <Text key={index} wrap="truncate-end">
          {row}
        </Text>
      ))}
      {whereY.map((row, index) => (
        <Text
          key={index}
          bold
          color={colour ? 'redBright' : undefined}
          wrap="truncate-end"
        >
          {row}
        </Text>
      ))}
      {prompt.map((row, index) => (
        <Text key={index} dimColor wrap="truncate-end">
          {row}
        </Text>
      ))}
    </Box>
  )
}
