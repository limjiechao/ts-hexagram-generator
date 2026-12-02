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
