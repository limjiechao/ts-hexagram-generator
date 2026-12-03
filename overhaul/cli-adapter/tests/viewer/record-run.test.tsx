import path from 'node:path'

import type { ConsultationStore } from '@hexagram/application/consultation-store'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { Consultation } from '@hexagram/consultation-journal/consultation'
import {
  isConsultationId,
  type ConsultationId,
} from '@hexagram/consultation-journal/consultation-id'
import {
  isUtcOffset,
  type Moment,
} from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { consultationFileName } from '@hexagram/store-markdown/markdown-consultation-store'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CommandIo, CommandPorts } from '#src/commands/entry-point.js'
import type { FullScreenOutcome } from '#src/commands/full-screen.js'
import { journalFailureLine } from '#src/commands/maintenance-reports.js'
import { consultationKeptLine } from '#src/commands/plain-casting-wording.js'
import { recordFullScreenRun } from '#src/commands/record-full-screen.js'
import { paletteFor } from '#src/readout/palette.js'
import {
  discardRecord,
  discardRecorded,
  recordTitle,
} from '#src/viewer/journal-wording.js'
import {
  keepFailedLine,
  type ConfirmationWording,
} from '#src/viewer/viewer-wording.js'

import {
  recordingMount,
  type MountedScreen,
  type RecordingMount,
} from '../support/full-screen-mount.js'
import {
  expectWrittenBelowTheScreen,
  fullScreenTerminal,
  type Terminal,
} from '../support/full-screen-terminal.js'
import { colourParameters } from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_UP,
  BACKSPACE,
  CTRL_C,
  ENTER,
  ESCAPE,
  TAB,
} from '../support/keystrokes.js'
import {
  brokenPipe,
  filesIn,
  idDraws,
  idRandomPart,
  keptConsultations,
  recordingPorts,
  removeTemporaryJournals,
  temporaryJournal as temporaryJournalIn,
  timeCharacters,
} from '../support/plain-casting-ports.js'
import { occurrences, queryBlockOf, titleRow } from '../support/query-block.js'

// Record a Consultation from Home, `recordFullScreenRun` (CLI manual,
// sections 6.2 and 6.8): the Record form alone, no browse list behind it,
// its Readout and keep as `hexagram-history`'s. Where that command goes
// back to its list, this run ends: by Escape, so Home's menu comes back,
// or by Ctrl+C or a SIGINT, interrupted, so Home quits too. Driven in
// process on a recording terminal over the real Markdown Store in a fresh
// folder under the system's temporary directory, never the repository's
// own Journal, and the bundled Catalogue. Its lines name `hexagram`. Every
// key waits for a witness (ADR-0012), and a macrotask passes before the
// keys of a newly drawn stage; no bin is run. Every Query is invented.

await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const line = (text: string): string => `${text}\n`

const clockLine = line('hexagram: the Clock cannot be read')
const randomLine = line('hexagram: the Random Source failed')
const catalogueLine = line('hexagram: the Scripture Catalogue cannot be read')
const journalWriteLine = line(journalFailureLine('hexagram', 'written'))
const stdinLine = line('hexagram: stdin cannot be read')
const stdoutLine = line('hexagram: stdout cannot be written')

function momentOf(utcMilliseconds: number, offset: string): Moment {
  if (!isUtcOffset(offset)) throw new Error(`${offset} is no offset`)
  return { precision: 'moment', epochMilliseconds: utcMilliseconds, offset }
}

/** The Clock's read at `index` (0 first): 2026-11-30 09:00 +08:00, a minute on at each read. */
const clockRead = (index: number): number => Date.UTC(2026, 10, 30, 1, index)

function minuteClock(): () => Moment {
  let reads = 0
  return () => {
    const read = momentOf(clockRead(reads), '+08:00')
    reads += 1
    return read
  }
}

const temporaryJournal = () => temporaryJournalIn('home-record-')

afterEach(async () => {
  await removeTemporaryJournals()
})

function portsOver(
  journalFolder: string,
  touched: string[],
  overrides: Partial<CommandPorts> = {},
): CommandPorts {
  const ports = recordingPorts(
    {
      journalFolder,
      clock: minuteClock(),
      draws: Array.from({ length: 3 }, () => idDraws).flat(),
    },
    { moment: momentOf(clockRead(0), '+08:00'), draws: idDraws },
    touched,
  )
  // Laid over by descriptor, not spread, so `journalFolder` stays the
  // recording getter: a spread would read it once here and keep a value,
  // and a run that reads the folder would never be caught.
  return Object.defineProperties(
    ports,
    Object.getOwnPropertyDescriptors(overrides),
  )
}

