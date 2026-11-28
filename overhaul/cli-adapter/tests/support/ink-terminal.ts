import type { EventEmitter } from 'node:events'

import { render } from 'ink-testing-library'
import type { ReactElement } from 'react'

import { textWidth } from '#src/readout/text-width.js'

import { waitFor } from './ink-waits.js'

// A terminal of a chosen size for ink-testing-library, whose own is 100
// columns with no rows, so a screen is drawn at the rows and columns a
// test names and can be resized as a person resizes a window.

// oxlint-disable-next-line no-control-regex
const sgr = /\u001B\[([\d;]*)m/gu

/** A frame without its escape codes. */
export function plainFrame(frame: string): string {
  return frame.replaceAll(sgr, '')
}

/** Every SGR parameter in a frame, `1;90` counting as `1` and `90`. */
export function sgrParameters(frame: string): ReadonlySet<number> {
  const parameters = new Set<number>()
  for (const match of frame.matchAll(sgr))
    for (const part of (match[1] ?? '').split(';'))
      if (part !== '') parameters.add(Number(part))
  return parameters
}

/** SGR parameters that set a colour, foreground or background. */
export function colourParameters(frame: string): readonly number[] {
  return [...sgrParameters(frame)].filter(
    (parameter) =>
      (parameter >= 30 && parameter <= 38) ||
      (parameter >= 40 && parameter <= 48) ||
      (parameter >= 90 && parameter <= 97) ||
      (parameter >= 100 && parameter <= 107),
  )
}

/** Whether every line of a frame fits `columns` and there are at most `rows`. */
export function fitsTerminal(
  frame: string,
  columns: number,
  rows: number,
): boolean {
  const lines = plainFrame(frame).split('\n')
  return (
    lines.length <= rows && lines.every((line) => textWidth(line) <= columns)
  )
}

/** Gives a render's terminal `columns` and `rows` and says it was resized. */
export function resize(
  stdout: EventEmitter,
  columns: number,
  rows: number,
): void {
  Object.defineProperty(stdout, 'columns', {
    value: columns,
    configurable: true,
  })
  Object.defineProperty(stdout, 'rows', { value: rows, configurable: true })
  stdout.emit('resize')
}

/**
 * Renders `tree`, then, once something listens for a resize, sizes its
 * terminal `columns` by `rows`. Frames drawn before that are at
 * ink-testing-library's size, so a test waits for what it expects.
 */
export async function renderAt(
  tree: ReactElement,
  columns: number,
  rows: number,
): Promise<
  ReturnType<typeof render> & {
    readonly resizeTo: (columns: number, rows: number) => void
  }
> {
  const instance = render(tree)
  await waitFor(() => {
    if (instance.stdout.listenerCount('resize') === 0)
      throw new Error('nothing listens for the terminal being resized')
  })
  resize(instance.stdout, columns, rows)
  return {
    ...instance,
    resizeTo: (toColumns, toRows) => {
      resize(instance.stdout, toColumns, toRows)
    },
  }
}
