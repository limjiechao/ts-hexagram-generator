import { Text } from 'ink'
import type { ReactElement } from 'react'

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
  return <Text>{`not built: ${props.wording.title}`}</Text>
}
