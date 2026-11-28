import { emptyCasting } from '@hexagram/oracle/division'
import { render } from 'ink-testing-library'
import { useRef, useState, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  invalidPickLine,
  pickPrompt,
} from '#src/commands/plain-casting-wording.js'
import {
  TypedPick,
  typedPickRows,
  type TypedPickProps,
} from '#src/viewer/playback-boxes.js'
import { abandonCasting } from '#src/viewer/viewer-wording.js'
import type { RoundAwaited } from '#src/viewer/virtual-flow.js'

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
  ENTER,
  ESCAPE,
  SPACE,
  TAB,
} from '../support/keystrokes.js'
import {
  beginCasting,
  confirmationShown,
  enterPick,
  mountVirtualViewer,
  roundsReady,
  typeKeys,
  unmountAll,
  type MountedVirtualViewer,
} from '../support/virtual-viewer-mount.js'

// The typed Pick box, with typed input in place of the slider (CLI manual,
// section 6.4; `--numeric-input`, or forced by `NO_COLOR` or `CI`): the
// Round's heading, plain casting's Pick prompt with the Pick typed, and,
// after a refused Pick until the next key, plain casting's invalid-Pick
// line, bold, and red unless without colour. It takes ASCII digits,
// Backspace and Forward-Delete; Enter checks the Pick by plain casting's
// rule, a whole number with no leading zero among the Round's valid
// Picks. Nothing moves (ADR-0010, ADR-0044). Ported from
// today's `NumberInput` and typed `CastingPromptBox` rows. The box is
// driven alone, then inside the Viewer for the rule and the keys it holds;
// each key waits for its witness (ADR-0012).

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

/** What a terminal sends for Forward-Delete. */
const FORWARD_DELETE = '\u001B[3~'
const PAGE_DOWN = '\u001B[6~'
const PAGE_UP = '\u001B[5~'
const HOME = '\u001B[H'
const END = '\u001B[F'

/** Line 2's third Round: 40 stalks, Picks 1 to 38. */
const round: RoundAwaited = {
  line: 2,
  round: 3,
  stalks: 40,
  validPicks: { min: 1, max: 38 },
}

const firstPicks = { min: 1, max: 47 } as const

afterEach(() => {
  unmountAll()
})

/** The box with its caller's part: the Pick typed held as the Viewer holds it. */
function Typing(
  props: Omit<TypedPickProps, 'typed' | 'onTyped' | 'onEnter'> & {
    readonly onEnter: (typed: string) => void
    readonly seen: (typed: string) => void
  },
): ReactElement {
  const { onEnter, seen, ...rest } = props
  const [typed, setTyped] = useState('')
  // Each edit meets what the one before left, as the Viewer's state ref does.
  const latest = useRef('')
  return (
    <TypedPick
      {...rest}
      typed={typed}
      onTyped={(edit) => {
        latest.current = edit(latest.current)
        seen(latest.current)
        setTyped(latest.current)
      }}
      onEnter={() => {
        onEnter(latest.current)
      }}
    />
  )
}

async function typing(overrides: Partial<TypedPickProps> = {}) {
  const onEnter = vi.fn<(typed: string) => void>()
  const seen = vi.fn<(typed: string) => void>()
  const onReady = vi.fn()
  const instance = render(
    <Typing
      round={round}
      refused={false}
      innerColumns={76}
      colour
      active
      {...overrides}
      onEnter={onEnter}
      seen={seen}
      onReady={onReady}
    />,
  )
  await waitForReady(onReady)
  const plain = (): string => plainFrame(instance.lastFrame() ?? '')
  /** The Pick the box shows after its prompt. */
  const typedShown = (): string | undefined => {
    const prompt = pickPrompt(round.validPicks)
    const row = plain()
      .split('\n')
      .find((each) => each.includes(prompt))
    if (row === undefined) return undefined
    return /^\d*/u.exec(row.slice(row.indexOf(prompt) + prompt.length))?.[0]
  }
  return { ...instance, onEnter, seen, onReady, plain, typedShown }
}

/** The box drawn once with `typed` and `refused` as given. */
function drawn(
  typed: string,
  refused: boolean,
  overrides: Partial<TypedPickProps> = {},
) {
  const instance = render(
    <TypedPick
      round={round}
      typed={typed}
      refused={refused}
      innerColumns={76}
      colour
      active={false}
      onTyped={() => {}}
      onEnter={() => {}}
      {...overrides}
    />,
  )
  return {
    ...instance,
    plain: (): string => plainFrame(instance.lastFrame() ?? ''),
    frame: (): string => instance.lastFrame() ?? '',
  }
}

