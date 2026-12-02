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
 * section 6.1). A failure caught before the write settles is reported by
 * a chain of microtasks on the write's own promise; one thrown rendering
 * the screens' next update is caught synchronously, since Ink 7.0.3
 * renders in React's legacy root, where the error boundary's
 * `componentDidCatch` runs in the commit. Either way the report comes one
 * job after the run's wait for the write resolves, so one turn of the
 * event loop, which drains every microtask first, is enough. Under
 * concurrent rendering, where a render can be delayed by a macrotask, it
 * would no longer be.
 */
export async function failureCaughtMeanwhile(): Promise<void> {
  await new Promise((resolve) => {
    setImmediate(resolve)
  })
}
