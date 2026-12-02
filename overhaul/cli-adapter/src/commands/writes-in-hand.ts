/**
 * What a full-screen run that keeps Consultations waits on before it
 * takes its screen down (CLI manual, section 6.1): a keep owed, since a
 * Readout being built always leads to one, and each write running. Once
 * the screen has gone, by itself or failing as it was drawn, no keep
 * starts, so none is owed; a write already running still completes.
 * Once the screens have ended, they run no more steps, so nothing is
 * owed either.
 */
export function writesInHand(): {
  /** A Readout is being built: a keep is owed. */
  readonly owe: () => void
  /** The Readout being built leads to no keep after all. */
  readonly owedNoMore: () => void
  /**
   * Runs `keep` as a write, the keep owed with it. Once the screen has
   * gone it is refused, and nothing is counted, started or changed.
   */
  readonly keep: <Result>(keep: () => Promise<Result>) => Promise<Result>
  /** Runs `write` as a write, counted until it settles. */
  readonly write: <Result>(write: () => Promise<Result>) => Promise<Result>
  /** Resolves once no write is running or owed. */
  readonly idle: () => Promise<void>
  /** The screens have ended. */
  readonly stop: () => void
  /** The screen has gone, by itself or failing as it was drawn. */
  readonly screenGone: () => void
  /** Whether the screen has gone, by itself or failing as it was drawn. */
  readonly hasGone: () => boolean
} {
  let owed = false
  let writing = 0
  let stopped = false
  let gone = false
  let waiting: (() => void)[] = []
  const isIdle = (): boolean => stopped || ((!owed || gone) && writing === 0)
  const wake = (): void => {
    if (!isIdle()) return
    const woken = waiting
    waiting = []
    for (const resolve of woken) resolve()
  }
  const write = async <Result>(run: () => Promise<Result>): Promise<Result> => {
    writing += 1
    try {
      return await run()
    } finally {
      writing -= 1
      wake()
    }
  }
  return {
    owe: () => {
      owed = true
    },
    owedNoMore: () => {
      owed = false
      wake()
    },
    keep: (run) => {
      if (gone)
        return Promise.reject(new Error('the screen has gone; no keep starts'))
      owed = false
      return write(run)
    },
    write,
    idle: () =>
      isIdle()
        ? Promise.resolve()
        : new Promise((resolve) => {
            waiting.push(resolve)
          }),
    stop: () => {
      stopped = true
      wake()
    },
    screenGone: () => {
      gone = true
      wake()
    },
    hasGone: () => gone,
  }
}
