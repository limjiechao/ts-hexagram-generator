import { render } from 'ink-testing-library'
import { useState, type ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { QueryBox } from '#src/viewer/playback-boxes.js'
import { queryPlaceholder } from '#src/viewer/viewer-wording.js'

import {
  colourParameters,
  plainFrame,
  sgrParameters,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  ARROW_LEFT,
  ARROW_RIGHT,
  ARROW_UP,
  BACKSPACE,
  CTRL_C,
  CTRL_R,
  ENTER,
  ESCAPE,
  TAB,
} from '../support/keystrokes.js'

// The Query box (CLI manual, section 6.3): the Query typed on one line,
// `▌` before each wrapped line, the placeholder dimmed while it is empty.
// It drafts printable keys and `Backspace` only, so `q` and `Space` are
// typed and every other key is the screen's. Ported from today's
// `QueryEditor` rows; each key waits for its `onReady` witness (ADR-0012).

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const PAGE_DOWN = '\u001B[6~'
const PAGE_UP = '\u001B[5~'
const HOME = '\u001B[H'
const END = '\u001B[F'

interface HarnessProps {
  readonly initial?: string
  readonly editing?: boolean
  readonly innerColumns?: number
  readonly colour?: boolean
  readonly onDraft: (draft: string) => void
  readonly onEnter: () => void
  readonly onReady: () => void
}

/** Holds the draft the box reports, as the Viewer does. */
function Harness(props: HarnessProps): ReactElement {
  const [draft, setDraft] = useState(props.initial ?? '')
  return (
    <QueryBox
      draft={draft}
      editing={props.editing ?? true}
      innerColumns={props.innerColumns ?? 60}
      colour={props.colour ?? true}
      onDraft={(next) => {
        props.onDraft(next)
        setDraft(next)
      }}
      onEnter={props.onEnter}
      onReady={props.onReady}
    />
  )
}

async function queryBox(
  options: Omit<HarnessProps, 'onDraft' | 'onEnter' | 'onReady'> = {},
) {
  const onDraft = vi.fn<(draft: string) => void>()
  const onEnter = vi.fn()
  const onReady = vi.fn()
  const instance = render(
    <Harness
      {...options}
      onDraft={onDraft}
      onEnter={onEnter}
      onReady={onReady}
    />,
  )
  await waitForReady(onReady)
  const plain = (): string => plainFrame(instance.lastFrame() ?? '')
  return { ...instance, onDraft, onEnter, onReady, plain }
}

/** Writes each key alone, as a person types. */
async function type(
  stdin: { readonly write: (data: string) => void },
  keys: readonly string[],
): Promise<void> {
  for (const key of keys) {
    stdin.write(key)
    await yieldMacrotask()
  }
}

describe('the Query box while empty', () => {
  it('shows the bar and the placeholder', async () => {
    const box = await queryBox()
    expect(box.plain()).toContain('▌')
    expect(box.plain()).toContain(queryPlaceholder)
    box.unmount()
  })

  it('dims the placeholder', async () => {
    const box = await queryBox()
    expect(sgrParameters(box.lastFrame() ?? '')).toContain(2)
    box.unmount()
  })

  it('dims the placeholder without colour too, as dim carries none (ADR-0044)', async () => {
    const box = await queryBox({ colour: false })
    const frame = box.lastFrame() ?? ''
    expect(sgrParameters(frame)).toContain(2)
    expect(colourParameters(frame)).toEqual([])
    box.unmount()
  })

  it('calls onReady once', async () => {
    const box = await queryBox()
    await yieldMacrotask()
    expect(box.onReady).toHaveBeenCalledTimes(1)
    box.unmount()
  })
})

describe('typing the Query', () => {
  it('drafts each printable key in turn', async () => {
    const box = await queryBox()
    await type(box.stdin, ['W', 'i', 'l', 'l'])
    await waitFor(() => expect(box.plain()).toContain('Will'))
    expect(box.onDraft.mock.calls.map(([draft]) => draft)).toEqual([
      'W',
      'Wi',
      'Wil',
      'Will',
    ])
    expect(box.plain()).not.toContain(queryPlaceholder)
    box.unmount()
  })

  it('types q and Space like any other key', async () => {
    const box = await queryBox()
    await type(box.stdin, ['q', ' ', 'q'])
    await waitFor(() => expect(box.onDraft).toHaveBeenLastCalledWith('q q'))
    expect(box.plain()).toContain('q q')
    box.unmount()
  })

  it('drafts text pasted in one chunk whole', async () => {
    const box = await queryBox()
    box.stdin.write('Will the ford hold?')
    await waitFor(() =>
      expect(box.onDraft).toHaveBeenLastCalledWith('Will the ford hold?'),
    )
    box.unmount()
  })

  it('takes a character off the end on Backspace', async () => {
    const box = await queryBox({ initial: 'Will' })
    box.stdin.write(BACKSPACE)
    await waitFor(() => expect(box.onDraft).toHaveBeenLastCalledWith('Wil'))
    await waitFor(() => expect(box.plain()).not.toContain('Will'))
    box.unmount()
  })

  it('leaves an empty Query empty on Backspace', async () => {
    const box = await queryBox()
    box.stdin.write(BACKSPACE)
    await yieldMacrotask()
    for (const [draft] of box.onDraft.mock.calls) expect(draft).toBe('')
    expect(box.plain()).toContain(queryPlaceholder)
    box.unmount()
  })
})

describe('Enter', () => {
  it('is reported on a typed Query', async () => {
    const box = await queryBox({ initial: 'Will the ford hold?' })
    box.stdin.write(ENTER)
    await waitFor(() => expect(box.onEnter).toHaveBeenCalledTimes(1))
    box.unmount()
  })

  it('is reported on an empty Query too: the flow refuses it, not the box', async () => {
    const box = await queryBox()
    box.stdin.write(ENTER)
    await waitFor(() => expect(box.onEnter).toHaveBeenCalledTimes(1))
    box.unmount()
  })

  it('is reported on a Query of spaces alone', async () => {
    const box = await queryBox({ initial: '   ' })
    box.stdin.write(ENTER)
    await waitFor(() => expect(box.onEnter).toHaveBeenCalledTimes(1))
    box.unmount()
  })

  it('never puts a line break in the draft', async () => {
    const box = await queryBox({ initial: 'Will' })
    box.stdin.write(ENTER)
    await waitFor(() => expect(box.onEnter).toHaveBeenCalled())
    for (const [draft] of box.onDraft.mock.calls)
      expect(draft).not.toMatch(/[\r\n]/u)
    box.unmount()
  })
})

describe('the keys the box leaves to the screen', () => {
  const leftKeys: readonly (readonly [string, string])[] = [
    ['Escape', ESCAPE],
    ['Ctrl+C', CTRL_C],
    ['Ctrl+R', CTRL_R],
    ['Tab', TAB],
    ['↑', ARROW_UP],
    ['↓', ARROW_DOWN],
    ['←', ARROW_LEFT],
    ['→', ARROW_RIGHT],
    ['PgUp', PAGE_UP],
    ['PgDn', PAGE_DOWN],
    ['Home', HOME],
    ['End', END],
  ]

  it.each(leftKeys)('%s is not typed into the Query', async (_name, key) => {
    const box = await queryBox({ initial: 'Will' })
    box.stdin.write(key)
    await yieldMacrotask()
    expect(box.onDraft).not.toHaveBeenCalled()
    expect(box.onEnter).not.toHaveBeenCalled()
    expect(box.plain()).toContain('Will')
    box.unmount()
  })

  it('keeps the Query exactly as typed among keys it leaves', async () => {
    const box = await queryBox()
    await type(box.stdin, [
      'G',
      'o',
      ARROW_UP,
      'i',
      PAGE_DOWN,
      'n',
      HOME,
      'g',
      END,
      'G',
    ])
    await waitFor(() => expect(box.onDraft).toHaveBeenLastCalledWith('GoingG'))
    expect(box.plain()).toContain('GoingG')
    box.unmount()
  })
})

describe('a long Query', () => {
  it('wraps, with the bar before each wrapped line', async () => {
    const query = 'Should the granary at Greyfen Hold be rebuilt before winter?'
    const box = await queryBox({ initial: query, innerColumns: 24 })
    const rows = box
      .plain()
      .split('\n')
      .filter((row) => row.trim() !== '')
    expect(rows.length).toBeGreaterThan(1)
    for (const row of rows) expect(row.trimStart().startsWith('▌')).toBe(true)
    const words = rows.map((row) => row.replace('▌', '')).join(' ')
    for (const word of query.split(' ')) expect(words).toContain(word)
    box.unmount()
  })
})

describe('the Query once entered', () => {
  it('shows the Query and takes no key', async () => {
    const box = await queryBox({ initial: 'Will the ford hold?' })
    box.rerender(
      <Harness
        initial="Will the ford hold?"
        editing={false}
        onDraft={box.onDraft}
        onEnter={box.onEnter}
        onReady={box.onReady}
      />,
    )
    await yieldMacrotask()
    await type(box.stdin, ['x', BACKSPACE, ENTER])
    expect(box.onDraft).not.toHaveBeenCalled()
    expect(box.onEnter).not.toHaveBeenCalled()
    expect(box.plain()).toContain('Will the ford hold?')
    box.unmount()
  })
})
