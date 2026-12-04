import type { Clock } from '@hexagram/application/clock'
import { isUtcOffset } from '@hexagram/consultation-journal/divined-at'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import { blankQueryLine } from '#src/commands/plain-casting-wording.js'
import { recordFullScreenRun } from '#src/commands/record-full-screen.js'
import { textWidth } from '#src/readout/text-width.js'
import {
  JournalBrowser,
  type JournalBrowserProps,
} from '#src/viewer/journal-browser.js'
import type { JournalSteps } from '#src/viewer/journal-flow.js'
import {
  discardRecord,
  recordKeyHints,
  recordLabels,
  recordRefusals,
  recordTitle,
  transformationHint,
} from '#src/viewer/journal-wording.js'
import type { ConfirmationWording } from '#src/viewer/viewer-wording.js'

import { recordingMount } from '../support/full-screen-mount.js'
import { fullScreenTerminal } from '../support/full-screen-terminal.js'
import {
  colourParameters,
  fitsTerminal,
  plainFrame,
  renderAt,
  sgrParameters,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import { BACKSPACE, ENTER, ESCAPE, SPACE, TAB } from '../support/keystrokes.js'
import { openedFromHome } from '../support/opened-from-home.js'
import { untouchedPorts } from '../support/untouched-ports.js'

// The Record a Consultation form's footer and its "Leave without
// recording?" box (CLI manual, the preamble's "Differences from the legacy
// app" and sections 6.1 and 6.8): the form shares the other screens'
// chrome, so its last two rows are the footer, a key line then a bottom
// line, and the box sits directly above the key line. The bottom line is
// blank until Enter refuses the form, then holds the refusal, drawn as
// every bottom line is, bold grey, or bold alone without colour, and cut
// at its end. When rows run short the form gives way first, cut from its
// end, then the footer's two rows together, then the box's title and
// body; the box's prompt is never cut.
//
// Each row runs through both ways the form is reached (section 6.8): from
// `hexagram-history`'s list, `JournalBrowser` drawn over scripted steps,
// and from Home, `recordFullScreenRun` mounted on a recording terminal
// over ports that fail the row if anything but the Clock is touched, so no
// Journal folder is read or written, and given Home's origin value. Each
// way has its own key line and box: from the Journal `Escape` goes back
// to the list, and from Home it returns to Home, so there the key line
// names `Esc` as Home and the box `Escape` opens says that confirming
// returns to Home (sections 6.1 and 6.8). Every key waits for a witness
// (ADR-0012), and a macrotask passes between keys; no bin is run. Every
// Query is invented.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const SHIFT_TAB = '\u001B[Z'

const weirQuery = 'Will the invented weir at Fallowmere hold?'
/** Long enough that the Query box takes more than one row at 80 columns. */
const longQuery = `${weirQuery} And will the millers of Fallowmere keep to their own banks through the long wet season?`

const refusal = {
  query: `✗ ${blankQueryLine}`,
  date: recordRefusals.date,
  lines: recordRefusals.lines,
} as const

/** A Line of the Transformation field as the form draws it while unset. */
const unsetLine = (position: number): string => `Line ${String(position)}  ·`

// --- The two routes to the form -------------------------------------------------

interface Size {
  readonly columns: number
  readonly rows: number
}

/** The form, drawn and its keys bound, whichever way it was reached. */
interface Form {
  readonly stdin: { readonly write: (data: string) => void }
  readonly plain: () => string
  readonly frame: () => string
  readonly resizeTo: (columns: number, rows: number) => void
  readonly confirmationReady: {
    readonly mock: { readonly calls: readonly unknown[] }
  }
  readonly close: () => Promise<void>
  /** The route's key line. */
  readonly keyHints: string
  /** The route's box, as `Escape` opens it. */
  readonly discardRecord: ConfirmationWording
}

interface Route {
  readonly name: string
  readonly open: (size: Size, colour: boolean) => Promise<Form>
}

/** From Home: `Esc` named as Home, and confirming returns to Home. */
const homeKeyHints =
  'Enter: record   Tab/Shift+Tab: field   Esc: Home   Ctrl+C: quit'
const homeDiscardRecord: ConfirmationWording = {
  title: 'Leave without recording?',
  body: [
    'What is typed has not been kept.',
    'Confirming returns to Home and keeps nothing.',
  ],
  prompt: 'Press Y to discard · N to go on',
}

const unrun = (step: string) => (): never => {
  throw new Error(`the screens ran the ${step} step`)
}

const browseRoute: Route = {
  name: 'from the Journal browser',
  open: async (size, colour) => {
    const steps: JournalSteps = {
      list: () =>
        Promise.resolve({
          outcome: 'listed' as const,
          listing: { rows: [], unreadable: [] },
        }),
      open: unrun('open'),
      remove: unrun('remove'),
      currentOffset: () => {
        const offset = '+08:00'
        if (!isUtcOffset(offset)) throw new Error('no offset')
        return { outcome: 'read', offset }
      },
      recordReadout: unrun('recordReadout'),
      record: unrun('record'),
    }
    const onReady = vi.fn()
    const onScreenReady = vi.fn()
    const onConfirmationReady = vi.fn()
    const props: JournalBrowserProps = {
      listing: { rows: [], unreadable: [] },
      steps,
      colour,
      wrapWidth: 120,
      signals: { on: () => {}, off: () => {} },
      onEnd: vi.fn(),
      onRecordDiscarded: vi.fn(),
      onReady,
      onScreenReady,
      onConfirmationReady,
    }
    const screen = await renderAt(
      <JournalBrowser {...props} />,
      size.columns,
      size.rows,
    )
    await waitForReady(onReady)
    const plain = (): string => plainFrame(screen.lastFrame() ?? '')
    const before = onScreenReady.mock.calls.length
    screen.stdin.write('r')
    await waitFor(() => {
      expect(plain()).toContain(recordTitle)
      expect(onScreenReady.mock.calls.length).toBeGreaterThan(before)
    })
    await yieldMacrotask()
    return {
      stdin: screen.stdin,
      plain,
      frame: () => screen.lastFrame() ?? '',
      resizeTo: screen.resizeTo,
      confirmationReady: onConfirmationReady,
      close: () => {
        screen.unmount()
        return Promise.resolve()
      },
      keyHints: recordKeyHints,
      discardRecord,
    }
  },
}

const homeRoute: Route = {
  name: 'from Home',
  open: async (size, colour) => {
    const screen = recordingMount(size, [])
    const env = colour ? {} : { NO_COLOR: '1' }
    const terminal = fullScreenTerminal(env, screen, [])
    const offset = '+08:00'
    if (!isUtcOffset(offset)) throw new Error('no offset')
    const clock: Clock = {
      now: () => ({
        precision: 'moment',
        epochMilliseconds: Date.UTC(2026, 10, 30, 1, 0),
        offset,
      }),
    }
    const running: Promise<PromiseSettledResult<FullScreenOutcome>> =
      Promise.allSettled([
        Promise.resolve().then(() =>
          recordFullScreenRun(
            terminal.io,
            untouchedPorts([], { clock }),
            defaultReadingPreference,
            colour ? 'full-screen' : 'full-screen, no colour, typed input',
            openedFromHome,
          ),
        ),
      ]).then(([outcome]) => {
        if (outcome === undefined) throw new Error('no outcome')
        return outcome
      })
    const form = await Promise.race([
      screen.mounted(),
      running.then((outcome) => {
        throw new Error(
          `the run ended before the form: ${JSON.stringify(outcome)} ${terminal.stderr()}`,
        )
      }),
    ])
    await waitForReady(form.onReady)
    await waitFor(() => expect(form.plain()).toContain(recordTitle))
    await yieldMacrotask()
    return {
      stdin: form.stdin,
      plain: form.plain,
      frame: form.frame,
      resizeTo: form.resizeTo,
      confirmationReady: form.onConfirmationReady,
      close: async () => {
        // The run ends as it does when stdin ends; what it writes then is
        // no part of these rows.
        if (!form.unmounted()) terminal.endStdin()
        await running
        screen.cleanUp()
      },
      keyHints: homeKeyHints,
      discardRecord: homeDiscardRecord,
    }
  },
}

const opened: Form[] = []

afterEach(async () => {
  for (const each of opened.splice(0)) await each.close()
})

// --- Reading a frame ------------------------------------------------------------

/** The frame's rows, 1 first, each without its trailing padding. */
function rowsOf(form: Form): readonly string[] {
  return form
    .plain()
    .split('\n')
    .map((each) => each.trimEnd())
}

/** Row `n` of the frame, counted from 1. */
function row(form: Form, n: number): string {
  return rowsOf(form)[n - 1] ?? ''
}

/** Row `n` of the frame as drawn, its escape codes kept. */
function drawnRow(form: Form, n: number): string {
  return form.frame().split('\n')[n - 1] ?? ''
}

/** How many rows of the frame hold `text`. */
function rowsHolding(form: Form, text: string): number {
  return rowsOf(form).filter((each) => each.includes(text)).length
}

/** The footer, the key line then the bottom line, as the frame's last two rows. */
function expectFooterAtBottom(
  form: Form,
  rows: number,
  bottomLine: string,
): void {
  const all = rowsOf(form)
  expect(all).toHaveLength(rows)
  expect(row(form, rows - 1).trim()).toBe(form.keyHints)
  expect(row(form, rows).trim()).toBe(bottomLine)
  expect(rowsHolding(form, form.keyHints)).toBe(1)
}

/** The box, border to border, on rows `top` to `top + 5`. */
function expectBoxAt(form: Form, top: number): void {
  expect(row(form, top).trim().startsWith('╭')).toBe(true)
  expect(row(form, top + 1)).toContain(form.discardRecord.title)
  expect(row(form, top + 2)).toContain(form.discardRecord.body[0])
  expect(row(form, top + 3)).toContain(form.discardRecord.body[1])
  expect(row(form, top + 4)).toContain(form.discardRecord.prompt)
  expect(
    row(form, top + 5)
      .trim()
      .startsWith('╰'),
  ).toBe(true)
}

// --- Driving the form -----------------------------------------------------------

async function press(form: Form, ...keys: readonly string[]): Promise<void> {
  for (const key of keys) {
    form.stdin.write(key)
    await yieldMacrotask()
  }
}

async function openOn(route: Route, size: Size, colour = true): Promise<Form> {
  const form = await route.open(size, colour)
  opened.push(form)
  return form
}

/** Enter on the form, then the refusal shown. */
async function refuse(form: Form, shown: string): Promise<void> {
  form.stdin.write(ENTER)
  await waitFor(() => expect(form.plain()).toContain(shown))
  await yieldMacrotask()
}

/** The Query typed, then Enter: the date is refused. */
async function refuseTheDate(form: Form, query = weirQuery): Promise<void> {
  await press(form, ...query)
  await refuse(form, refusal.date)
}

/** Escape with something typed: the box open and its keys bound. */
async function openTheBox(form: Form): Promise<void> {
  const before = form.confirmationReady.mock.calls.length
  form.stdin.write(ESCAPE)
  await waitFor(() => {
    expect(form.plain()).toContain(discardRecord.prompt)
    expect(form.confirmationReady.mock.calls.length).toBeGreaterThan(before)
  })
  await yieldMacrotask()
}

// --- The rows -------------------------------------------------------------------

describe.each([browseRoute, homeRoute])('the Record form $name', (route) => {
  describe('the footer', () => {
    it('at 100×32, nothing refused: the form from the top, blank rows, then the key line and a blank bottom line last', async () => {
      const form = await openOn(route, { columns: 100, rows: 32 })
      await waitFor(() => expectFooterAtBottom(form, 32, ''))
      expect(row(form, 1).trim()).toBe(recordTitle)
      expect(form.plain()).toContain(transformationHint)
      expect(row(form, 30).trim()).toBe('')
    })

    it.each([
      { shown: 'a blank Query', typed: '', refused: refusal.query },
      { shown: 'no date', typed: weirQuery, refused: refusal.date },
    ])(
      'at 100×32, $shown: the refusal in the bottom line, its wording and mark as before, and on no other row',
      async ({ typed, refused }) => {
        const form = await openOn(route, { columns: 100, rows: 32 })
        await press(form, ...typed)
        await refuse(form, refused)
        await waitFor(() => expectFooterAtBottom(form, 32, refused))
        expect(rowsHolding(form, refused)).toBe(1)
        expect(row(form, 30).trim()).toBe('')
        expect(row(form, 1).trim()).toBe(recordTitle)
      },
    )
  })

  describe('how long the refusal stays', () => {
    /** The Query and a date typed, the Transformation focused, Enter: the Lines refused. */
    async function refuseOnLines(form: Form): Promise<void> {
      await press(form, ...weirQuery, TAB, ...'2026-11-02', TAB, TAB, TAB)
      await refuse(form, refusal.lines)
    }

    it.each([
      {
        shown: 'a letter in a full date',
        setUp: async (form: Form) => {
          await press(form, ...weirQuery, TAB, ...'2026-11-02')
          await refuse(form, refusal.lines)
        },
        key: 'a',
      },
      { shown: 'Space on an unset Line', setUp: refuseOnLines, key: SPACE },
    ])(
      '$shown types or sets nothing: the refusal stays in the bottom line',
      async ({ setUp, key }) => {
        const form = await openOn(route, { columns: 100, rows: 32 })
        await setUp(form)
        await waitFor(() => expectFooterAtBottom(form, 32, refusal.lines))
        const before = form.plain()
        form.stdin.write(key)
        await yieldMacrotask()
        expect(form.plain()).toBe(before)
        expectFooterAtBottom(form, 32, refusal.lines)
      },
    )

    it.each([
      { shown: 'an edit, a Line set', key: '7' },
      { shown: 'Tab', key: TAB },
      { shown: 'Shift+Tab', key: SHIFT_TAB },
    ])('$shown clears it: the bottom line is blank', async ({ key }) => {
      const form = await openOn(route, { columns: 100, rows: 32 })
      await refuseOnLines(form)
      await waitFor(() => expectFooterAtBottom(form, 32, refusal.lines))
      form.stdin.write(key)
      await waitFor(() => expectFooterAtBottom(form, 32, ''))
      expect(form.plain()).not.toContain(refusal.lines)
    })

    it('an edit in the Query, Backspace, clears it', async () => {
      const form = await openOn(route, { columns: 100, rows: 32 })
      await refuseTheDate(form)
      form.stdin.write(BACKSPACE)
      await waitFor(() => expectFooterAtBottom(form, 32, ''))
    })

    it('it stays in the bottom line while the leave box is open', async () => {
      const form = await openOn(route, { columns: 100, rows: 32 })
      await refuseTheDate(form)
      await openTheBox(form)
      await waitFor(() => {
        expectFooterAtBottom(form, 32, refusal.date)
        expectBoxAt(form, 25)
      })
      expect(rowsHolding(form, refusal.date)).toBe(1)
    })
  })

  describe('the leave box', () => {
    it('at 100×32: directly above the key line, the whole form from the top, blank rows between', async () => {
      const form = await openOn(route, { columns: 100, rows: 32 })
      await press(form, 'W')
      await openTheBox(form)
      await waitFor(() => {
        expectFooterAtBottom(form, 32, '')
        expectBoxAt(form, 25)
      })
      expect(row(form, 1).trim()).toBe(recordTitle)
      expect(form.plain()).toContain(transformationHint)
      expect(row(form, 24).trim()).toBe('')
    })

    it.each([
      { shown: 'nothing refused', refused: '' },
      { shown: 'the date refused', refused: refusal.date },
    ])(
      'at 80×24 with a one-row Query, $shown: rows 1–16 the form to Line 1, 17–22 the box, 23 the key line, 24 the bottom line, each drawn once',
      async ({ refused }) => {
        const form = await openOn(route, { columns: 80, rows: 24 })
        await (refused === '' ? press(form, ...weirQuery) : refuseTheDate(form))
        await openTheBox(form)
        await waitFor(() => {
          expectFooterAtBottom(form, 24, refused)
          expectBoxAt(form, 17)
        })
        expect(row(form, 1).trim()).toBe(recordTitle)
        expect(row(form, 16)).toContain(unsetLine(1))
        expect(form.plain()).not.toContain(transformationHint)
        const order = [
          recordTitle,
          recordLabels.query,
          weirQuery,
          recordLabels.divinedAt,
          recordLabels.transformation,
          ...[6, 5, 4, 3, 2, 1].map(unsetLine),
        ].map((text) => {
          const formRows = rowsOf(form).slice(0, 16)
          expect(formRows.filter((each) => each.includes(text))).toHaveLength(1)
          return formRows.findIndex((each) => each.includes(text))
        })
        expect(order).toEqual(order.toSorted((left, right) => left - right))
        for (const text of [recordTitle, ...[6, 5, 4, 3, 2, 1].map(unsetLine)])
          expect(rowsHolding(form, text)).toBe(1)
        for (const text of [
          form.discardRecord.title,
          ...form.discardRecord.body,
          form.discardRecord.prompt,
        ])
          expect(rowsHolding(form, text)).toBe(1)
        expect(fitsTerminal(form.frame(), 80, 24)).toBe(true)
      },
    )

    it('at 80×24 with a Query of more than one row: the form cut further from its end, never squeezed; the box and footer where they were', async () => {
      const form = await openOn(route, { columns: 80, rows: 24 })
      await refuseTheDate(form, longQuery)
      await openTheBox(form)
      await waitFor(() => {
        expectFooterAtBottom(form, 24, refusal.date)
        expectBoxAt(form, 17)
      })
      expect(row(form, 1).trim()).toBe(recordTitle)
      expect(form.plain()).not.toContain(unsetLine(1))
      expect(form.plain()).toContain(longQuery.slice(0, 30))
      expect(fitsTerminal(form.frame(), 80, 24)).toBe(true)
    })
  })

  describe('rows running short', () => {
    it('at exactly 80×20, nothing open: the whole form, a blank row, then the footer', async () => {
      const form = await openOn(route, { columns: 80, rows: 20 })
      await waitFor(() => expectFooterAtBottom(form, 20, ''))
      expect(row(form, 1).trim()).toBe(recordTitle)
      expect(form.plain()).toContain(transformationHint)
      expect(row(form, 18).trim()).toBe('')
    })

    it('at 80×19, the date refused: the form cut from its end to Line 1, a blank row, then the footer with the refusal', async () => {
      const form = await openOn(route, { columns: 80, rows: 19 })
      await refuseTheDate(form)
      await waitFor(() => expectFooterAtBottom(form, 19, refusal.date))
      expect(row(form, 1).trim()).toBe(recordTitle)
      expect(row(form, 16)).toContain(unsetLine(1))
      expect(row(form, 17).trim()).toBe('')
      expect(form.plain()).not.toContain(transformationHint)
    })

    it('at 80×8, nothing open: the form’s first five rows, a blank row, then the footer', async () => {
      const form = await openOn(route, { columns: 80, rows: 24 })
      form.resizeTo(80, 8)
      await waitFor(() => expectFooterAtBottom(form, 8, ''))
      expect(row(form, 1).trim()).toBe(recordTitle)
      expect(row(form, 6).trim()).toBe('')
    })

    it('at 80×8 with the box open: the form gives way whole; the box, then the footer with the refusal', async () => {
      const form = await openOn(route, { columns: 80, rows: 24 })
      await refuseTheDate(form)
      await openTheBox(form)
      form.resizeTo(80, 8)
      await waitFor(() => {
        expectFooterAtBottom(form, 8, refusal.date)
        expectBoxAt(form, 1)
      })
      expect(form.plain()).not.toContain(recordTitle)
    })

    it('at 60×8 with the box open: the box on rows 1–6, the footer’s two rows last, the key line kept to one row', async () => {
      const form = await openOn(route, { columns: 80, rows: 24 })
      await refuseTheDate(form)
      await openTheBox(form)
      form.resizeTo(60, 8)
      await waitFor(() => {
        expect(rowsOf(form)).toHaveLength(8)
        expectBoxAt(form, 1)
        expect(row(form, 7).trim().startsWith('Enter: record')).toBe(true)
        expect(row(form, 8).trim()).toBe(refusal.date)
      })
      expect(form.plain()).not.toContain(recordTitle)
      expect(fitsTerminal(form.frame(), 60, 8)).toBe(true)
    })

    it.each([{ rows: 7 }, { rows: 6 }])(
      'at 80×$rows with the box open: the footer’s two rows give way together; the box whole',
      async ({ rows }) => {
        const form = await openOn(route, { columns: 80, rows: 24 })
        await refuseTheDate(form)
        await openTheBox(form)
        form.resizeTo(80, rows)
        await waitFor(() => {
          expect(rowsOf(form).length).toBeLessThanOrEqual(rows)
          expect(form.plain()).not.toContain(recordKeyHints.slice(0, 13))
          expect(form.plain()).not.toContain(refusal.date)
          // Where a spare row goes once the footer is gone is not this
          // row's business: the box is found, then read whole.
          const top = rowsOf(form).findIndex((each) =>
            each.trim().startsWith('╭'),
          )
          expect(top).toBeGreaterThanOrEqual(0)
          expectBoxAt(form, top + 1)
        })
      },
    )

    it.each([{ rows: 4 }, { rows: 3 }])(
      'at 80×$rows with the box open: the box’s prompt is still on screen',
      async ({ rows }) => {
        const form = await openOn(route, { columns: 80, rows: 24 })
        await refuseTheDate(form)
        await openTheBox(form)
        form.resizeTo(80, rows)
        await waitFor(() => {
          expect(fitsTerminal(form.frame(), 80, rows)).toBe(true)
          expect(form.plain()).toContain(discardRecord.prompt)
          expect(form.plain()).not.toContain(recordKeyHints.slice(0, 13))
          expect(form.plain()).not.toContain(recordTitle)
        })
      },
    )
  })

  describe('the bottom line’s drawing', () => {
    it('with colour, the refusal is bold grey and no other colour', async () => {
      const form = await openOn(route, { columns: 100, rows: 32 })
      await refuseTheDate(form)
      await waitFor(() => expectFooterAtBottom(form, 32, refusal.date))
      const drawn = drawnRow(form, 32)
      expect(sgrParameters(drawn).has(1)).toBe(true)
      expect(colourParameters(drawn)).toEqual([90])
    })

    it('without colour, the refusal is bold alone', async () => {
      const form = await openOn(route, { columns: 100, rows: 32 }, false)
      await refuseTheDate(form)
      await waitFor(() => expectFooterAtBottom(form, 32, refusal.date))
      const drawn = drawnRow(form, 32)
      expect(sgrParameters(drawn).has(1)).toBe(true)
      expect(colourParameters(form.frame())).toEqual([])
    })

    it('too wide for the terminal, the refusal is cut at its end, its start kept, on one row', async () => {
      const columns = 50
      expect(textWidth(refusal.date)).toBeGreaterThan(columns)
      const form = await openOn(route, { columns, rows: 40 })
      // Not `refuseTheDate`: it waits for the whole refusal, which a cut
      // bottom line never shows; the start below is the witness.
      await press(form, ...weirQuery)
      form.stdin.write(ENTER)
      await waitFor(() => {
        expect(rowsOf(form)).toHaveLength(40)
        expect(row(form, 40).trim().startsWith(refusal.date.slice(0, 20))).toBe(
          true,
        )
      })
      expect(row(form, 40)).not.toContain(refusal.date.slice(-12))
      expect(form.plain()).not.toContain(refusal.date.slice(-12))
      expect(fitsTerminal(form.frame(), columns, 40)).toBe(true)
    })
  })
})
