import type { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import type { CastConsultation } from '@hexagram/consultation-journal/cast-consultation'
import { consultationFileName } from '@hexagram/store-markdown/markdown-consultation-store'
import { describe, expect, it } from 'vitest'

import { consultationKeptLine } from '#src/commands/plain-casting-wording.js'
import { paletteFor } from '#src/readout/palette.js'
import { homeIdentity } from '#src/viewer/home-wording.js'
import { journalTitle } from '#src/viewer/journal-wording.js'
import { playgroundTitle } from '#src/viewer/playground-wording.js'
import {
  automaticViewerTitle,
  physicalViewerTitle,
  virtualViewerTitle,
} from '#src/viewer/viewer-wording.js'

import {
  allMoving,
  allMovingPicks,
  expectedConsultation as expectedVirtual,
} from '../support/all-moving-cast.js'
import { readoutFixture } from '../support/readout-cases.js'
import {
  expectedConsultation as expectedAutomatic,
  xZhiX,
} from '../support/x-zhi-x-cast.js'

// Each full-screen command drawn as its root script draws it: a real
// process started from the repository root with tsx as a loader and the
// `source` condition, as `cutover.test.ts` pins the six scripts, so tsx
// compiles the Viewers' `.tsx` as a bin's run gets them, never as vitest
// does. The process's own io and mount draw the command's first screen on
// its pipes dressed as a terminal (`first-frame-from-the-root.ts`); a
// SIGINT then quits it. A screen that fails to draw ends with Ink's own
// error, the run never hears, and Node exits 13 on the unsettled wait.
// No port is real, so no row reaches a Journal: the harness writes every
// port use after the exit code, and the first screen may use none but the
// empty Journal's listing and the bundled Catalogue. The plain path of the two casting
// commands runs from the root too, through `plain-from-the-root.ts`, with
// stdout a pipe and the Query and Picks piped to stdin.

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
)
const repositoryRoot = path.resolve(packageRoot, '..', '..')
const firstFrame = path.join(
  packageRoot,
  'tests',
  'support',
  'first-frame-from-the-root.ts',
)

interface Ended {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
}

const supportFolder = path.join(packageRoot, 'tests', 'support')
const plainFromTheRoot = path.join(supportFolder, 'plain-from-the-root.ts')
/** The Journal folder both harnesses name but never create. */
const noJournal = path.join(supportFolder, 'no-journal')

/**
 * Runs a harness from the repository root as a root script runs a bin;
 * `input`, when given, is written to stdin, which then ends.
 */
function fromTheRoot(
  harness: string,
  name: string,
  input?: string,
): Promise<Ended> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env }
  delete childEnv.NO_COLOR
  delete childEnv.FORCE_COLOR
  delete childEnv.CI
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--conditions=source', harness, name],
      {
        cwd: repositoryRoot,
        env: childEnv,
        // Without input, stdin stays open, as a terminal's does, so no
        // full-screen row ends by it.
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 25_000,
      },
    )
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', reject)
    if (input !== undefined) child.stdin.end(input)
    child.on('close', (code) => {
      resolve({ stdout, stderr, code })
    })
  })
}

const showCursor = '\u001B[?25h'
const alternateScreen = '\u001B[?1049h'

/**
 * Each command, what its first screen shows as its title, and the ports
 * that screen may use: only Browse lists the (empty) Journal; Home reads
 * its banner's names from the Catalogue before its menu, and the
 * Playground its opening Readout (CLI manual, sections 6.2 and 6.6).
 */
