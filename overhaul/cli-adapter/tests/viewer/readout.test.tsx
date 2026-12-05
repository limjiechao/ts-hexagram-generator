import { Text } from 'ink'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { InkSections } from '#src/readout/ink-sections.js'
import { textWidth } from '#src/readout/text-width.js'
import { Confirmation, confirmationRows } from '#src/viewer/confirmation.js'
import type { TabId } from '#src/viewer/readout-screen-model.js'
import {
  ReadoutScreen,
  type ReadoutScreenProps,
} from '#src/viewer/readout-screen.js'
import {
  abandonCasting,
  automaticViewerTitle,
  keyHints,
  queryHint,
} from '#src/viewer/viewer-wording.js'

import {
  colourParameters,
  fitsTerminal,
  plainFrame,
  renderAt,
  sgrParameters,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  ARROW_UP,
  CTRL_C,
  ESCAPE,
  TAB,
} from '../support/keystrokes.js'
import { inkSectionsFixture } from '../support/readout-cases.js'

// The full-screen Readout (CLI manual, sections 5 and 6.1): the title, the
// Query slot, the four tabs, each scrolled and panned, the box below the
// tabs and the two-line footer, within the terminal's rows and columns.
// The tabs' text is the approved Ink sections' (ADR-0013); every key waits
// for the screen's `onReady` witness (ADR-0012).

// The chrome's bold, inverse and dim are drawn by Ink's colour library,
// which reads FORCE_COLOR once, when first loaded; the package's test
// script sets it, and this sets it too for a bare `vitest run`.
await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const PAGE_DOWN = '\u001B[6~'
const PAGE_UP = '\u001B[5~'
const HOME = '\u001B[H'
const END = '\u001B[F'
const SHIFT_TAB = '\u001B[Z'

const inkFixtures = [
  'ink-cast-x-zhi-x.json',
  'ink-cast-all-moving.json',
  'ink-cast-several-moving.json',
  'ink-cast-several-moving.no-colour.json',
  'ink-recorded-moment.json',
  'ink-recorded-day.json',
] as const

const several = inkSectionsFixture('ink-cast-several-moving.json')
const severalNoColour = inkSectionsFixture(
  'ink-cast-several-moving.no-colour.json',
)

const tabDigits: readonly (readonly [string, TabId])[] = [
  ['1', 'casting'],
  ['2', 'transformation'],
  ['3', 'standing'],
  ['4', 'emerging'],
]

/** Each tab's first line, its title, as the frame shows it. */
function titleOf(text: string): string {
  return plainFrame(text).split('\n')[0] ?? ''
}

const keptLine =
  'Consultation kept in consultations/2026-11-13--01M6E6AHA84T7V2M5N6P0R1S2K.md.'

function propsWith(
  overrides: Partial<ReadoutScreenProps> = {},
): ReadoutScreenProps {
  return {
    title: automaticViewerTitle,
    query: () => <Text>QUERY SLOT</Text>,
    queryRows: 1,
    sections: { locked: false, sections: several },
    dimmed: false,
    wrapWidth: 120,
    colour: true,
    footer: { keyHints: keyHints.readout, bottomLine: keptLine },
    keysHeld: false,
    onQuit: () => {},
    onInterrupt: () => {},
    ...overrides,
  }
}

/** Mounts the screen at `columns` by `rows` and waits for its key handler. */
async function mount(
  overrides: Partial<ReadoutScreenProps>,
  columns: number,
  rows: number,
) {
  const onReady = vi.fn()
  const props = propsWith({ onReady, ...overrides })
  const screen = await renderAt(<ReadoutScreen {...props} />, columns, rows)
  await waitForReady(onReady)
  const frame = (): string => screen.lastFrame() ?? ''
  return { ...screen, props, onReady, frame, plain: () => plainFrame(frame()) }
}

/**
 * Whether `text`'s lines, without escape codes or trailing spaces, appear
 * one after another in the frame, each after the same few columns of
 * padding.
 */
function showsLines(frame: string, text: string): boolean {
  const frameLines = plainFrame(frame).split('\n')
  const wanted = plainFrame(text)
    .split('\n')
    .map((line) => line.trimEnd())
  for (let start = 0; start + wanted.length <= frameLines.length; start += 1)
    for (let indent = 0; indent <= 4; indent += 1)
      if (
        wanted.every(
          (line, index) =>
            (frameLines[start + index] ?? '').slice(indent).trimEnd() === line,
        )
      )
        return true
  return false
}

