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
import { homeFullScreenRun } from '#src/commands/home-full-screen.js'
import { checkedReadingPreference } from '#src/commands/reading-preference-options.js'
import {
  defaultPace,
  defaultPhysicalPace,
  defaultVirtualPace,
} from '#src/viewer/playback-pace.js'

const rules = {
  '--wrap-width': { value: 'whole number' },
  '--numeric-input': { value: 'flag' },
  '--slider-sweep-ms': { value: 'whole number' },
  '--cast-bounce-ms': { value: 'whole number' },
  '--cast-reveal-ms': { value: 'whole number' },
  '--manual-reveal-ms': { value: 'whole number' },
  '--banner-interval-ms': { value: 'whole number' },
  ...readingPreferenceRules,
} as const satisfies OptionRules

/** The one line `hexagram` prints to stderr on an unknown option or a bad value. */
export const usage =
  'usage: hexagram [--wrap-width <n>] [--numeric-input] [--slider-sweep-ms <n>] [--cast-bounce-ms <n>] [--cast-reveal-ms <n>] [--manual-reveal-ms <n>] [--banner-interval-ms <n>] [--script traditional|simplified] [--translation <edition>]... [--commentary <work>]... [--yilin]'

/** The banner's pace when `--banner-interval-ms` is not given. */
const defaultBannerIntervalMs = 2160

/** `hexagram`: Home. */
export const run: Command = async (argv, io, ports) => {
  const given = parseOptions(argv, rules)
  if (given === undefined) return endWith(io, usage)
  // The options, the Reading Preference among them, are checked before the
  // terminal table chooses a mode, so a bad one is the usage line anywhere.
  const preference = await checkedReadingPreference(
    io,
    ports,
    { name: 'hexagram', usage },
    given,
  )
  if (typeof preference === 'number') return preference
  const mode = fullScreenOnlyMode(io)
  if (mode === undefined) return endWith(io, terminalRefusal('hexagram'))
  // `--slider-sweep-ms` paces the slider of both casting items with one.
  const sliderSweepMs = wholeNumber(given, '--slider-sweep-ms')
  return homeFullScreenRun(io, ports, preference, {
    mode,
    numericInput: given.has('--numeric-input'),
    wrapWidth: wholeNumber(given, '--wrap-width') ?? 120,
    automaticPace: {
      sliderSweepMs: sliderSweepMs ?? defaultPace.sliderSweepMs,
      castBounceMs:
        wholeNumber(given, '--cast-bounce-ms') ?? defaultPace.castBounceMs,
      castRevealMs:
        wholeNumber(given, '--cast-reveal-ms') ?? defaultPace.castRevealMs,
    },
    virtualPace: {
      sliderSweepMs: sliderSweepMs ?? defaultVirtualPace.sliderSweepMs,
    },
    physicalPace: {
      revealMs:
        wholeNumber(given, '--manual-reveal-ms') ??
        defaultPhysicalPace.revealMs,
    },
    bannerIntervalMs:
      wholeNumber(given, '--banner-interval-ms') ?? defaultBannerIntervalMs,
  })
}
