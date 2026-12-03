/*
 * What of Home's content a terminal has room for (CLI manual, section 6.2,
 * and the preamble's Home bullets). A short terminal leaves out, in turn:
 * the wordmark; the blank rows between blocks, down to one; the divider
 * and the English tagline; the names; the Chinese name and tagline with
 * their gap; the banner's Lines with theirs. The menu always stays, and
 * past that last step is cut at its bottom. A narrow terminal leaves out
 * only the wordmark, which is never cut: the other rows are cut by the
 * screen.
 */

/** Which of Home's blocks and rows are drawn, and the blank rows between blocks. */
export interface HomeFit {
  readonly sealAndMotto: boolean
  readonly dividerAndTagline: boolean
  readonly wordmark: boolean
  readonly lines: boolean
  readonly names: boolean
  readonly gap: 1 | 2
}

/** The rows each part takes, the names aside. */
const counts = {
  sealAndMotto: 2,
  dividerAndTagline: 2,
  wordmark: 4,
  lines: 6,
  menu: 6,
} as const

const whole: HomeFit = {
  sealAndMotto: true,
  dividerAndTagline: true,
  wordmark: true,
  lines: true,
  names: true,
  gap: 2,
}

/** What each step leaves out on top of the step before. */
const drops: readonly Partial<HomeFit>[] = [
  {},
  { wordmark: false },
  { gap: 1 },
  { dividerAndTagline: false },
  { names: false },
  { sealAndMotto: false },
  { lines: false },
]

const steps: HomeFit[] = []
for (const drop of drops) steps.push({ ...(steps.at(-1) ?? whole), ...drop })

/** The rows `fit` takes, with `nameRows` rows of names. */
function homeHeight(fit: HomeFit, nameRows: number): number {
  const identity =
    (fit.sealAndMotto ? counts.sealAndMotto : 0) +
    (fit.dividerAndTagline ? counts.dividerAndTagline : 0) +
    (fit.wordmark ? counts.wordmark : 0)
  const banner = fit.lines ? counts.lines + (fit.names ? nameRows : 0) : 0
  const gaps = [identity, banner].filter((rows) => rows > 0).length * fit.gap
  return identity + banner + gaps + counts.menu
}

/**
 * The first step that fits `rows` rows, or the last, which the screen
 * then cuts at its bottom. The wordmark is left out of every step when
 * it is wider than `columns`.
 */
export function homeFit(
  rows: number,
  columns: number,
  wordmarkColumns: number,
  nameRows: number,
): HomeFit {
  const narrow = wordmarkColumns > columns
  const fitting = narrow
    ? steps.map((step) => ({ ...step, wordmark: false }))
    : steps
  return (
    fitting.find((step) => homeHeight(step, nameRows) <= rows) ??
    fitting.at(-1) ??
    whole
  )
}