/** A terminal wide and tall enough that no tab wraps, pans or scrolls. */
function roomFor(sections: InkSections): {
  readonly columns: number
  readonly rows: number
} {
  const tabs = [
    sections.casting,
    sections.transformation,
    sections.standing,
    sections.emerging,
  ]
  const widest = Math.max(
    ...tabs.flatMap((tab) =>
      plainFrame(tab)
        .split('\n')
        .map((line) => textWidth(line)),
    ),
  )
  const tallest = Math.max(...tabs.map((tab) => tab.split('\n').length))
  return { columns: widest + 10, rows: tallest + 30 }
}

const verticalStatus = /▲ (\d+)–(\d+) of (\d+) ▼/u
const horizontalStatus = /◀ (\d+)–(\d+) of (\d+) ▶/u

function statusOf(
  plain: string,
  pattern: RegExp,
): { readonly first: number; readonly last: number; readonly of: number } {
  const match = pattern.exec(plain)
  if (match === null) throw new Error(`no status ${String(pattern)} shown`)
  return {
    first: Number(match[1]),
    last: Number(match[2]),
    of: Number(match[3]),
  }
}

describe('the witness', () => {
  it('calls onReady once, after its key handler is bound', async () => {
    const screen = await mount({}, 100, 24)
    await yieldMacrotask()
    expect(screen.onReady).toHaveBeenCalledTimes(1)
    screen.unmount()
  })
})

describe('the frame', () => {
  it('shows the title, the Query slot, the tab bar, the tab, then the footer', async () => {
    const screen = await mount({}, 100, 40)
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    const lines = screen.plain().split('\n')
    const index = (text: string): number =>
      lines.findIndex((line) => line.includes(text))
    expect(index(automaticViewerTitle)).toBeGreaterThanOrEqual(0)
    expect(index(automaticViewerTitle)).toBeLessThan(index('QUERY SLOT'))
    expect(index('QUERY SLOT')).toBeLessThan(index('<1> Casting'))
    expect(index('<1> Casting')).toBeLessThan(index('CASTING:'))
    expect(index('CASTING:')).toBeLessThan(index('Tab switch'))
    expect(index('Tab switch')).toBeLessThan(index(keptLine))
    screen.unmount()
  })

  for (const [columns, rows] of [
    [80, 24],
    [40, 12],
    [120, 40],
    [200, 60],
  ] as const)
    it(`fits a ${String(columns)}×${String(rows)} terminal on every tab`, async () => {
      const screen = await mount({}, columns, rows)
      for (const [digit, tab] of tabDigits) {
        screen.stdin.write(digit)
        await waitFor(() =>
          expect(screen.plain()).toContain(titleOf(several[tab]).slice(0, 8)),
        )
        expect(fitsTerminal(screen.frame(), columns, rows)).toBe(true)
      }
      screen.unmount()
    })

  it('gives the Query slot the columns inside the padding and the scrollbar, as today', async () => {
    const query = vi.fn<(columns: number) => ReactNode>(() => (
      <Text>QUERY SLOT</Text>
    ))
    const screen = await mount({ query }, 100, 24)
    await waitFor(() => expect(query).toHaveBeenLastCalledWith(97))
    screen.unmount()
  })
})

describe('the tab bar', () => {
  for (const fixture of inkFixtures)
    it(`shows all four tabs, numbered, for ${fixture}`, async () => {
      const screen = await mount(
        {
          sections: { locked: false, sections: inkSectionsFixture(fixture) },
        },
        120,
        30,
      )
      await waitFor(() => {
        const plain = screen.plain()
        expect(plain).toContain('<1> Casting')
        expect(plain).toContain('<2> Transformation')
        expect(plain).toContain('<3> Standing Hexagram')
        expect(plain).toContain('<4> Emerging Hexagram')
      })
      screen.unmount()
    })

  it('separates the tabs with a dim ` · `', async () => {
    const screen = await mount({}, 120, 30)
    await waitFor(() =>
      expect(screen.plain()).toContain('<1> Casting  ·  <2> Transformation'),
    )
    screen.unmount()
  })

  it('collapses to the active tab and a count when too narrow', async () => {
    const screen = await mount({}, 30, 24)
    await waitFor(() => {
      expect(screen.plain()).toContain('<1> Casting')
      expect(screen.plain()).toContain('(1/4)')
      expect(screen.plain()).not.toContain('<2> Transformation')
    })
    screen.stdin.write(TAB)
    await waitFor(() => {
      expect(screen.plain()).toContain('<2> Transformation')
      expect(screen.plain()).toContain('(2/4)')
    })
    screen.unmount()
  })

  it('draws the active tab bold and inverse', async () => {
    const screen = await mount({}, 120, 30)
    await waitFor(() => {
      const line =
        screen
          .frame()
          .split('\n')
          .find((row) => row.includes('<1> Casting')) ?? ''
      const before = line.slice(0, line.indexOf('<1> Casting'))
      expect(sgrParameters(before).has(7)).toBe(true)
      expect(sgrParameters(before).has(1)).toBe(true)
    })
    screen.unmount()
  })

  it('shows only the Casting tab while locked, as today', async () => {
    const screen = await mount(
      { sections: { locked: true, casting: several.casting } },
      120,
      30,
    )
    await waitFor(() => {
      expect(screen.plain()).toContain('<1> Casting')
      expect(screen.plain()).not.toContain('Transformation')
      expect(screen.plain()).not.toContain('Standing Hexagram')
      expect(screen.plain()).not.toContain('Emerging Hexagram')
    })
    screen.unmount()
  })
})