/**
 * The ports with the Store's `keep` replaced by what `keep` makes of the
 * Store as it was, laid over by descriptor as `portsOver`'s overrides are,
 * so `journalFolder` stays the recording getter.
 */
function withKeep(
  ports: CommandPorts,
  keep: (store: ConsultationStore) => ConsultationStore['keep'],
): CommandPorts {
  const store = ports.consultationStore
  return Object.defineProperties(
    ports,
    Object.getOwnPropertyDescriptors({
      consultationStore: { ...store, keep: keep(store) },
    }),
  )
}

const failingKeep: ConsultationStore['keep'] = () =>
  Promise.reject(new Error('an invented write failure'))

const weirQuery = 'Will the invented weir at Fallowmere hold?'

/** The Recorded Consultation kept from the weir's form at the Clock's `read`. */
function weirAt(read: number): RecordedConsultation {
  const id: string = `${timeCharacters(clockRead(read))}${idRandomPart}`
  if (!isConsultationId(id)) throw new Error(`${id} is no ULID`)
  const consultationId: ConsultationId = id
  if (!isQuery(weirQuery)) throw new Error('a blank Query')
  return {
    origin: 'recorded',
    id: consultationId,
    query: weirQuery,
    divinedAt: momentOf(Date.UTC(2026, 10, 2, 13, 14), '+08:00'),
    transformation: [9, 7, 7, 7, 7, 7],
  }
}

const keptLine = (journalFolder: string, consultation: Consultation): string =>
  line(
    consultationKeptLine(
      path.resolve(journalFolder, consultationFileName(consultation)),
      paletteFor(true),
    ),
  )

const recordingMounts: RecordingMount[] = []

afterEach(() => {
  for (const each of recordingMounts.splice(0)) each.cleanUp()
})

interface Started {
  readonly terminal: Terminal
  readonly screen: RecordingMount
  readonly running: Promise<PromiseSettledResult<FullScreenOutcome>>
}

function startRun(options: {
  readonly ports: CommandPorts
  readonly env?: CommandIo['env']
}): Started {
  const log: string[] = []
  const screen = recordingMount({ columns: 220, rows: 50 }, log)
  recordingMounts.push(screen)
  const env = options.env ?? {}
  const terminal = fullScreenTerminal(env, screen, log)
  const mode =
    env.NO_COLOR === undefined
      ? ('full-screen' as const)
      : ('full-screen, no colour, typed input' as const)
  const running = Promise.allSettled([
    Promise.resolve().then(() =>
      recordFullScreenRun(
        terminal.io,
        options.ports,
        defaultReadingPreference,
        mode,
      ),
    ),
  ]).then(([outcome]) => {
    if (outcome === undefined) throw new Error('no outcome')
    return outcome
  })
  return { terminal, screen, running }
}

/** Waits for the form, drawn with its keys bound. */
async function formOf(started: Started): Promise<MountedScreen> {
  const form = await Promise.race([
    started.screen.mounted(),
    started.running.then((outcome) => {
      throw new Error(
        `the run ended before the form: ${JSON.stringify(outcome)} ${started.terminal.stderr()}`,
      )
    }),
  ])
  await waitForReady(form.onReady)
  await waitFor(() => expect(form.plain()).toContain(recordTitle))
  await yieldMacrotask()
  return form
}

async function ended(started: Started): Promise<FullScreenOutcome> {
  const outcome = await started.running
  expect(started.terminal.listening()).toEqual({
    stdinData: 0,
    stdinEnd: 0,
    stdinError: 0,
    stdoutError: 0,
    stdoutResize: 0,
    stderrError: 0,
    stderrResize: 0,
    interrupt: 0,
  })
  expect(started.terminal.unheardErrors()).toBe(0)
  expect(started.screen.screens.every((each) => each.unmounted())).toBe(true)
  if (started.screen.screens.length > 0 && started.terminal.stderr() !== '')
    expectWrittenBelowTheScreen(started.terminal)
  expect(started.terminal.stdout()).toBe('')
  if (outcome.status === 'rejected') throw outcome.reason
  return outcome.value
}

async function press(
  target: MountedScreen,
  ...keys: readonly string[]
): Promise<void> {
  for (const key of keys) {
    target.stdin.write(key)
    await yieldMacrotask()
  }
}

/**
 * The weir's form filled from its opening, the Query focused, field by
 * field in Tab order: its Query, 2026-11-02 21:14 +08:00, Line 1 at 9 and
 * the rest at 7.
 */