describe('the typed Pick box as drawn', () => {
  it('heads the box with the Round awaiting a Pick', () => {
    const box = drawn('', false)
    expect(box.plain()).toContain('Line 2/6 · Round 3/3')
    box.unmount()
  })

  it('asks with plain casting’s Pick prompt, the Pick typed after it', () => {
    const box = drawn('12', false)
    expect(box.plain()).toContain(`${pickPrompt(round.validPicks)}12`)
    box.unmount()
  })

  it('shows plain casting’s invalid-Pick line once a Pick is refused', () => {
    const box = drawn('48', true)
    expect(box.plain()).toContain(invalidPickLine(round.validPicks))
    box.unmount()
  })

  it('shows no refusal otherwise', () => {
    const box = drawn('48', false)
    expect(box.plain()).toContain(`${pickPrompt(round.validPicks)}48`)
    expect(box.plain()).not.toContain(invalidPickLine(round.validPicks))
    box.unmount()
  })

  it('is always five rows, its three and its border’s, refused or not, so the tabs never jump', () => {
    expect(typedPickRows).toBe(5)
    for (const refused of [false, true]) {
      const box = drawn('4', refused)
      expect(box.plain().split('\n')).toHaveLength(5)
      box.unmount()
    }
  })

  it('draws the refusal bold and red', () => {
    const box = drawn('48', true)
    const refusalRow =
      box
        .frame()
        .split('\n')
        .find((row) =>
          plainFrame(row).includes(invalidPickLine(round.validPicks)),
        ) ?? ''
    expect(sgrParameters(refusalRow).has(1)).toBe(true)
    expect(
      colourParameters(refusalRow).some((code) => code === 31 || code === 91),
    ).toBe(true)
    box.unmount()
  })

  it('without colour keeps the refusal bold and carries no colour (ADR-0044)', () => {
    const box = drawn('48', true, { colour: false })
    expect(sgrParameters(box.frame()).has(1)).toBe(true)
    expect(colourParameters(box.frame())).toEqual([])
    box.unmount()
  })
})

describe('typing a Pick', () => {
  it('types ASCII digits one at a time', async () => {
    const box = await typing()
    await typeKeys(box.stdin, ['1', '2'])
    await waitFor(() => expect(box.typedShown()).toBe('12'))
    box.unmount()
  })

  it('types a chunk of digits, as a paste comes', async () => {
    const box = await typing()
    box.stdin.write('37')
    await waitFor(() => expect(box.typedShown()).toBe('37'))
    box.unmount()
  })

  it('types nothing for a key that is no digit', async () => {
    const box = await typing()
    await typeKeys(box.stdin, ['a', 'q', '-', '+', '.', SPACE, 'e', TAB])
    await yieldMacrotask()
    expect(box.typedShown()).toBe('')
    expect(box.seen).not.toHaveBeenCalled()
    box.unmount()
  })

  it('types nothing for a digit that is not ASCII', async () => {
    const box = await typing()
    // Fullwidth ３ and Arabic-Indic ٣ are digits, but no ASCII digit.
    await typeKeys(box.stdin, ['３', '٣'])
    await yieldMacrotask()
    expect(box.typedShown()).toBe('')
    box.unmount()
  })

  it('types nothing for a chunk that is not all digits', async () => {
    const box = await typing()
    box.stdin.write('4x7')
    await yieldMacrotask()
    box.stdin.write('1 2')
    await yieldMacrotask()
    expect(box.typedShown()).toBe('')
    box.unmount()
  })

  it('takes the last digit off on Backspace', async () => {
    const box = await typing()
    await typeKeys(box.stdin, ['1', '2', BACKSPACE])
    await waitFor(() => expect(box.typedShown()).toBe('1'))
    box.unmount()
  })

  it('takes the last digit off on Forward-Delete, the cursor being at the end', async () => {
    const box = await typing()
    await typeKeys(box.stdin, ['1', '2', FORWARD_DELETE])
    await waitFor(() => expect(box.typedShown()).toBe('1'))
    box.unmount()
  })

  it('keeps an empty Pick empty on Backspace', async () => {
    const box = await typing()
    await typeKeys(box.stdin, [BACKSPACE, '5'])
    await waitFor(() => expect(box.typedShown()).toBe('5'))
    box.unmount()
  })

  it('submits on Enter, the caller checking the Pick', async () => {
    const box = await typing()
    await typeKeys(box.stdin, ['2', '4'])
    box.stdin.write(ENTER)
    await waitFor(() =>
      expect(box.onEnter).toHaveBeenCalledExactlyOnceWith('24'),
    )
    box.unmount()
  })

  it('leaves Escape and Ctrl+C to the screen', async () => {
    const box = await typing()
    box.stdin.write(ESCAPE)
    await yieldMacrotask()
    box.stdin.write(CTRL_C)
    await yieldMacrotask()
    expect(box.onEnter).not.toHaveBeenCalled()
    expect(box.seen).not.toHaveBeenCalled()
    box.unmount()
  })

  it('hears nothing while a confirmation is open', async () => {
    const onReady = vi.fn()
    const onTyped = vi.fn()
    const onEnter = vi.fn()
    const box = render(
      <TypedPick
        round={round}
        typed=""
        refused={false}
        innerColumns={76}
        colour
        active={false}
        onTyped={onTyped}
        onEnter={onEnter}
        onReady={onReady}
      />,
    )
    await waitFor(() =>
      expect(plainFrame(box.lastFrame() ?? '')).toContain(
        'Line 2/6 · Round 3/3',
      ),
    )
    await typeKeys(box.stdin, ['1', BACKSPACE, ENTER])
    expect(onTyped).not.toHaveBeenCalled()
    expect(onEnter).not.toHaveBeenCalled()
    expect(onReady).not.toHaveBeenCalled()
    box.unmount()
  })

  it('calls onReady once', async () => {
    const box = await typing()
    await typeKeys(box.stdin, ['1'])
    expect(box.onReady).toHaveBeenCalledTimes(1)
    box.unmount()
  })
})

