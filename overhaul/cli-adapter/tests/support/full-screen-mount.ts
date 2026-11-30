import { render } from 'ink-testing-library'
import { cloneElement } from 'react'
import { vi } from 'vitest'

import type { FullScreen, MountFullScreen } from '#src/commands/full-screen.js'

import { plainFrame, resize } from './ink-terminal.js'
import { waitFor } from './ink-waits.js'

// A terminal a full-screen command mounts its Viewer on, in process: each
// mount is recorded with the mode the command chose and drawn by
// ink-testing-library at the size a test names, never on the process's
// own terminal. The Viewer is given the ADR-0012 witnesses, `onReady`,
// `onRoundReady`, `onConfirmationReady`, for `hexagram-history`'s
// screens, `onScreenReady`, and for `hexagram-playground`'s,
// `onReadoutShown`, so a test waits for a key handler before each key it
// sends.

/** One Viewer the command mounted. */
export interface MountedScreen {
  readonly mode: FullScreen['mode']
  readonly stdin: { readonly write: (data: string) => void }
  /** The last frame, without its escape codes. */
  readonly plain: () => string
  /** The last frame as drawn, escape codes and all. */
  readonly frame: () => string
  readonly resizeTo: (columns: number, rows: number) => void
  /**
   * Draws the Viewer again with these props over the command's own, as a
   * parent's re-render would, so a row can make the drawn Viewer fail.
   */
  readonly rerenderWith: (props: object) => void
  readonly onReady: ReturnType<typeof vi.fn>
  readonly onRoundReady: ReturnType<typeof vi.fn>
  readonly onConfirmationReady: ReturnType<typeof vi.fn>
  /**
   * `hexagram-history`'s screens: called each time an opened Readout has
   * its keys, and each time the list has them again after it.
   */
  readonly onScreenReady: ReturnType<typeof vi.fn>
  /**
   * `hexagram-playground`'s screen: called each time a Readout built after
   * a change is drawn.
   */
  readonly onReadoutShown: ReturnType<typeof vi.fn>
  /** Whether the command has taken the Viewer down. */
  readonly unmounted: () => boolean
}

export interface RecordingMount {
  readonly mount: MountFullScreen
  /** Every Viewer mounted, in order. */
  readonly screens: readonly MountedScreen[]
  /** Waits for the first Viewer to be mounted. */
  readonly mounted: () => Promise<MountedScreen>
  /** Takes down any Viewer the command left mounted; for `afterEach`. */
  readonly cleanUp: () => void
}

/** What a witness does besides recording its call, when a row says so. */
export interface WitnessOverrides {
  readonly onRoundReady?: () => void
  readonly onConfirmationReady?: () => void
}

/**
 * A recording mount at `columns` by `rows`. `log`, when given, gets
 * `unmounted` as each Viewer is taken down, so a test can order it among
 * the lines the command writes. `overrides` give a witness its own body,
 * such as one that throws, so a row can make the drawn Viewer fail.
 */
export function recordingMount(
  size: { readonly columns: number; readonly rows: number },
  log?: string[],
  overrides: WitnessOverrides = {},
): RecordingMount {
  const screens: MountedScreen[] = []
  const instances: ReturnType<typeof render>[] = []
  const mount: MountFullScreen = ({ mode, viewer }) => {
    const witnesses = {
      onReady: vi.fn(),
      onRoundReady: vi.fn(overrides.onRoundReady),
      onConfirmationReady: vi.fn(overrides.onConfirmationReady),
      onScreenReady: vi.fn(),
      onReadoutShown: vi.fn(),
    }
    const instance = render(cloneElement(viewer, witnesses))
    instances.push(instance)
    let unmounted = false
    // ink-testing-library's terminal is 100 columns with no rows; once the
    // Viewer listens for a resize, it is given the size the test names.
    waitFor(() => {
      if (unmounted) return
      if (instance.stdout.listenerCount('resize') === 0)
        throw new Error('nothing listens for the terminal being resized')
      resize(instance.stdout, size.columns, size.rows)
    }).catch(() => {})
    screens.push({
      mode,
      stdin: instance.stdin,
      plain: () => plainFrame(instance.lastFrame() ?? ''),
      frame: () => instance.lastFrame() ?? '',
      resizeTo: (columns, rows) => {
        resize(instance.stdout, columns, rows)
      },
      rerenderWith: (props) => {
        const merged = { ...witnesses, ...props }
        instance.rerender(cloneElement(viewer, merged))
      },
      ...witnesses,
      unmounted: () => unmounted,
    })
    return {
      unmount: () => {
        if (!unmounted) {
          unmounted = true
          instance.unmount()
          log?.push('unmounted')
        }
        return Promise.resolve()
      },
    }
  }
  return {
    mount,
    screens,
    mounted: () =>
      waitFor(() => {
        const [first] = screens
        if (first === undefined) throw new Error('no Viewer is mounted')
        return first
      }),
    cleanUp: () => {
      for (const instance of instances.splice(0)) instance.unmount()
    },
  }
}
