import { consultationReadoutFor } from '@hexagram/application/consultation-readout'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { describe, expect, it } from 'vitest'

import { inkSections } from '#src/readout/ink-sections.js'

import { inkSectionsFixture, readoutCases } from './support/readout-cases.js'

// The Ink section strings' exact bytes (ADR-0013), compared with the
// fixtures derived from today's Ink sections: the Query, then one
// string per tab, the Emerging Hexagram tab always present and closing with
// the list of Editions. Each Readout is gathered through the bundled
// Catalogue with the default Reading Preference.

const ports = { scriptureCatalogue: bundledScriptureCatalogue }

describe('inkSections over the fixtures', () => {
  for (const { name, consultation, inkWithoutColour } of readoutCases) {
    it(`${name}, with colour`, async () => {
      const readout = await consultationReadoutFor(
        ports,
        consultation,
        defaultReadingPreference,
      )
      expect(inkSections(readout, { colour: true })).toEqual(
        inkSectionsFixture(`ink-${name}.json`),
      )
    })

    if (inkWithoutColour)
      it(`${name}, without colour: no escape code, Moving Lines still marked ○ and ✕`, async () => {
        const readout = await consultationReadoutFor(
          ports,
          consultation,
          defaultReadingPreference,
        )
        const expected = inkSectionsFixture(`ink-${name}.no-colour.json`)
        const all = Object.values(expected).join('\n')
        expect(all).not.toContain('\u001B')
        expect(all).toMatch(/○|✕/u)
        expect(inkSections(readout, { colour: false })).toEqual(expected)
      })
  }
})