describe('the tabs’ text is the approved fixtures’', () => {
  for (const fixture of inkFixtures)
    it(`each tab of ${fixture} shows its fixture's text, line for line`, async () => {
      const sections = inkSectionsFixture(fixture)
      const { columns, rows } = roomFor(sections)
      const screen = await mount(
        { sections: { locked: false, sections }, wrapWidth: columns },
        columns,
        rows,
      )
      for (const [digit, tab] of tabDigits) {
        screen.stdin.write(digit)
        await waitFor(() =>
          expect(showsLines(screen.frame(), sections[tab])).toBe(true),
        )
      }
      screen.unmount()
    })

  it('keeps the fixture’s colours in the frame', async () => {
    const { columns, rows } = roomFor(several)
    const screen = await mount({ wrapWidth: columns }, columns, rows)
    for (const [digit, tab] of tabDigits) {
      screen.stdin.write(digit)
      await waitFor(() =>
        expect(showsLines(screen.frame(), several[tab])).toBe(true),
      )
      for (const colour of colourParameters(several[tab]))
        expect(sgrParameters(screen.frame()).has(colour)).toBe(true)
    }
    screen.unmount()
  })

  it('shows the locked Casting tab’s text line for line', async () => {
    const { columns, rows } = roomFor(several)
    const screen = await mount(
      {
        sections: { locked: true, casting: several.casting },
        wrapWidth: columns,
      },
      columns,
      rows,
    )
    await waitFor(() =>
      expect(showsLines(screen.frame(), several.casting)).toBe(true),
    )
    screen.unmount()
  })
})

describe('changing tabs', () => {
  it('two keys in one read move by the new tab’s extent', async () => {
    const screen = await mount({}, 100, 16)
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    screen.stdin.write(`4${END}`)
    await waitFor(() => {
      expect(screen.plain()).toContain('▲ 62–70 of 70 ▼')
    })
    screen.unmount()
  })

  it('the digits 1 to 4 jump to their tab', async () => {
    const screen = await mount({}, 120, 30)
    for (const digit of ['3', '1', '4', '2'] as const) {
      const tab = tabDigits.find(([key]) => key === digit)?.[1] ?? 'casting'
      screen.stdin.write(digit)
      await waitFor(() =>
        expect(screen.plain()).toContain(titleOf(several[tab])),
      )
    }
    screen.unmount()
  })

  it('Tab and ] step forward, Shift+Tab and [ back, wrapping round', async () => {
    const screen = await mount({}, 120, 30)
    const shows = async (tab: TabId): Promise<void> => {
      await waitFor(() =>
        expect(screen.plain()).toContain(titleOf(several[tab])),
      )
    }
    screen.stdin.write(TAB)
    await shows('transformation')
    screen.stdin.write(']')
    await shows('standing')
    screen.stdin.write('[')
    await shows('transformation')
    screen.stdin.write(SHIFT_TAB)
    await shows('casting')
    screen.stdin.write(SHIFT_TAB)
    await shows('emerging')
    screen.stdin.write(TAB)
    await shows('casting')
    screen.unmount()
  })

  it('no key changes the tab while locked', async () => {
    const screen = await mount(
      { sections: { locked: true, casting: several.casting } },
      120,
      30,
    )
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    const before = screen.frame()
    for (const key of [TAB, SHIFT_TAB, ']', '[', '2', '3', '4']) {
      screen.stdin.write(key)
      await yieldMacrotask()
    }
    expect(screen.frame()).toBe(before)
    screen.unmount()
  })
})