/*
 * The rule Enter checks by, and the keys the box holds, inside the Viewer
 * with typed input: the first Round, Picks 1 to 47.
 */

async function atFirstRound(): Promise<MountedVirtualViewer> {
  const screen = await mountVirtualViewer({ typedInput: true }, 80, 24)
  await beginCasting(screen)
  return screen
}

describe('Enter on a typed Pick, in the Viewer', () => {
  it.each([
    ['a leading zero', '01'],
    ['a leading zero before a valid Pick', '047'],
    ['zero', '0'],
    ['nothing typed', ''],
    ['one past the highest valid Pick', '48'],
    ['far past it', '999'],
  ])(
    'refuses %s (%s) with plain casting’s line, dividing nothing',
    async (_name, typed) => {
      const screen = await atFirstRound()
      await enterPick(screen, typed)
      await waitFor(() =>
        expect(screen.plain()).toContain(invalidPickLine(firstPicks)),
      )
      expect(screen.steps.divide).not.toHaveBeenCalled()
      expect(screen.plain()).toContain('Line 1/6 · Round 1/3')
      expect(screen.onEnd).not.toHaveBeenCalled()
    },
  )

  it('takes a valid Pick, dividing with it, and asks for the next Round at once', async () => {
    const screen = await atFirstRound()
    await enterPick(screen, '12')
    await waitFor(() =>
      expect(screen.steps.divide).toHaveBeenCalledExactlyOnceWith(
        emptyCasting,
        12,
      ),
    )
    await roundsReady(screen, 2)
    await waitFor(() =>
      expect(screen.plain()).toContain('Line 1/6 · Round 2/3'),
    )
    expect(screen.plain()).not.toContain(invalidPickLine(firstPicks))
  })

  it.each([
    ['the lowest valid Pick', '1', 1],
    ['the highest valid Pick', '47', 47],
  ])('takes %s', async (_name, typed, pick) => {
    const screen = await atFirstRound()
    await enterPick(screen, typed)
    await waitFor(() =>
      expect(screen.steps.divide).toHaveBeenCalledExactlyOnceWith(
        emptyCasting,
        pick,
      ),
    )
  })

  it('takes a valid Pick typed after a refused one', async () => {
    const screen = await atFirstRound()
    await enterPick(screen, '48')
    await waitFor(() =>
      expect(screen.plain()).toContain(invalidPickLine(firstPicks)),
    )
    await typeKeys(screen.stdin, [BACKSPACE, BACKSPACE])
    await enterPick(screen, '9')
    await waitFor(() =>
      expect(screen.steps.divide).toHaveBeenCalledExactlyOnceWith(
        emptyCasting,
        9,
      ),
    )
  })
})

