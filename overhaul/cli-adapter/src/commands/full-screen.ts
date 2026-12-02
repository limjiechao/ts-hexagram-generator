import { setImmediate } from 'node:timers'

import { render } from 'ink'
import type { ReactElement } from 'react'

import type { ExitCode } from '#src/commands/entry-point.js'
import type { Mode } from '#src/commands/frame.js'

/*
 * How a full-screen command draws its Viewer on the terminal. `CommandIo`'s
 * streams hold only what a command uses, so the process's own and a test's
 * fakes both fit them; Ink needs Node's streams, and no assertion may make
 * a fake one (ADR-0042's ban on type assertions). So the terminal brings
 * its own way to mount: the bin's draws with Ink on the process's streams,
 * a test's with `ink-testing-library`.
 */

/** What a full-screen command asks the terminal to draw. */
export interface FullScreen {
  /** The terminal table's mode the command chose (CLI manual, section 2). */
  readonly mode: Exclude<Mode, 'plain mode'>
  readonly viewer: ReactElement
}

/** A Viewer drawn on the terminal. */
export interface MountedFullScreen {
  /**
   * Takes the Viewer down and gives the terminal back: raw mode off, the
   * screen as it was before the Viewer. It resolves once that is written,
   * so a line on stderr after it is seen below the shell's history. Once
   * the screen has gone by itself, the terminal is already given back and
   * it resolves at once, never rejecting.
   */
  readonly unmount: () => Promise<void>
}

/**
 * Draws `screen`. `goneByItself` is called at most once, and only should
 * the screen go before `unmount` is called: Ink caught an error thrown
 * outside the screen's own boundary, or Ink closed it for any other
 * reason of its own. By then the terminal is given back. It is never
 * called for a screen taken down by `unmount`, nor as the process exits.
 * The run hears it as an ending, the screen failing (CLI manual, section
 * 6.1).
 */
export type MountFullScreen = (
  screen: FullScreen,
  goneByItself: () => void,
) => MountedFullScreen

/**
 * How a full-screen run ended, as Home needs to know it: its exit code,
 * and whether the user quit by `Ctrl+C` or a `SIGINT`, which quits Home
 * too, rather than by `Escape`, which returns to Home's menu (CLI manual,
 * section 6.2).
 *
 * What each run Home opens gives back: `randomFullScreenRun`,
 * `interactiveFullScreenRun`, `manualFullScreenRun`,
 * `historyFullScreenRun`, `playgroundFullScreenRun` and
 * `recordFullScreenRun`. Each command's own `run` gives back
 * `exitCode` alone, so no command's ending changes. To know the key, each
 * quitting ending of the screens they mount, `AutomaticEnding`'s `quit`,
 * `abandoned`, `discarded` and `quit once kept`, `JournalEnding`'s and
 * `PlaygroundEnding`'s `quit`, carries `by: 'escape' | 'interrupt'`, a
 * `SIGINT` counting as `interrupt`.
 */
export interface FullScreenOutcome {
  readonly exitCode: ExitCode
  /**
   * True when the run ended because the user quit by `Ctrl+C` or a
   * `SIGINT`, confirmed where the screen asks first; false for `Escape`
   * and for every ending that is not the user's quit, a stream's or a
   * port's failure among them.
   */
  readonly interrupted: boolean
}

/**
 * The process's terminal: Ink's `render` on the process's stdin, stdout
 * and stderr, in the alternate screen, so the terminal's history comes
 * back when it ends. `Ctrl+C` reaches the Viewer as a key, since quitting
 * may need a confirmation (CLI manual, section 6.1), and the console is
 * left unpatched. It draws interactively even when `CI` is set, where Ink
 * on its own would draw only the last frame, since `hexagram-random` and
 * `hexagram-interactive` run full-screen with typed input under `CI`
 * (ADR-0010). Ink sets raw mode while a key handler is bound and follows
 * the terminal's resizes itself.
 *
 * The screen has gone by itself when Ink's exit promise settles, resolved
 * or rejected, before the run calls `unmount`: Ink's own error boundary
 * caught a throw, as the screen was first drawn or later, or something
 * called Ink's `exit`. A test mounts it in a spawned process, as a root
 * script runs a command; the rest is verified by reading Ink 7.0.3's
 * `render`, `unmount` and `waitUntilExit`.
 */
export function processMount(process: NodeJS.Process): MountFullScreen {
  return ({ viewer }, goneByItself) => {
    const instance = render(viewer, {
      stdin: process.stdin,
      stdout: process.stdout,
      stderr: process.stderr,
      interactive: true,
      alternateScreen: true,
      exitOnCtrlC: false,
      patchConsole: false,
    })
    let takenDown = false
    // One promise per instance: it settles once Ink has written its last
    // frame and left the alternate screen, however it came to exit.
    const exited = instance.waitUntilExit()
    const settled = (): void => {
      // Heard a turn later: as the process exits, signal-exit has Ink
      // settle the promise at once, and no later turn comes, so that exit
      // is never reported.
      setImmediate(() => {
        if (!takenDown) goneByItself()
      })
    }
    exited.then(settled, settled)
    return {
      unmount: async () => {
        takenDown = true
        instance.unmount()
        // Once the screen has gone, the promise may have rejected with
        // what Ink caught; the run has already heard it gone.
        await exited.catch(() => {})
      },
    }
  }
}