describe('scrolling', () => {
  const standing = async (rows: number) => {
    const screen = await mount({}, 120, rows)
    screen.stdin.write('3')
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(1),
    )
    return screen
  }

  it('↓ and ↑ scroll by a row', async () => {
    const screen = await standing(24)
    screen.stdin.write(ARROW_DOWN)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(2),
    )
    screen.stdin.write(ARROW_DOWN)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(3),
    )
    screen.stdin.write(ARROW_UP)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(2),
    )
    screen.unmount()
  })

  it('PgDn and PgUp scroll by the viewport less one row', async () => {
    const screen = await standing(24)
    const { first, last } = statusOf(screen.plain(), verticalStatus)
    const page = last - first
    screen.stdin.write(PAGE_DOWN)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(1 + page),
    )
    screen.stdin.write(PAGE_UP)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(1),
    )
    screen.unmount()
  })

  it('G and End go to the last row; g and Home to the first', async () => {
    const screen = await standing(24)
    for (const [down, up] of [
      ['G', 'g'],
      [END, HOME],
    ] as const) {
      screen.stdin.write(down)
      await waitFor(() => {
        const { last, of } = statusOf(screen.plain(), verticalStatus)
        expect(last).toBe(of)
      })
      screen.stdin.write(up)
      await waitFor(() =>
        expect(statusOf(screen.plain(), verticalStatus).first).toBe(1),
      )
    }
    screen.unmount()
  })

  it('never scrolls above the first row', async () => {
    const screen = await standing(24)
    screen.stdin.write(ARROW_UP)
    await yieldMacrotask()
    expect(statusOf(screen.plain(), verticalStatus).first).toBe(1)
    screen.unmount()
  })

  it('each tab keeps its own scroll', async () => {
    const screen = await standing(24)
    screen.stdin.write(ARROW_DOWN)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(2),
    )
    screen.stdin.write('4')
    await waitFor(() => {
      expect(screen.plain()).toContain(titleOf(several.emerging))
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(1)
    })
    screen.stdin.write('3')
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(2),
    )
    screen.unmount()
  })

  it('scrolls the Casting tab while locked', async () => {
    const screen = await mount(
      { sections: { locked: true, casting: several.casting } },
      120,
      16,
    )
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(1),
    )
    screen.stdin.write(ARROW_DOWN)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(2),
    )
    screen.unmount()
  })

  it('a tab that fits shows no scroll status', async () => {
    const screen = await mount({}, 120, 60)
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    expect(screen.plain()).not.toMatch(verticalStatus)
    screen.unmount()
  })
})

describe('panning', () => {
  it('< and > pan a ledger wider than the terminal by a column', async () => {
    const screen = await mount({}, 100, 24)
    await waitFor(() =>
      expect(statusOf(screen.plain(), horizontalStatus).first).toBe(1),
    )
    screen.stdin.write('>')
    await waitFor(() =>
      expect(statusOf(screen.plain(), horizontalStatus).first).toBe(2),
    )
    screen.stdin.write('<')
    await waitFor(() =>
      expect(statusOf(screen.plain(), horizontalStatus).first).toBe(1),
    )
    screen.stdin.write('<')
    await yieldMacrotask()
    expect(statusOf(screen.plain(), horizontalStatus).first).toBe(1)
    screen.unmount()
  })

  it('pans by terminal column, through colour codes and wide characters', async () => {
    const screen = await mount({}, 100, 40)
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    for (let step = 0; step < 4; step += 1) {
      screen.stdin.write('>')
      await waitFor(() =>
        expect(statusOf(screen.plain(), horizontalStatus).first).toBe(step + 2),
      )
    }
    const lines = screen.plain().split('\n')
    const startsAt = (text: string): boolean =>
      lines.some(
        (line) => /^ {0,4}\S/u.test(line) && line.trimStart().startsWith(text),
      )
    expect(screen.plain()).not.toContain('CASTING:')
    expect(startsAt('ING:')).toBe(true)
    expect(startsAt('sion Method: Physical')).toBe(true)
    expect(startsAt('上6 │')).toBe(true)
    screen.unmount()
  })

  it('draws a space for the half of a wide character cut by the pan, keeping the columns', async () => {
    const screen = await mount({}, 100, 40)
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    // 爻 takes columns 5 and 6 of its heading row; six columns of pan cut
    // it in half.
    for (let step = 0; step < 6; step += 1) {
      screen.stdin.write('>')
      await waitFor(() =>
        expect(statusOf(screen.plain(), horizontalStatus).first).toBe(step + 2),
      )
    }
    const lines = screen.plain().split('\n')
    const lineRow = lines.find((line) => line.includes('Round │')) ?? ''
    const headingRow = lines.find((line) => line.includes('變')) ?? ''
    expect(screen.plain()).not.toContain('爻')
    const bar = lineRow.indexOf('│')
    expect(bar).toBeGreaterThan(1)
    expect(headingRow.indexOf('│')).toBe(bar)
    expect(headingRow.slice(bar - 2, bar)).toBe('  ')
    expect(lineRow.slice(bar - 2, bar)).toBe('e ')
    screen.unmount()
  })

  it('measures the ledger’s width in terminal columns', async () => {
    const screen = await mount({}, 100, 24)
    const widest = Math.max(
      ...plainFrame(several.casting)
        .split('\n')
        .map((line) => textWidth(line.trimEnd())),
    )
    await waitFor(() =>
      expect(
        statusOf(screen.plain(), horizontalStatus).of,
      ).toBeGreaterThanOrEqual(widest),
    )
    screen.unmount()
  })

  it('the wrapping Hexagram tabs never pan', async () => {
    const screen = await mount({ wrapWidth: 50 }, 60, 24)
    screen.stdin.write('3')
    await waitFor(() =>
      expect(screen.plain()).toContain(titleOf(several.standing)),
    )
    expect(screen.plain()).not.toMatch(horizontalStatus)
    screen.unmount()
  })
})