async function fillWeir(form: MountedScreen): Promise<void> {
  await press(form, ...weirQuery, TAB, ...'2026-11-02', TAB, ...'21:14', TAB)
  await press(form, ...Array.from({ length: 6 }, () => BACKSPACE), ...'+08:00')
  await press(form, TAB, '9')
  for (let position = 2; position <= 6; position += 1)
    await press(form, ARROW_UP, '7')
}

async function keptShown(
  form: MountedScreen,
  journalFolder: string,
  consultation: Consultation,
): Promise<void> {
  await waitFor(() =>
    expect(form.plain()).toContain(
      path.resolve(journalFolder, consultationFileName(consultation)),
    ),
  )
  await yieldMacrotask()
}

async function confirmationOn(
  form: MountedScreen,
  wording: ConfirmationWording,
): Promise<void> {
  await waitFor(() => {
    expect(form.plain()).toContain(wording.title)
    expect(form.plain()).toContain(wording.prompt)
  })
  await waitForReady(form.onConfirmationReady)
}

describe('Record from Home: opening the form', () => {
  it('reads the Clock once for the offset, then draws the form alone; the Store is not listed', async () => {
    const journalFolder = await temporaryJournal()
    const touched: string[] = []
    const started = startRun({ ports: portsOver(journalFolder, touched) })
    const form = await formOf(started)
    expect(touched).toEqual(['Clock'])
    expect(form.plain()).toContain('+08:00')
    form.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
    expect(started.terminal.stderr()).toBe('')
    expect(touched).toEqual(['Clock'])
  })

  it('the Clock cannot be read for the offset: its one line naming hexagram, exit 1, nothing drawn', async () => {
    const journalFolder = await temporaryJournal()
    const started = startRun({
      ports: portsOver(journalFolder, [], {
        clock: {
          now: () => {
            throw new Error('an invented Clock failure')
          },
        },
      }),
    })
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.screen.screens).toEqual([])
    expect(started.terminal.stderr()).toBe(clockLine)
  })
})

