import { Box, Text } from 'ink'
import type { ReactElement, ReactNode } from 'react'

import { textWidth } from '#src/readout/text-width.js'

/**
 * One of the Playground's two panes (CLI manual, section 6.6): its
 * children inside a border `width` columns wide, its label on the top
 * edge. The active pane's border is double, and cyan with colour; the
 * other's is round, its border and label dim, its text not. The border's
 * style tells the active pane without colour (ADR-0010).
 */
export function BorderedPane(props: {
  readonly label: string
  readonly active: boolean
  readonly colour: boolean
  readonly width: number
  readonly children: ReactNode
}): ReactElement {
  const { label, active, width } = props
  const [left, edge, right] = active ? ['╔', '═', '╗'] : ['╭', '─', '╮']
  const color = active && props.colour ? 'cyan' : undefined
  const dim = !active
  const fill = Math.max(0, width - textWidth(label) - 5)
  return (
    <Box flexDirection="column" width={width} flexShrink={0}>
      <Text wrap="truncate-end">
        <Text color={color} dimColor={dim}>{`${left}${edge} `}</Text>
        <Text dimColor={dim}>{label}</Text>
        <Text color={color} dimColor={dim}>
          {` ${edge.repeat(fill)}${right}`}
        </Text>
      </Text>
      <Box
        borderStyle={active ? 'double' : 'round'}
        borderTop={false}
        borderColor={color}
        borderDimColor={dim}
        width={width}
        flexDirection="column"
        overflow="hidden"
      >
        {props.children}
      </Box>
    </Box>
  )
}
