import type { MountFullScreen } from '#src/commands/full-screen.js'

/**
 * The mount of a test terminal no full-screen run may reach: a command
 * that mounts a Viewer on it throws.
 */
export const noFullScreen: MountFullScreen = () => {
  throw new Error('a full-screen Viewer was mounted')
}
