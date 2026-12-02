import type { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

// Each full-screen command drawn as its root script draws it: a real
// process started from the repository root with tsx as a loader and the
// `source` condition, as `cutover.test.ts` pins the six scripts, so tsx
// compiles the Viewers' `.tsx` as a bin's run gets them, never as vitest
// does. The process's own io and mount draw the command's first screen on
// its pipes dressed as a terminal (`first-frame-from-the-root.ts`); a
// SIGINT then quits it. A screen that fails to draw ends with Ink's own
// error, the run never hears, and Node exits 13 on the unsettled wait.
// No port is real, so no row reaches a Journal.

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

function drawnFromTheRoot(name: string): Promise<Ended> {
  const childEnv: NodeJS.ProcessEnv = { ...process.env }
  delete childEnv.NO_COLOR
  delete childEnv.FORCE_COLOR
  delete childEnv.CI
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--conditions=source', firstFrame, name],
      {
        cwd: repositoryRoot,
        env: childEnv,
        // stdin stays open, as a terminal's does, so no row ends by it.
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

const showCursor = '\u001B[?25h'

const names = [
  'hexagram',
  'hexagram-history',
  'hexagram-random',
  'hexagram-interactive',
  'hexagram-manual',
  'hexagram-playground',
] as const

describe('each full-screen command drawn as its root script draws it', () => {
  it.each(names)(
    '%s draws its first screen, then a SIGINT quits it with exit 0',
    async (name) => {
      const ended = await drawnFromTheRoot(name)
      // Ink shows the cursor again on stderr too as the process exits.
      expect(ended.stderr.replaceAll(showCursor, '')).toBe('')
      expect(ended.stdout.endsWith('\nexit 0\n')).toBe(true)
      expect(ended.code).toBe(0)
    },
  )
})
