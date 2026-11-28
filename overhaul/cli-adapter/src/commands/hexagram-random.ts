import type { Command } from '#src/commands/entry-point.js'
import {
  castingMode,
  endWith,
  parseOptions,
  readingPreferenceRules,
  type GivenOptions,
  type OptionRules,
} from '#src/commands/frame.js'
import { randomPlainRun } from '#src/commands/plain-casting.js'
import { randomFullScreenRun } from '#src/commands/random-full-screen.js'
import { checkedReadingPreference } from '#src/commands/reading-preference-options.js'
import { defaultPace } from '#src/viewer/playback-pace.js'

const rules = {
  '--plain': { value: 'flag', aliases: ['--no-ui'] },
  '--wrap-width': { value: 'whole number' },
  '--numeric-input': { value: 'flag' },
  '--slider-sweep-ms': { value: 'whole number' },
  '--cast-bounce-ms': { value: 'whole number' },
  '--cast-reveal-ms': { value: 'whole number' },
  ...readingPreferenceRules,
} as const satisfies OptionRules

/** The one line `hexagram-random` prints to stderr on an unknown option or a bad value. */
export const usage =
  'usage: hexagram-random [--plain | --no-ui] [--wrap-width <n>] [--numeric-input] [--slider-sweep-ms <n>] [--cast-bounce-ms <n>] [--cast-reveal-ms <n>] [--script traditional|simplified] [--translation <edition>]... [--commentary <work>]... [--yilin]'

/** `hexagram-random`: cast with Automatic Division. */
export const run: Command = async (argv, io, ports) => {
  const given = parseOptions(argv, rules)
  if (given === undefined) return endWith(io, usage)
  const preference = await checkedReadingPreference(
    io,
    ports,
    { name: 'hexagram-random', usage },
    given,
  )
  if (typeof preference === 'number') return preference
  const mode = castingMode(io, {
    plain: given.has('--plain'),
    numericInput: given.has('--numeric-input'),
  })
  if (mode === 'plain mode') return randomPlainRun(io, ports, preference)
  return randomFullScreenRun(io, ports, preference, {
    mode,
    wrapWidth: wholeNumber(given, '--wrap-width') ?? 120,
    pace: {
      sliderSweepMs:
        wholeNumber(given, '--slider-sweep-ms') ?? defaultPace.sliderSweepMs,
      castBounceMs:
        wholeNumber(given, '--cast-bounce-ms') ?? defaultPace.castBounceMs,
      castRevealMs:
        wholeNumber(given, '--cast-reveal-ms') ?? defaultPace.castRevealMs,
    },
  })
}

/** A whole-number option's value, undefined when it was not given. */
function wholeNumber(
  given: GivenOptions<typeof rules>,
  name:
    | '--wrap-width'
    | '--slider-sweep-ms'
    | '--cast-bounce-ms'
    | '--cast-reveal-ms',
): number | undefined {
  const [value] = given.get(name) ?? []
  return value === undefined ? undefined : Number(value)
}