describe('the refusal, in the Viewer', () => {
  it('stays until the next key, and a digit clears it', async () => {
    const screen = await atFirstRound()
    await enterPick(screen, '48')
    await waitFor(() =>
      expect(screen.plain()).toContain(invalidPickLine(firstPicks)),
    )
    await yieldMacrotask(200)
    expect(screen.plain()).toContain(invalidPickLine(firstPicks))
    screen.stdin.write('1')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(invalidPickLine(firstPicks)),
    )
  })

  it.each([
    ['a letter', 'x'],
    ['Tab', TAB],
    ['an arrow', ARROW_LEFT],
  ])('stays shown after %s, which types nothing', async (_name, key) => {
    const screen = await atFirstRound()
    await enterPick(screen, '48')
    await waitFor(() =>
      expect(screen.plain()).toContain(invalidPickLine(firstPicks)),
    )
    screen.stdin.write(key)
    await yieldMacrotask(200)
    expect(screen.plain()).toContain(invalidPickLine(firstPicks))
    expect(screen.plain()).toContain(`${pickPrompt(firstPicks)}48`)
  })

  it('is cleared by Backspace', async () => {
    const screen = await atFirstRound()
    await enterPick(screen, '48')
    await waitFor(() =>
      expect(screen.plain()).toContain(invalidPickLine(firstPicks)),
    )
    screen.stdin.write(BACKSPACE)
    await waitFor(() =>
      expect(screen.plain()).not.toContain(invalidPickLine(firstPicks)),
    )
  })

  it('is shown again on a second refused Enter', async () => {
    const screen = await atFirstRound()
    await enterPick(screen, '0')
    await waitFor(() =>
      expect(screen.plain()).toContain(invalidPickLine(firstPicks)),
    )
    await typeKeys(screen.stdin, [BACKSPACE])
    await waitFor(() =>
      expect(screen.plain()).not.toContain(invalidPickLine(firstPicks)),
    )
    await enterPick(screen, '50')
    await waitFor(() =>
      expect(screen.plain()).toContain(invalidPickLine(firstPicks)),
    )
  })
})

/** The frame's rows but the typed Pick box's prompt row. */
const behindTheBox = (plain: string): readonly string[] =>
  plain
    .split('\n')
    .filter((row) => !row.includes(pickPrompt(firstPicks).trim()))

describe('while the typed Pick box is open it holds every key', () => {
  it('scrolls, pans and switches nothing, and quits on none of them', async () => {
    const screen = await atFirstRound()
    const before = behindTheBox(screen.plain())
    await typeKeys(screen.stdin, [
      TAB,
      PAGE_DOWN,
      PAGE_UP,
      END,
      HOME,
      ARROW_DOWN,
      ARROW_UP,
      ARROW_LEFT,
      ARROW_RIGHT,
      'g',
      'G',
      '<',
      '>',
      ']',
      '[',
      'q',
      'r',
    ])
    await yieldMacrotask()
    expect(behindTheBox(screen.plain())).toEqual(before)
    expect(screen.onEnd).not.toHaveBeenCalled()
    expect(screen.steps.divide).not.toHaveBeenCalled()
  })

  it('types a digit into the Pick, never jumping to a tab', async () => {
    const screen = await atFirstRound()
    await typeKeys(screen.stdin, ['2'])
    await waitFor(() =>
      expect(screen.plain()).toContain(`${pickPrompt(firstPicks)}2`),
    )
    expect(screen.plain()).toContain('Line 1/6 · Round 1/3')
  })

  it('still asks to abandon the Casting on Escape', async () => {
    const screen = await atFirstRound()
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen, abandonCasting.title)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('still asks to abandon the Casting on Ctrl+C', async () => {
    const screen = await atFirstRound()
    screen.stdin.write(CTRL_C)
    await confirmationShown(screen, abandonCasting.title)
    expect(screen.onEnd).not.toHaveBeenCalled()
  })

  it('types nothing into the Pick while the confirmation is open, and goes on as typed once cancelled', async () => {
    const screen = await atFirstRound()
    await typeKeys(screen.stdin, ['3'])
    screen.stdin.write(ESCAPE)
    await confirmationShown(screen, abandonCasting.title)
    await typeKeys(screen.stdin, ['7', ENTER])
    expect(screen.steps.divide).not.toHaveBeenCalled()
    screen.stdin.write('n')
    await waitFor(() =>
      expect(screen.plain()).not.toContain(abandonCasting.title),
    )
    await waitFor(() =>
      expect(screen.plain()).toContain(`${pickPrompt(firstPicks)}3`),
    )
    await yieldMacrotask()
    await enterPick(screen, '1')
    await waitFor(() =>
      expect(screen.steps.divide).toHaveBeenCalledExactlyOnceWith(
        emptyCasting,
        31,
      ),
    )
  })
})
