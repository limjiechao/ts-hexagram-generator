import process from 'node:process'
import { setTimeout } from 'node:timers'

import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import { useApp } from 'ink'
import {
  createElement,
  useEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'

import type { CommandIo } from '#src/commands/entry-point.js'
import type { MountFullScreen } from '#src/commands/full-screen.js'
import { run as playgroundRun } from '#src/commands/hexagram-playground.js'
import { processIo } from '#src/process-adapters.js'

import { untouchedPorts } from './untouched-ports.js'

// Run as its own process by `screen-crash.test.tsx`, never by vitest.
// `hexagram-playground` runs on the process's own io and its real mount,
// Ink's `render`, as a bin's run does; only the process's pipes are
// dressed as a terminal 120 columns by 40 rows. The Viewer is wrapped, in
// this test code alone, in an element outside the Viewer's own boundary
// that makes Ink close the screen by itself, as the second argument says:
// `first`, a throw as the screen is first drawn; `later`, a throw once it
// has been drawn; `exit`, Ink's own `exit` with no error. Nothing quits
// the run: it must hear the screen go. Its exit code is then written on
// stdout, then every port use as a JSON list. Should the run never hear,
// nothing keeps the process alive and Node ends it with exit 13. The
// Catalogue is the bundled one, read-only and unrecorded; every other port
// fails if touched, the Journal folder among them, so no Journal is read
// or written.

const how = process.argv[2] ?? ''
if (!['first', 'later', 'exit'].includes(how))
  throw new Error(`no way for the screen to go: ${how}`)

const failure = new Error('an invented failure outside the Viewer')

function ThrowsFirst(): ReactNode {
  throw failure
}

function ThrowsLater({ children }: { readonly children: ReactNode }) {
  const [thrown, setThrown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => {
      setThrown(true)
    }, 200)
    return () => {
      clearTimeout(timer)
    }
  }, [])
  if (thrown) throw failure
  return children
}

function ExitsLater({ children }: { readonly children: ReactNode }) {
  const { exit } = useApp()
  useEffect(() => {
    const timer = setTimeout(() => {
      exit()
    }, 200)
    return () => {
      clearTimeout(timer)
    }
  }, [exit])
  return children
}

function wrapped(viewer: ReactElement): ReactElement {
  switch (how) {
    case 'first':
      return createElement(ThrowsFirst)
    case 'later':
      return createElement(ThrowsLater, null, viewer)
    default:
      return createElement(ExitsLater, null, viewer)
  }
}

for (const output of [process.stdout, process.stderr])
  Object.assign(output, { isTTY: true, columns: 120, rows: 40 })
Object.assign(process.stdin, {
  isTTY: true,
  setRawMode: () => process.stdin,
})

const io = processIo(process)
const real = io.mountFullScreen
const mountFullScreen: MountFullScreen = (screen, goneByItself) =>
  real({ ...screen, viewer: wrapped(screen.viewer) }, goneByItself)
const wrappedIo: CommandIo = { ...io, mountFullScreen }

const touched: string[] = []
const ports = untouchedPorts(touched, {
  scriptureCatalogue: bundledScriptureCatalogue,
})
const exitCode = await playgroundRun([], wrappedIo, ports)
process.stdout.write(`\nexit ${String(exitCode)}\n`)
process.stdout.write(`${JSON.stringify(touched)}\n`)
