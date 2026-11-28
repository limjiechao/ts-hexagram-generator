import { setTimeout } from 'node:timers'

// Waiting on an Ink component under test (ADR-0012). A rendered frame
// proves a component has committed, not that its key handler is bound, so
// a test waits for an `onReady` witness before its first keystroke, and
// makes each assertion the condition it waits for, never a fixed delay.

/**
 * Yield to the event loop for one macrotask. Only between two
 * `stdin.write(...)` calls with no assertion between them, or before a
 * negative assertion that nothing changed; before a positive assertion,
 * use `waitFor` instead.
 */
export const yieldMacrotask = (ms = 50): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

interface WaitForOptions {
  /** Default 4 s. */
  readonly timeoutMs?: number
  /** Polling interval. Default 20 ms. */
  readonly intervalMs?: number
}

/**
 * Poll `predicate` until it returns (or stops throwing), every
 * `intervalMs` up to `timeoutMs`; rethrows the last error at the deadline.
 * Pass the assertion itself as the predicate:
 *
 *   await waitFor(() => expect(lastFrame()).toContain('READY'))
 */
export async function waitFor<T>(
  predicate: () => T | Promise<T>,
  { timeoutMs = 4000, intervalMs = 20 }: WaitForOptions = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  let lastError: unknown
  for (;;) {
    try {
      return await predicate()
    } catch (error) {
      lastError = error
    }
    if (Date.now() >= deadline)
      throw lastError ?? new Error(`waitFor timed out after ${timeoutMs}ms`)
    await new Promise((resolve) => {
      setTimeout(resolve, intervalMs)
    })
  }
}

interface MockLike {
  readonly mock: { readonly calls: readonly unknown[] }
}

/**
 * Wait for an `onReady` spy to have been called at least once, so the next
 * `stdin.write(...)` reaches the component's key handler.
 */
export async function waitForReady(
  spy: MockLike,
  options?: WaitForOptions,
): Promise<void> {
  await waitFor(() => {
    if (spy.mock.calls.length === 0)
      throw new Error('onReady has not been called yet')
  }, options)
}

/**
 * Let `count` slider ticks of `tickMs` pass, to drive a slider through
 * known states; never a wait between `stdin.write` and an assertion.
 */
export async function pumpSliderTick(
  count: number,
  tickMs = 50,
): Promise<void> {
  for (let tick = 0; tick < count; tick += 1)
    await new Promise((resolve) => {
      setTimeout(resolve, tickMs)
    })
}

/**
 * The slider cursor's 1-based position in a frame: the `█` cell between
 * the bar's borders `▕…▏`, for a slider whose minimum is 1. Null when the
 * frame holds no bar or no cursor.
 */
export function pickFromFrame(frame: string): number | null {
  for (const line of frame.split('\n')) {
    const start = line.indexOf('▕')
    const end = line.indexOf('▏')
    if (start === -1 || end === -1) continue
    const index = line.slice(start + 1, end).indexOf('█')
    return index === -1 ? null : index + 1
  }
  return null
}