describe('Record from Home: recording', () => {
  it('Enter builds the Readout, then keeps it; Escape ends the run, the kept line below the screen, exit 0', async () => {
    const journalFolder = await temporaryJournal()
    const started = startRun({ ports: portsOver(journalFolder, []) })
    const form = await formOf(started)
    await fillWeir(form)
    form.stdin.write(ENTER)
    const kept = weirAt(1)
    await keptShown(form, journalFolder, kept)
    expect(form.plain()).toContain('Consultation · Recorded')
    form.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
    expect(started.terminal.stderr()).toBe(keptLine(journalFolder, kept))
    expect(await keptConsultations(journalFolder)).toStrictEqual([kept])
  })

  it.each([
    {
      key: 'Ctrl+C',
      act: (form: MountedScreen) => form.stdin.write(CTRL_C),
    },
    {
      key: 'a SIGINT',
      act: (_form: MountedScreen, terminal: Terminal) => terminal.interrupt(),
    },
  ])(
    '$key on the kept Readout: the kept line, exit 0, interrupted',
    async ({ act }) => {
      const journalFolder = await temporaryJournal()
      const started = startRun({ ports: portsOver(journalFolder, []) })
      const form = await formOf(started)
      await fillWeir(form)
      form.stdin.write(ENTER)
      const kept = weirAt(1)
      await keptShown(form, journalFolder, kept)
      act(form, started.terminal)
      expect(await ended(started)).toEqual({ exitCode: 0, interrupted: true })
      expect(started.terminal.stderr()).toBe(keptLine(journalFolder, kept))
    },
  )

  it('a failed keep stays on the Readout; r keeps it with a new Consultation Id', async () => {
    const journalFolder = await temporaryJournal()
    const attempted: string[] = []
    const started = startRun({
      ports: withKeep(
        portsOver(journalFolder, []),
        (store) => (consultation) => {
          attempted.push(consultation.id)
          return attempted.length === 1
            ? Promise.reject(new Error('an invented write failure'))
            : store.keep(consultation)
        },
      ),
    })
    const form = await formOf(started)
    await fillWeir(form)
    form.stdin.write(ENTER)
    await waitFor(() => expect(form.plain()).toContain(keepFailedLine))
    await yieldMacrotask()
    form.stdin.write('r')
    const kept = weirAt(2)
    await keptShown(form, journalFolder, kept)
    expect(attempted).toEqual([weirAt(1).id, kept.id])
    form.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
    expect(started.terminal.stderr()).toBe(keptLine(journalFolder, kept))
  })

  it.each([
    { key: 'Escape', bytes: ESCAPE, interrupted: false },
    { key: 'Ctrl+C', bytes: CTRL_C, interrupted: true },
  ])(
    '$key on a Readout whose keep failed asks discardRecorded; Y ends the run, nothing kept, nothing written',
    async ({ bytes, interrupted }) => {
      const journalFolder = await temporaryJournal()
      const started = startRun({
        ports: withKeep(portsOver(journalFolder, []), () => failingKeep),
      })
      const form = await formOf(started)
      await fillWeir(form)
      form.stdin.write(ENTER)
      await waitFor(() => expect(form.plain()).toContain(keepFailedLine))
      await yieldMacrotask()
      form.stdin.write(bytes)
      await confirmationOn(form, discardRecorded)
      form.stdin.write('y')
      expect(await ended(started)).toEqual({ exitCode: 0, interrupted })
      expect(started.terminal.stderr()).toBe('')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it('the Random Source fails for the Consultation Id: its line naming hexagram, exit 1, nothing kept', async () => {
    const journalFolder = await temporaryJournal()
    const started = startRun({
      ports: portsOver(journalFolder, [], {
        randomSource: {
          integerBelow: () => {
            throw new Error('an invented entropy failure')
          },
        },
      }),
    })
    const form = await formOf(started)
    await fillWeir(form)
    form.stdin.write(ENTER)
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(randomLine)
    expect(await filesIn(journalFolder)).toEqual([])
  })
})

const recordedTitle = 'Consultation · Recorded'

/** The weir's Divined At, 2026-11-02 21:14 +08:00, as `divinedAtText` writes it. */
const weirDivinedAt = '2026-11-02 21:14'

describe('Record from Home: the Query block and the title', () => {
  it('once kept: the title with · and its Divined At, shown nowhere else; QUERY: on the row after it, then the box with the Query', async () => {
    const journalFolder = await temporaryJournal()
    const started = startRun({ ports: portsOver(journalFolder, []) })
    const form = await formOf(started)
    await fillWeir(form)
    form.stdin.write(ENTER)
    await keptShown(form, journalFolder, weirAt(1))
    const plain = form.plain()
    expect(titleRow(plain, recordedTitle)).toBe(
      `${recordedTitle} · ${weirDivinedAt}`,
    )
    expect(occurrences(plain, weirDivinedAt)).toBe(1)
    const block = queryBlockOf(plain)
    expect(block.heading).toBe(
      plain.split('\n').findIndex((row) => row.includes(recordedTitle)) + 1,
    )
    expect(block.box).toEqual([`▌ ${weirQuery}`])
    expect(occurrences(plain, weirQuery)).toBe(1)
    form.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
  })

  it('when the keep fails: the block and the tab bar unmoved; kept on r, the title gains its Divined At', async () => {
    const journalFolder = await temporaryJournal()
    let attempts = 0
    const started = startRun({
      ports: withKeep(
        portsOver(journalFolder, []),
        (store) => (consultation) => {
          attempts += 1
          return attempts === 1
            ? Promise.reject(new Error('an invented write failure'))
            : store.keep(consultation)
        },
      ),
    })
    const form = await formOf(started)
    await fillWeir(form)
    form.stdin.write(ENTER)
    await waitFor(() => expect(form.plain()).toContain(keepFailedLine))
    expect(titleRow(form.plain(), recordedTitle)).toBe(recordedTitle)
    const failed = queryBlockOf(form.plain())
    expect(failed.box).toEqual([`▌ ${weirQuery}`])
    await yieldMacrotask()
    form.stdin.write('r')
    await keptShown(form, journalFolder, weirAt(2))
    expect(queryBlockOf(form.plain())).toEqual(failed)
    expect(titleRow(form.plain(), recordedTitle)).toBe(
      `${recordedTitle} · ${weirDivinedAt}`,
    )
    form.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
  })
})

describe('Record from Home: the Catalogue fails while the Readout is built', () => {
  const failingCatalogue = {
    ...bundledScriptureCatalogue,
    passageTexts: () => Promise.reject(new Error('the Catalogue failed')),
  }

  it('kept all the same: the Catalogue line, then the kept line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const started = startRun({
      ports: portsOver(journalFolder, [], {
        scriptureCatalogue: failingCatalogue,
      }),
    })
    const form = await formOf(started)
    await fillWeir(form)
    form.stdin.write(ENTER)
    const kept = weirAt(1)
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(
      catalogueLine + keptLine(journalFolder, kept),
    )
    expect(await keptConsultations(journalFolder)).toStrictEqual([kept])
  })

  it('and its keep fails: the Catalogue line, then the Journal line, exit 1', async () => {
    const journalFolder = await temporaryJournal()
    const started = startRun({
      ports: withKeep(
        portsOver(journalFolder, [], { scriptureCatalogue: failingCatalogue }),
        () => failingKeep,
      ),
    })
    const form = await formOf(started)
    await fillWeir(form)
    form.stdin.write(ENTER)
    expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
    expect(started.terminal.stderr()).toBe(catalogueLine + journalWriteLine)
  })
})

