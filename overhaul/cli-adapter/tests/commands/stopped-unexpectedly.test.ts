import type { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  queryPrompt,
  welcomeText,
} from '#src/commands/plain-casting-wording.js'
import { paletteFor } from '#src/readout/palette.js'

// The bin-level net (CLI manual, section 6.1): any command, in plain mode
// too, that stops with nothing left to wait on before reaching an ending
// prints `<command>: stopped unexpectedly` and exits 1; no command ever
// exits 13. Each bin wraps its run in the net:
//
//   process.exitCode = await stoppedUnexpectedly('<command>', run(…), process)
//
// `stoppedUnexpectedly(command: string, running: Promise<ExitCode>,
// process: NodeJS.Process): Promise<ExitCode>`, from
// `#src/commands/stopped-unexpectedly.js`, resolves as `running` does and
// stays silent whenever the run reaches an ending; only a process ending
// with the run still pending gets its line, on stderr, and exit 1.
//
// A full-screen run whose loop drains with its screen up has an ending of
// its own: Ink closes the screen on its own, so the run prints `<command>:
// the screen failed` and exits 1, and the net says nothing.
//
// Every row spawns `drained-from-the-root.ts` from the repository root as
// a root script runs a bin, never a bin itself: no row reaches a keep or a
// Journal, and every port but the bundled Catalogue fails if touched. The
// harness writes the run's exit code, when it has one, then every port use
// as a JSON list as the process exits. The line names the bin's own
// command: `hexagram` for Home, whatever it opened.

const packageRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
)
const repositoryRoot = path.resolve(packageRoot, '..', '..')
const supportFolder = path.join(packageRoot, 'tests', 'support')
const harness = path.join(supportFolder, 'drained-from-the-root.ts')
/** The Journal folder the harness names but never creates. */
const noJournal = path.join(supportFolder, 'no-journal')

interface Ended {
  readonly stdout: string
  readonly stderr: string
  readonly code: number | null
}

/**
 * Runs the harness from the repository root as a root script runs a bin.
 * stdin is a pipe left open, as a terminal's is, so nothing ends a row by
 * it. `CI`, when asked for, gives the plain rows typed input and no
 * colour; the full-screen rows run without it, which would refuse them.
 */
function drained(
  how: string,
  name: string,
  options: { readonly ci: boolean },
): Promise<Ended> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env }
  delete childEnv.NO_COLOR
  delete childEnv.FORCE_COLOR
  delete childEnv.CI
  if (options.ci) childEnv.CI = 'true'
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--conditions=source', harness, how, name],
      {
        cwd: repositoryRoot,
        env: childEnv,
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
    child.on('close', (code) => {
      resolve({ stdout, stderr, code })
    })
  })
}

const line = (text: string): string => `${text}\n`
const stoppedLine = (name: string): string =>
  line(`${name}: stopped unexpectedly`)
const showCursor = '\u001B[?25h'

/** stdout's last line, the ports used, parsed; and the exit line before it. */
function endOfStdout(stdout: string): {
  readonly exitLine: string
  readonly touched: unknown
} {
  const lines = stdout.split('\n')
  // The last write ends with a newline, so the last element is empty.
  expect(lines.at(-1)).toBe('')
  const parsed: unknown = JSON.parse(lines.at(-2) ?? '')
  return { exitLine: lines.at(-3) ?? '', touched: parsed }
}

/**
 * What a plain run has written to stderr by the time it waits for the
 * Query; the net's line follows it, on a line of its own or straight
 * after the prompt.
 */
const beforeTheQuery: Readonly<Record<string, string>> = {
  'hexagram-random': queryPrompt,
  'hexagram-interactive': welcomeText(paletteFor(true)) + queryPrompt,
}

describe('a run that stops with nothing left to wait on', () => {
  it.each(['hexagram-random', 'hexagram-interactive'])(
    '%s --plain, its Query never read: stopped unexpectedly on stderr, exit 1, never 13',
    async (name) => {
      const ended = await drained('plain-drains', name, { ci: true })
      const prompted = beforeTheQuery[name] ?? ''
      expect(ended.stderr.startsWith(prompted)).toBe(true)
      expect([stoppedLine(name), `\n${stoppedLine(name)}`]).toContain(
        ended.stderr.slice(prompted.length),
      )
      // No exit line: the run never settled. Only the ports, as it exits.
      expect(ended.stdout).toBe('[]\n')
      expect(ended.code).toBe(1)
      expect(existsSync(noJournal)).toBe(false)
    },
  )

  it.each(['hexagram-history', 'hexagram'])(
    '%s, a run that never settles: stopped unexpectedly on stderr, exit 1, never 13',
    async (name) => {
      const ended = await drained('pending', name, { ci: true })
      expect(ended.stderr).toBe(stoppedLine(name))
      expect(ended.stdout).toBe('[]\n')
      expect(ended.code).toBe(1)
    },
  )
})

// Home is not among these: its banner's animation keeps the loop alive for
// as long as its screen is up, so its loop never drains there.
describe('a full-screen run whose loop drains with its screen up', () => {
  it.each([
    'hexagram-random',
    'hexagram-interactive',
    'hexagram-manual',
    'hexagram-playground',
  ])(
    '%s: the screen failed on stderr and nothing more, exit 1, never 13',
    async (name) => {
      const ended = await drained('screen-drains', name, { ci: false })
      // Ink shows the cursor again on stderr too as the screen closes.
      expect(ended.stderr.replaceAll(showCursor, '')).toBe(
        line(`${name}: the screen failed`),
      )
      const { exitLine, touched } = endOfStdout(ended.stdout)
      expect(exitLine).toBe('exit 1')
      expect(touched).toEqual([])
      expect(ended.code).toBe(1)
      expect(existsSync(noJournal)).toBe(false)
    },
  )
})

describe('a run that reaches its ending, then drains', () => {
  it('hexagram-random --plain, Ctrl+C at the Query prompt: the net says nothing, exit 0 unchanged', async () => {
    const ended = await drained('plain-quits', 'hexagram-random', { ci: true })
    expect(ended.stderr).toBe(line(queryPrompt))
    expect(ended.stdout).toBe('\nexit 0\n[]\n')
    expect(ended.code).toBe(0)
  })
})

const bins = [
  'hexagram',
  'hexagram-history',
  'hexagram-random',
  'hexagram-interactive',
  'hexagram-manual',
  'hexagram-playground',
] as const

describe('each bin wraps its run in the net, under its own name', () => {
  it.each(bins)('src/bin/%s.ts', (name) => {
    const source = readFileSync(
      path.join(packageRoot, 'src', 'bin', `${name}.ts`),
      'utf8',
    )
    expect(source).toMatch(
      /import \{ stoppedUnexpectedly \} from '#src\/commands\/stopped-unexpectedly\.js'/,
    )
    expect(source).toMatch(
      new RegExp(
        String.raw`process\.exitCode = await stoppedUnexpectedly\(\s*'${name}',\s*run\(`,
      ),
    )
  })
})
