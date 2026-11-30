import type { Command } from '#src/commands/entry-point.js'
import {
  endWith,
  fullScreenOnlyMode,
  parseOptions,
  readingPreferenceRules,
  terminalRefusal,
} from '#src/commands/frame.js'
import { playgroundFullScreenRun } from '#src/commands/playground-full-screen.js'
import { checkedReadingPreference } from '#src/commands/reading-preference-options.js'

/** The one line `hexagram-playground` prints to stderr on an unknown option or a bad value. */
export const usage =
  'usage: hexagram-playground [--script traditional|simplified] [--translation <edition>]... [--commentary <work>]... [--yilin]'

/** `hexagram-playground`: explore a Transformation. */
export const run: Command = async (argv, io, ports) => {
  const given = parseOptions(argv, readingPreferenceRules)
  if (given === undefined) return endWith(io, usage)
  // The options, the Reading Preference among them, are checked before the
  // terminal table chooses a mode, so a bad one is the usage line anywhere.
  const preference = await checkedReadingPreference(
    io,
    ports,
    { name: 'hexagram-playground', usage },
    given,
  )
  if (typeof preference === 'number') return preference
  const mode = fullScreenOnlyMode(io)
  if (mode === undefined)
    return endWith(io, terminalRefusal('hexagram-playground'))
  const ended = await playgroundFullScreenRun(io, ports, preference, mode)
  return ended.exitCode
}
