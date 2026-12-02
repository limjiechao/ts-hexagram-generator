import { setImmediate } from 'node:timers'

import type { ConsultationStore } from '@hexagram/application/consultation-store'
import { expect } from 'vitest'

import type { CommandIo, CommandPorts } from '#src/commands/entry-point.js'
import type { ConfirmationWording } from '#src/viewer/viewer-wording.js'

import type { MountedScreen, RecordingMount } from './full-screen-mount.js'
import { waitFor, waitForReady } from './ink-waits.js'
import { emit, type Listener } from './scripted-terminal.js'

// What the casting commands' full-screen run tests share: a TTY whose
// streams a test drives, the Store's keep or remove held until a row
// releases it,
// the checks on what the run writes once its Viewer is taken down, and a
// way to make the drawn Viewer fail.

/** A step the test settles when it chooses. */
export interface Deferred {
  readonly promise: Promise<void>
  readonly settle: () => void
}

export function deferred(): Deferred {
  let settle: () => void = () => {}
  const promise = new Promise<void>((resolve) => {
    settle = resolve
  })
  return { promise, settle }
}

/**
 * The ports with the Store's keep held: `started` settles as a keep
 * begins, and the keep goes on to the real Store once `release` is called.
 */
export function withKeepHeld(ports: CommandPorts): {
  readonly ports: CommandPorts
  readonly started: Promise<void>
  readonly release: () => void
} {
  const started = deferred()
  const released = deferred()
  const store = ports.consultationStore
  const keep: ConsultationStore['keep'] = async (consultation) => {
    started.settle()
    await released.promise
    return store.keep(consultation)
  }
  return {
    ports: { ...ports, consultationStore: { ...store, keep } },
    started: started.promise,
    release: released.settle,
  }
}

/**
 * The ports with the Store's remove held: `started` settles as a deletion
 * begins, and it goes on to the real Store once `release` is called.
 */
export function withRemoveHeld(ports: CommandPorts): {
  readonly ports: CommandPorts
  readonly started: Promise<void>
  readonly release: () => void
} {
  const started = deferred()
  const released = deferred()
  const store = ports.consultationStore
  const remove: ConsultationStore['remove'] = async (record) => {
    started.settle()
    await released.promise
    return store.remove(record)
  }
  return {
    ports: { ...ports, consultationStore: { ...store, remove } },
    started: started.promise,
    release: released.settle,
  }
}

/**
 * A TTY whose streams the test drives: stdin can end or fail, stdout and
 * stderr can fail, and a SIGINT can come from outside the terminal's keys.
 * Its `mountFullScreen` is the recording mount's, which the run mounts its
 * Viewer on. What is written to stderr goes into `log` too, after any
 * `unmounted` the recording mount writes there, so the order of the two can
 * be checked.
 */
