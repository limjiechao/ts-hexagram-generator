import { setImmediate } from 'node:timers'

/**
 * How a full-screen run hears its screen go by itself (CLI manual, section
 * 6.1): `goneByItself`, handed to the mount, calls `gone` once, and only
 * while the run has not begun to take the screen down itself, so a mount
 * that reports late is never heard. `hasGone` tells the run, once its
 * screen is down, whether it went: a stream's ending that came first
 * never swallows the screen's failure.
 */
export function hearingTheScreen(gone: () => void): {
  readonly goneByItself: () => void
  /** Called as the run takes the screen down itself. */
  readonly takenDown: () => void
  readonly hasGone: () => boolean
} {
  let takenDown = false
  let hasGone = false
  return {
    goneByItself: () => {
      if (takenDown || hasGone) return
      hasGone = true
      gone()
    },
    takenDown: () => {
      takenDown = true
    },
    hasGone: () => hasGone,
  }
}

/**
 * Waits, once a stream has ended the run and no write is running or
 * owed, for the screens to report a failure they caught as they were
 * drawn meanwhile, so the run hears it before taking the screen down: the
 * screen line then still comes last, after the stream's line (CLI manual,
 * section 6.1). The screens report such a failure only as the write
 * settles, a few promise turns after the run's wait for it resolves. One
 * turn of the event loop is enough because Ink 7.0.3 renders in React's
 * legacy root, where the error boundary's `componentDidCatch` runs
 * synchronously in the commit, so the report is a chain of microtasks,
 * all drained before the next macrotask. Were the report ever delayed by
 * a macrotask, as under concurrent rendering, this wait would no longer
 * be enough.
 */
export async function failureCaughtMeanwhile(): Promise<void> {
  await new Promise((resolve) => {
    setImmediate(resolve)
  })
}