describe('wrapping', () => {
  it('wraps a Hexagram tab at the wrap width and says so in the footer', async () => {
    const screen = await mount({ wrapWidth: 60 }, 100, 30)
    screen.stdin.write('3')
    await waitFor(() => expect(screen.plain()).toContain('wrap 60'))
    screen.unmount()
  })

  it('never wraps the Casting ledger', async () => {
    const screen = await mount({ wrapWidth: 60 }, 100, 30)
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    expect(screen.plain()).not.toMatch(/wrap \d+/u)
    screen.unmount()
  })

  it('shows no wrap chip when the text fits the wrap width', async () => {
    const { columns, rows } = roomFor(several)
    const screen = await mount({ wrapWidth: columns }, columns, rows)
    screen.stdin.write('3')
    await waitFor(() =>
      expect(screen.plain()).toContain(titleOf(several.standing)),
    )
    expect(screen.plain()).not.toMatch(/wrap \d+/u)
    screen.unmount()
  })
})

describe('resizing', () => {
  it('a taller terminal never leaves a tab scrolled past its end', async () => {
    const screen = await mount({}, 120, 16)
    screen.stdin.write('G')
    await waitFor(() => {
      const { last, of } = statusOf(screen.plain(), verticalStatus)
      expect(last).toBe(of)
    })
    screen.resizeTo(120, 80)
    await waitFor(() => {
      expect(screen.plain()).not.toMatch(verticalStatus)
      expect(showsLines(screen.frame(), several.casting)).toBe(true)
    })
    expect(fitsTerminal(screen.frame(), 120, 80)).toBe(true)
    screen.unmount()
  })

  it('a wider terminal never leaves a tab panned past its edge', async () => {
    const screen = await mount({}, 100, 40)
    for (let step = 0; step < 3; step += 1) screen.stdin.write('>')
    await waitFor(() =>
      expect(statusOf(screen.plain(), horizontalStatus).first).toBe(4),
    )
    screen.resizeTo(200, 40)
    await waitFor(() => {
      expect(screen.plain()).not.toMatch(horizontalStatus)
      expect(showsLines(screen.frame(), several.casting)).toBe(true)
    })
    screen.unmount()
  })

  it('a smaller terminal still fits the frame', async () => {
    const screen = await mount({}, 120, 40)
    screen.stdin.write('3')
    await waitFor(() =>
      expect(screen.plain()).toContain(titleOf(several.standing)),
    )
    screen.resizeTo(50, 14)
    await waitFor(() => expect(fitsTerminal(screen.frame(), 50, 14)).toBe(true))
    screen.unmount()
  })
})