describe('Record from Home: leaving the form', () => {
  it.each([
    { key: 'Escape', bytes: ESCAPE, interrupted: false },
    { key: 'Ctrl+C', bytes: CTRL_C, interrupted: true },
  ])(
    '$key on the form untouched ends the run at once, nothing kept or written',
    async ({ bytes, interrupted }) => {
      const journalFolder = await temporaryJournal()
      const started = startRun({ ports: portsOver(journalFolder, []) })
      const form = await formOf(started)
      form.stdin.write(bytes)
      expect(await ended(started)).toEqual({ exitCode: 0, interrupted })
      expect(started.terminal.stderr()).toBe('')
      expect(form.onConfirmationReady).not.toHaveBeenCalled()
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it.each([
    { key: 'Escape', bytes: ESCAPE, interrupted: false },
    { key: 'Ctrl+C', bytes: CTRL_C, interrupted: true },
  ])(
    '$key with a Query typed asks discardRecord; N keeps the form; then Y ends the run, nothing kept',
    async ({ bytes, interrupted }) => {
      const journalFolder = await temporaryJournal()
      const started = startRun({ ports: portsOver(journalFolder, []) })
      const form = await formOf(started)
      await press(form, 'W')
      form.stdin.write(bytes)
      await confirmationOn(form, discardRecord)
      form.stdin.write('n')
      await waitFor(() =>
        expect(form.plain()).not.toContain(discardRecord.title),
      )
      expect(form.plain()).toContain(recordTitle)
      await yieldMacrotask()
      form.stdin.write(bytes)
      await waitFor(() =>
        expect(form.onConfirmationReady.mock.calls.length).toBeGreaterThan(1),
      )
      form.stdin.write('y')
      expect(await ended(started)).toEqual({ exitCode: 0, interrupted })
      expect(started.terminal.stderr()).toBe('')
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )
})

describe('Record from Home: a stream that ends or fails', () => {
  const streamEndings = [
    {
      stream: 'stdin ends',
      act: (terminal: Terminal) => terminal.endStdin(),
      expected: stdinLine,
    },
    {
      stream: 'stdin cannot be read',
      act: (terminal: Terminal) =>
        terminal.failStdin(new Error('EIO: i/o error, read')),
      expected: stdinLine,
    },
    {
      stream: 'stdout cannot be written',
      act: (terminal: Terminal) => terminal.failStdout(brokenPipe()),
      expected: stdoutLine,
    },
  ] as const

  it.each(streamEndings)(
    '$stream on the form: its line alone, exit 1, nothing kept',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const started = startRun({ ports: portsOver(journalFolder, []) })
      const form = await formOf(started)
      await press(form, 'W')
      act(started.terminal)
      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(expected)
      expect(await filesIn(journalFolder)).toEqual([])
    },
  )

  it.each(streamEndings)(
    '$stream on the kept Readout: the kept line, then its line, exit 1',
    async ({ act, expected }) => {
      const journalFolder = await temporaryJournal()
      const started = startRun({ ports: portsOver(journalFolder, []) })
      const form = await formOf(started)
      await fillWeir(form)
      form.stdin.write(ENTER)
      const kept = weirAt(1)
      await keptShown(form, journalFolder, kept)
      act(started.terminal)
      expect(await ended(started)).toEqual({ exitCode: 1, interrupted: false })
      expect(started.terminal.stderr()).toBe(
        keptLine(journalFolder, kept) + expected,
      )
    },
  )
})

describe('Record from Home: without colour', () => {
  it('in its mode, the form draws no colour', async () => {
    const journalFolder = await temporaryJournal()
    const started = startRun({
      ports: portsOver(journalFolder, []),
      env: { NO_COLOR: '1' },
    })
    const form = await formOf(started)
    expect(form.mode).toBe('full-screen, no colour, typed input')
    expect(colourParameters(form.frame())).toEqual([])
    form.stdin.write(ESCAPE)
    expect(await ended(started)).toEqual({ exitCode: 0, interrupted: false })
  })
})