const screens: readonly {
  readonly name: string
  readonly titles: readonly string[]
  readonly touched: readonly string[]
}[] = [
  // Home has no title line: its banner's identity lines stand for it.
  {
    name: 'hexagram',
    titles: Object.values(homeIdentity),
    touched: ['Scripture Catalogue'],
  },
  {
    name: 'hexagram-history',
    titles: [journalTitle({ consultations: 0, unreadable: 0 })],
    touched: ['Consultation Store'],
  },
  { name: 'hexagram-random', titles: [automaticViewerTitle], touched: [] },
  { name: 'hexagram-interactive', titles: [virtualViewerTitle], touched: [] },
  { name: 'hexagram-manual', titles: [physicalViewerTitle], touched: [] },
  {
    name: 'hexagram-playground',
    titles: [playgroundTitle],
    touched: ['Scripture Catalogue'],
  },
]

/** The exit line and the JSON list after it, split from what came before. */
function lastTwoLines(stdout: string): {
  readonly drawn: string
  readonly exitLine: string
  readonly touched: unknown
} {
  const lines = stdout.split('\n')
  // The last write ends with a newline, so the last element is empty.
  expect(lines.at(-1)).toBe('')
  const parsed: unknown = JSON.parse(lines.at(-2) ?? '')
  return {
    drawn: lines.slice(0, -3).join('\n'),
    exitLine: lines.at(-3) ?? '',
    touched: parsed,
  }
}

describe('each full-screen command drawn as its root script draws it', () => {
  it.each(screens)(
    '$name draws its first screen, then a SIGINT quits it with exit 0',
    async ({ name }) => {
      const ended = await fromTheRoot(firstFrame, name)
      // Ink shows the cursor again on stderr too as the process exits.
      expect(ended.stderr.replaceAll(showCursor, '')).toBe('')
      expect(lastTwoLines(ended.stdout).exitLine).toBe('exit 0')
      expect(ended.code).toBe(0)
    },
  )

  it.each(screens)(
    '$name draws on the alternate screen, with its title',
    async ({ name, titles }) => {
      const ended = await fromTheRoot(firstFrame, name)
      const { drawn } = lastTwoLines(ended.stdout)
      expect(drawn).toContain(alternateScreen)
      for (const title of titles) expect(drawn).toContain(title)
    },
  )

  it.each(screens)(
    '$name touches no port but those its first screen reads, the empty Journal listed and the bundled Catalogue; no Journal folder is made',
    async ({ name, touched: expected }) => {
      const ended = await fromTheRoot(firstFrame, name)
      const { touched } = lastTwoLines(ended.stdout)
      expect(touched).toEqual(expected)
      expect(existsSync(noJournal)).toBe(false)
    },
  )

  it('neither harness names processPorts, the real ports', () => {
    for (const harness of [firstFrame, plainFromTheRoot])
      expect(readFileSync(harness, 'utf8')).not.toContain('processPorts')
  })
})

/** The kept line, on stderr, for a Consultation kept under `no-journal`. */
function keptLine(consultation: CastConsultation): string {
  return `${consultationKeptLine(
    path.join(noJournal, consultationFileName(consultation)),
    paletteFor(true),
  )}\n`
}

describe('the plain path of each casting command, run from the root', () => {
  it.each([
    {
      name: 'hexagram-random',
      input: `${xZhiX.query}\n`,
      fixture: 'plain-cast-x-zhi-x.txt',
      expected: expectedAutomatic(),
    },
    {
      name: 'hexagram-interactive',
      input: [allMoving.query, ...allMovingPicks.map(String)]
        .map((each) => `${each}\n`)
        .join(''),
      fixture: 'plain-cast-all-moving.txt',
      expected: expectedVirtual(),
    },
  ])(
    '$name: stdout the Readout fixture, stderr ending in the kept line, exit 0',
    async ({ name, input, fixture, expected }) => {
      const ended = await fromTheRoot(plainFromTheRoot, name, input)
      expect(ended.stdout).toBe(`${readoutFixture(fixture)}\nexit 0\n`)
      expect(ended.stderr.endsWith(keptLine(expected))).toBe(true)
      expect(ended.code).toBe(0)
      expect(existsSync(noJournal)).toBe(false)
    },
  )
})