describe('the footer', () => {
  it('keeps a blank row above the footer, its key line one column in', async () => {
    const screen = await mount({}, 80, 12)
    const lines = screen.plain().split('\n')
    expect(lines.at(-3)?.trim()).toBe('')
    expect(lines.at(-2)?.startsWith(` ${keyHints.readout}`)).toBe(true)
    screen.unmount()
  })

  it('shows the key hints, then the scroll and pan status to their right', async () => {
    const screen = await mount({}, 100, 16)
    await waitFor(() => {
      const line =
        screen
          .plain()
          .split('\n')
          .find((row) => row.includes(keyHints.readout)) ?? ''
      expect(line.indexOf('▲')).toBeGreaterThan(line.indexOf(keyHints.readout))
      expect(line.indexOf('◀')).toBeGreaterThan(line.indexOf('▲'))
    })
    screen.unmount()
  })

  it('shows the wrap chip after the scroll status', async () => {
    const screen = await mount({ wrapWidth: 60 }, 120, 16)
    screen.stdin.write('3')
    await waitFor(() => {
      const line =
        screen
          .plain()
          .split('\n')
          .find((row) => row.includes(keyHints.readout)) ?? ''
      expect(line.indexOf('wrap 60')).toBeGreaterThan(line.indexOf('▼'))
    })
    screen.unmount()
  })

  it('cuts the status, never the hints, at its end when too wide', async () => {
    const screen = await mount({}, 64, 16)
    await waitFor(() => {
      const line =
        screen
          .plain()
          .split('\n')
          .find((row) => row.includes('Tab switch')) ?? ''
      expect(line).toContain(keyHints.readout)
      expect(line.trimEnd().endsWith('…')).toBe(true)
    })
    screen.unmount()
  })

  it('cuts nothing when the hints and status fit', async () => {
    const screen = await mount({}, 160, 60)
    await waitFor(() => expect(screen.plain()).toContain(keyHints.readout))
    const line =
      screen
        .plain()
        .split('\n')
        .find((row) => row.includes(keyHints.readout)) ?? ''
    expect(line).not.toContain('…')
    screen.unmount()
  })

  it('shows the key hints it is given', async () => {
    const screen = await mount(
      { footer: { keyHints: keyHints.keepFailed, bottomLine: '' } },
      100,
      24,
    )
    await waitFor(() => expect(screen.plain()).toContain(keyHints.keepFailed))
    screen.unmount()
  })

  it('shows the bottom line it is given', async () => {
    const screen = await mount(
      {
        sections: { locked: true, casting: several.casting },
        footer: { keyHints: keyHints.query, bottomLine: queryHint },
      },
      100,
      24,
    )
    await waitFor(() => {
      expect(screen.plain()).toContain(queryHint)
      expect(screen.plain()).toContain(keyHints.query)
    })
    screen.unmount()
  })

  it('cuts the bottom line at its start, so the file’s name survives', async () => {
    const screen = await mount({}, 40, 24)
    await waitFor(() => {
      expect(screen.plain()).toContain('…')
      expect(screen.plain()).toContain('R1S2K.md.')
      expect(screen.plain()).not.toContain('Consultation kept in')
    })
    screen.unmount()
  })
})

describe('colour', () => {
  it('under NO_COLOR, the chrome keeps bold, inverse and dim but no colour', async () => {
    const screen = await mount(
      {
        colour: false,
        sections: { locked: false, sections: severalNoColour },
      },
      120,
      16,
    )
    await waitFor(() => expect(screen.plain()).toContain('<1> Casting'))
    const parameters = sgrParameters(screen.frame())
    expect(parameters.has(1)).toBe(true)
    expect(parameters.has(7)).toBe(true)
    expect(parameters.has(2)).toBe(true)
    expect(colourParameters(screen.frame())).toEqual([])
    screen.unmount()
  })

  it('under NO_COLOR, a dimmed tab is still dim', async () => {
    const screen = await mount(
      {
        colour: false,
        dimmed: true,
        sections: { locked: true, casting: severalNoColour.casting },
      },
      120,
      40,
    )
    await waitFor(() => {
      const line =
        screen
          .frame()
          .split('\n')
          .find((row) => row.includes('CASTING:')) ?? ''
      expect(sgrParameters(line).has(2)).toBe(true)
    })
    expect(colourParameters(screen.frame())).toEqual([])
    screen.unmount()
  })

  it('with colour, the chrome is coloured', async () => {
    const screen = await mount(
      { sections: { locked: false, sections: severalNoColour } },
      120,
      16,
    )
    await waitFor(() => expect(screen.plain()).toContain('<1> Casting'))
    expect(colourParameters(screen.frame()).length).toBeGreaterThan(0)
    screen.unmount()
  })

  it('dims the tab’s text while the Query is typed', async () => {
    const screen = await mount(
      {
        dimmed: true,
        sections: { locked: true, casting: several.casting },
      },
      120,
      40,
    )
    await waitFor(() => {
      const line =
        screen
          .frame()
          .split('\n')
          .find((row) => row.includes('CASTING:')) ?? ''
      expect(sgrParameters(line).has(2)).toBe(true)
    })
    screen.unmount()
  })

  it('does not dim the tab’s text otherwise', async () => {
    const screen = await mount(
      { sections: { locked: true, casting: several.casting } },
      120,
      40,
    )
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    const line =
      screen
        .frame()
        .split('\n')
        .find((row) => row.includes('CASTING:')) ?? ''
    expect(sgrParameters(line).has(2)).toBe(false)
    screen.unmount()
  })
})

