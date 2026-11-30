import type { CommandIo } from '#src/commands/entry-point.js'
import {
  stdinUnreadableLine,
  stdoutUnwritableLine,
  type FullScreenCastingCommand,
} from '#src/commands/plain-casting-wording.js'

/**
 * What a full-screen run hears from the terminal's streams while its
 * screen is up: stdin's end or error, and stdout's error, each end the run
 * with its line; a stderr error is heard and ignored, since there is
 * nowhere left to say so. Unheard, a stream's error would end the process.
 * stdin's bytes are the screen's, so no `data` listener is added here.
 */
export function watchingStreams(
  io: CommandIo,
  command: FullScreenCastingCommand | 'hexagram-history',
  ends: (line: string) => void,
): { readonly release: () => void } {
  const onStdin = (): void => {
    ends(stdinUnreadableLine(command))
  }
  const onStdoutError = (): void => {
    ends(stdoutUnwritableLine(command))
  }
  io.stdin.on('end', onStdin)
  io.stdin.on('error', onStdin)
  io.stdout.on('error', onStdoutError)
  io.stderr.on('error', heardAndIgnored)
  return {
    release: () => {
      io.stdin.off('end', onStdin)
      io.stdin.off('error', onStdin)
      io.stdout.off('error', onStdoutError)
      io.stderr.off('error', heardAndIgnored)
    },
  }
}

/** A stderr error's listener: there is nowhere left to say so. */
function heardAndIgnored(): void {}
