import type { Command } from '#src/commands/entry-point.js'
import {
  endWith,
  fullScreenOnlyMode,
  parseOptions,
  readingPreferenceRules,
  terminalRefusal,
  wholeNumber,
  type OptionRules,
} from '#src/commands/frame.js'
import { manualFullScreenRun } from '#src/commands/manual-full-screen.js'
import { checkedReadingPreference } from '#src/commands/reading-preference-options.js'
import { defaultPhysicalPace } from '#src/viewer/playback-pace.js'
import { transcriptionMinimumRows } from '#src/viewer/transcription-rows.js'

const rules = {
  '--wrap-width': { value: 'whole number' },
  '--manual-reveal-ms': { value: 'whole number' },
  ...readingPreferenceRules,
} as const satisfies OptionRules

/** The one line `hexagram-manual` prints to stderr on an unknown option or a bad value. */
export const usage =
  'usage: hexagram-manual [--wrap-width <n>] [--manual-reveal-ms <n>] [--script traditional|simplified] [--translation <edition>]... [--commentary <work>]... [--yilin]'

/** `hexagram-manual`: cast with Physical Division. */
export const run: Command = async (argv, io, ports) => {
  const given = parseOptions(argv, rules)
  if (given === undefined) return endWith(io, usage)
  const preference = await checkedReadingPreference(
    io,
    ports,
    { name: 'hexagram-manual', usage },
    given,
  )
  if (typeof preference === 'number') return preference
  const mode = fullScreenOnlyMode(io)
  if (mode === undefined) return endWith(io, terminalRefusal('hexagram-manual'))
  if (io.rows !== undefined && io.rows < transcriptionMinimumRows) {
    return endWith(
      io,
      `hexagram-manual needs a terminal at least ${transcriptionMinimumRows} rows tall; yours is ${io.rows}`,
    )
  }
  const ended = await manualFullScreenRun(io, ports, preference, {
    mode,
    wrapWidth: wholeNumber(given, '--wrap-width') ?? 120,
    pace: {
      revealMs:
        wholeNumber(given, '--manual-reveal-ms') ??
        defaultPhysicalPace.revealMs,
    },
  })
  return ended.exitCode
}
