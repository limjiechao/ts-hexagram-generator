import { Box, Text, useInput } from 'ink'
import { useEffect, useRef, type ReactElement } from 'react'

import type { ConfirmationWording } from '#src/viewer/viewer-wording.js'

export interface ConfirmationProps {
  readonly wording: ConfirmationWording
  readonly innerColumns: number
  /** Whether its border and title are red; without colour they are bold. */
  readonly colour: boolean
  /** `y` or `Y`. */
  readonly onConfirm: () => void
  /** `n`, `N` or `Escape`. */
  readonly onCancel: () => void
  /** Called once, after its key handler is bound (ADR-0012). */
  readonly onReady?: () => void
}

/**
 * A bordered box below the tabs asking before quitting would lose
 * something: its title, its body lines and its key prompt. It answers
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
  return (
    <Box
      borderStyle="round"
      borderColor={red}
      width={innerColumns}
      flexShrink={0}
      flexDirection="column"
    >
      <Text bold color={red}>
        {wording.title}
      </Text>
      {wording.body.map((line) => (
        <Text key={line}>{line}</Text>
      ))}
      <Text dimColor>{wording.prompt}</Text>
    </Box>
  )
}