describe('the box below the tabs', () => {
  it('is drawn between the tab and the footer, given the inner columns and its pan', async () => {
    const render = vi.fn<(columns: number, pan: number) => ReactNode>(() => (
      <Text>BOX BELOW</Text>
    ))
    const screen = await mount(
      {
        sections: { locked: true, casting: several.casting },
        box: { rows: 1, columns: 40, panResetKey: '1.1', render },
      },
      100,
      24,
    )
    await waitFor(() => {
      const lines = screen.plain().split('\n')
      const box = lines.findIndex((line) => line.includes('BOX BELOW'))
      const tab = lines.findIndex((line) => line.includes('CASTING:'))
      const footer = lines.findIndex((line) => line.includes('Tab switch'))
      expect(box).toBeGreaterThan(tab)
      expect(footer).toBeGreaterThan(box)
    })
    expect(render).toHaveBeenLastCalledWith(97, 0)
    screen.unmount()
  })

  it('pans with < and > when wider than the terminal, and a new Round resets it', async () => {
    const render = vi.fn<(columns: number, pan: number) => ReactNode>(() => (
      <Text>BOX BELOW</Text>
    ))
    const box = { rows: 1, columns: 150, panResetKey: '1.1', render }
    const screen = await mount(
      { sections: { locked: true, casting: several.casting }, box },
      100,
      24,
    )
    screen.stdin.write('>')
    await waitFor(() => expect(render).toHaveBeenLastCalledWith(97, 1))
    screen.stdin.write('>')
    await waitFor(() => expect(render).toHaveBeenLastCalledWith(97, 2))
    screen.stdin.write('<')
    await waitFor(() => expect(render).toHaveBeenLastCalledWith(97, 1))
    screen.rerender(
      <ReadoutScreen {...screen.props} box={{ ...box, panResetKey: '1.2' }} />,
    )
    await waitFor(() => expect(render).toHaveBeenLastCalledWith(97, 0))
    screen.unmount()
  })

  it('a box that fits does not pan', async () => {
    const render = vi.fn<(columns: number, pan: number) => ReactNode>(() => (
      <Text>BOX BELOW</Text>
    ))
    const screen = await mount(
      {
        sections: { locked: true, casting: several.casting },
        box: { rows: 1, columns: 40, panResetKey: '1.1', render },
      },
      100,
      24,
    )
    screen.stdin.write('>')
    await yieldMacrotask()
    expect(render).toHaveBeenLastCalledWith(97, 0)
    screen.unmount()
  })
})

describe('following the Line being cast', () => {
  const ledgerLines = plainFrame(several.casting).split('\n')
  const rowOf = (label: string): number =>
    ledgerLines.findIndex((line) => line.includes(label))

  it('brings Line 1 into view on a short terminal', async () => {
    const screen = await mount(
      {
        sections: { locked: true, casting: several.casting },
        follow: rowOf('初1'),
      },
      120,
      16,
    )
    await waitFor(() => {
      expect(screen.plain()).toContain('初1')
      expect(screen.plain()).not.toContain('上6')
    })
    screen.unmount()
  })

  it('keeps Line 6 in view at the top', async () => {
    const screen = await mount(
      {
        sections: { locked: true, casting: several.casting },
        follow: rowOf('上6'),
      },
      120,
      16,
    )
    await waitFor(() => {
      expect(screen.plain()).toContain('上6')
      expect(screen.plain()).not.toContain('初1')
    })
    screen.unmount()
  })

  it('keeps the user’s own scrolling until the row changes', async () => {
    const follow = rowOf('初1')
    const screen = await mount(
      { sections: { locked: true, casting: several.casting }, follow },
      120,
      16,
    )
    await waitFor(() => expect(screen.plain()).toContain('初1'))
    const seated = statusOf(screen.plain(), verticalStatus).first
    screen.stdin.write(ARROW_UP)
    await waitFor(() =>
      expect(statusOf(screen.plain(), verticalStatus).first).toBe(seated - 1),
    )
    screen.rerender(<ReadoutScreen {...screen.props} follow={follow} />)
    await yieldMacrotask()
    expect(statusOf(screen.plain(), verticalStatus).first).toBe(seated - 1)
    screen.rerender(<ReadoutScreen {...screen.props} follow={rowOf('四4')} />)
    await waitFor(() => expect(screen.plain()).toContain('四4'))
    screen.unmount()
  })
})