export function fullScreenTerminal(
  env: CommandIo['env'],
  screen: RecordingMount,
  log: string[],
): Terminal {
  const stdout: string[] = []
  const stderr: string[] = []
  const stdinEvents = {
    data: new Set<Listener>(),
    end: new Set<Listener>(),
    error: new Set<Listener>(),
  }
  const stdoutEvents = {
    resize: new Set<Listener>(),
    error: new Set<Listener>(),
  }
  const stderrEvents = {
    resize: new Set<Listener>(),
    error: new Set<Listener>(),
  }
  const interrupts = new Set<() => void>()
  let unheardErrors = 0
  const output = (
    chunks: string[],
    events: typeof stdoutEvents,
    written?: (chunk: string) => void,
  ) => ({
    isTTY: true,
    columns: 220,
    rows: 40,
    write: (chunk: string, callback?: (error?: Error | null) => void) => {
      chunks.push(chunk)
      written?.(chunk)
      if (callback !== undefined)
        setImmediate(() => {
          callback()
        })
      return true
    },
    on: (event: 'resize' | 'error', listener: Listener) => {
      events[event].add(listener)
    },
    off: (event: 'resize' | 'error', listener: Listener) => {
      events[event].delete(listener)
    },
  })
  const io: CommandIo = {
    stdin: {
      isTTY: true,
      setRawMode: () => {},
      on: (event: 'data' | 'end' | 'error', listener: Listener) => {
        stdinEvents[event].add(listener)
      },
      off: (event: 'data' | 'end' | 'error', listener: Listener) => {
        stdinEvents[event].delete(listener)
      },
      pause: () => {},
    },
    signals: {
      on: (_event: 'SIGINT', listener: () => void) => {
        interrupts.add(listener)
      },
      off: (_event: 'SIGINT', listener: () => void) => {
        interrupts.delete(listener)
      },
    },
    stdout: output(stdout, stdoutEvents),
    stderr: output(stderr, stderrEvents, (chunk) => {
      log.push(`stderr: ${chunk}`)
    }),
    isTTY: true,
    rows: 40,
    columns: 220,
    env,
    mountFullScreen: screen.mount,
  }
  const fail = (listeners: ReadonlySet<Listener>, error: Error): void => {
    if (!emit(listeners, [error])) unheardErrors += 1
  }
  return {
    io,
    log,
    stdout: () => stdout.join(''),
    stderr: () => stderr.join(''),
    endStdin: () => {
      emit(stdinEvents.end, [])
    },
    failStdin: (error: Error) => {
      fail(stdinEvents.error, error)
    },
    failStdout: (error: Error) => {
      fail(stdoutEvents.error, error)
    },
    failStderr: (error: Error) => {
      fail(stderrEvents.error, error)
    },
    interrupt: () => {
      for (const listener of Array.from(interrupts)) listener()
    },
    unheardErrors: () => unheardErrors,
    listening: () => ({
      stdinData: stdinEvents.data.size,
      stdinEnd: stdinEvents.end.size,
      stdinError: stdinEvents.error.size,
      stdoutError: stdoutEvents.error.size,
      stdoutResize: stdoutEvents.resize.size,
      stderrError: stderrEvents.error.size,
      stderrResize: stderrEvents.resize.size,
      interrupt: interrupts.size,
    }),
  }
}

/** The TTY a run is given, and what a test does to it and reads back. */
export interface Terminal {
  readonly io: CommandIo
  /** `unmounted`, and each stderr chunk as `stderr: <chunk>`, in order. */
  readonly log: readonly string[]
  readonly stdout: () => string
  readonly stderr: () => string
  readonly endStdin: () => void
  readonly failStdin: (error: Error) => void
  readonly failStdout: (error: Error) => void
  readonly failStderr: (error: Error) => void
  /** A SIGINT from outside the terminal's keys. */
  readonly interrupt: () => void
  /** How many stream errors were emitted with no listener to hear them. */
  readonly unheardErrors: () => number
  /** How many listeners the run has left on each stream and signal. */
  readonly listening: () => {
    readonly stdinData: number
    readonly stdinEnd: number
    readonly stdinError: number
    readonly stdoutError: number
    readonly stdoutResize: number
    readonly stderrError: number
    readonly stderrResize: number
    readonly interrupt: number
  }
}

/** Waits for a confirmation's wording and for its key handler's witness. */
export async function confirmationShown(
  viewer: MountedScreen,
  wording: ConfirmationWording,
): Promise<void> {
  await waitFor(() => {
    expect(viewer.plain()).toContain(wording.title)
    for (const row of wording.body) expect(viewer.plain()).toContain(row)
    expect(viewer.plain()).toContain(wording.prompt)
  })
  await waitForReady(viewer.onConfirmationReady)
}

/** Each stderr line in `log` comes after the Viewer is taken down. */
export function expectWrittenBelowTheScreen(terminal: Terminal): void {
  const unmounted = terminal.log.indexOf('unmounted')
  expect(unmounted).toBeGreaterThanOrEqual(0)
  for (const [at, entry] of terminal.log.entries())
    if (entry.startsWith('stderr: ')) expect(at).toBeGreaterThan(unmounted)
}

/**
 * Makes the run's Viewer fail as it is drawn: drawn again with a SIGINT
 * source whose `on` throws, an effect error its boundary reports as
 * `screen failed`.
 */
export function crashViewer(viewer: MountedScreen, error: Error): void {
  viewer.rerenderWith({
    signals: {
      on: () => {
        throw error
      },
      off: () => {},
    },
  })
}
