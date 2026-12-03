import type {
  ConsultationReadout,
  TransformationReadout,
} from '@hexagram/presentation/readout'

import { paletteFor } from '#src/readout/palette.js'
import {
  tabSections,
  transformationSections,
} from '#src/readout/readout-sections.js'

/**
 * The strings the full-screen Readout shows in its four tabs, one for
 * each; the Query is no section, each Readout drawing it in its own Query
 * block above the tabs (CLI manual, section 5). The Emerging Hexagram tab
 * is always present, holding no passage for X之X; it ends with the Yilin
 * Verse when shown and the closing list of Editions with their Witnesses.
 * The Viewer wraps and scrolls them; their bytes are the fixtures'
 * (ADR-0013).
 */
export interface InkSections {
  readonly casting: string
  readonly transformation: string
  readonly standing: string
  readonly emerging: string
}

/**
 * The Ink section strings of a Consultation's Readout, each block of text
 * headed by its Edition's short name. With `colour` false, as under
 * `NO_COLOR`, they hold no escape codes, and every Moving Line is still
 * marked by text (ADR-0010).
 */
export function inkSections(
  readout: ConsultationReadout,
  options: { readonly colour: boolean },
): InkSections {
  return tabSections(readout, paletteFor(options.colour))
}

/**
 * The strings the Playground's Readout shows: a Transformation explored,
 * so no Casting tab, only the Transformation tab and the two Hexagram
 * tabs, each the same bytes a Consultation's Readout of that
 * Transformation shows in the same tab (ADR-0013), the Emerging Hexagram
 * tab ending as `InkSections`' does.
 */
export type ExploredSections = Omit<InkSections, 'casting'>

/**
 * The Ink section strings of a Transformation's Readout, as `inkSections`
 * builds a Consultation's, from the same section builders, so the two never
 * drift apart. With `colour` false they hold no escape codes, and every
 * Moving Line is still marked by text (ADR-0010).
 */
export function exploredInkSections(
  readout: TransformationReadout,
  options: { readonly colour: boolean },
): ExploredSections {
  return transformationSections(readout, paletteFor(options.colour))
}