describe('quitting', () => {
  it('Escape asks to quit', async () => {
    const onQuit = vi.fn()
    const onInterrupt = vi.fn()
    const screen = await mount({ onQuit, onInterrupt }, 100, 24)
    screen.stdin.write(ESCAPE)
    await waitFor(() => expect(onQuit).toHaveBeenCalledTimes(1))
    expect(onInterrupt).not.toHaveBeenCalled()
    screen.unmount()
  })

  it('Ctrl+C asks to interrupt', async () => {
    const onQuit = vi.fn()
    const onInterrupt = vi.fn()
    const screen = await mount({ onQuit, onInterrupt }, 100, 24)
    screen.stdin.write(CTRL_C)
    await waitFor(() => expect(onInterrupt).toHaveBeenCalledTimes(1))
    expect(onQuit).not.toHaveBeenCalled()
    screen.unmount()
  })

  it('both still work while locked', async () => {
    const onQuit = vi.fn()
    const onInterrupt = vi.fn()
    const screen = await mount(
      {
        sections: { locked: true, casting: several.casting },
        onQuit,
        onInterrupt,
      },
      100,
      24,
    )
    screen.stdin.write(ESCAPE)
    await waitFor(() => expect(onQuit).toHaveBeenCalledTimes(1))
    screen.stdin.write(CTRL_C)
    await waitFor(() => expect(onInterrupt).toHaveBeenCalledTimes(1))
    screen.unmount()
  })
})

describe('a narrow confirmation', () => {
  it('shows its whole wording on a 30-column screen, every line within it', async () => {
    // The screen's inner columns: 30 less its padding and scrollbar.
    const innerColumns = 27
    const confirmationReady = vi.fn()
    const screen = await mount(
      {
        keysHeld: true,
        box: {
          rows: confirmationRows(abandonCasting, innerColumns),
          columns: innerColumns,
          panResetKey: 'confirm',
          render: (columns) => (
            <Confirmation
              wording={abandonCasting}
              innerColumns={columns}
              colour
              onConfirm={() => {}}
              onCancel={() => {}}
              onReady={confirmationReady}
            />
          ),
        },
      },
      30,
      20,
    )
    await waitForReady(confirmationReady)
    await waitFor(() => {
      const words = screen
        .plain()
        .replaceAll(/[│╭╮╰╯─]/gu, ' ')
        .replaceAll(/\s+/gu, ' ')
      for (const text of [
        abandonCasting.title,
        ...abandonCasting.body,
        abandonCasting.prompt,
      ])
        expect(words).toContain(text)
    })
    expect(fitsTerminal(screen.frame(), 30, 20)).toBe(true)
    screen.unmount()
  })
})

describe('a confirmation holds every key', () => {
  async function confirming() {
    const onQuit = vi.fn()
    const onInterrupt = vi.fn()
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const confirmationReady = vi.fn()
    const screen = await mount(
      {
        keysHeld: true,
        onQuit,
        onInterrupt,
        box: {
          rows: 6,
          columns: 60,
          panResetKey: 'confirm',
          render: (innerColumns) => (
            <Confirmation
              wording={abandonCasting}
              innerColumns={innerColumns}
              colour
              onConfirm={onConfirm}
              onCancel={onCancel}
              onReady={confirmationReady}
            />
          ),
        },
      },
      100,
      30,
    )
    await waitForReady(confirmationReady)
    return { screen, onQuit, onInterrupt, onConfirm, onCancel }
  }

  it('shows the confirmation below the tabs', async () => {
    const { screen } = await confirming()
    await waitFor(() => {
      expect(screen.plain()).toContain(abandonCasting.title)
      expect(screen.plain()).toContain(abandonCasting.prompt)
    })
    screen.unmount()
  })

  it('Ctrl+C does nothing while it is open', async () => {
    const { screen, onQuit, onInterrupt, onConfirm, onCancel } =
      await confirming()
    screen.stdin.write(CTRL_C)
    await yieldMacrotask()
    expect(onInterrupt).not.toHaveBeenCalled()
    expect(onQuit).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
    screen.unmount()
  })

  it('Escape cancels it, and the screen does not quit', async () => {
    const { screen, onQuit, onCancel } = await confirming()
    screen.stdin.write(ESCAPE)
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1))
    expect(onQuit).not.toHaveBeenCalled()
    screen.unmount()
  })

  it('y confirms it', async () => {
    const { screen, onConfirm, onQuit } = await confirming()
    screen.stdin.write('y')
    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
    expect(onQuit).not.toHaveBeenCalled()
    screen.unmount()
  })

  it('the tabs do not move under it', async () => {
    const { screen } = await confirming()
    await waitFor(() => expect(screen.plain()).toContain('CASTING:'))
    const before = screen.frame()
    for (const key of [TAB, '3', ARROW_DOWN, 'G', '>']) {
      screen.stdin.write(key)
      await yieldMacrotask()
    }
    expect(screen.frame()).toBe(before)
    screen.unmount()
  })
})
