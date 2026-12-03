import type { ScriptureCatalogue } from '@hexagram/application/scripture-catalogue'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'

// The bundled Catalogue, read-only, recorded as `Scripture Catalogue` the
// first time any lookup is used, and not again: a row's `touched` names
// each port a run reads, however many lookups `hexagram`'s Home makes for
// its banner's names (CLI manual, section 6.2).

export function recordedCatalogue(touched: string[]): ScriptureCatalogue {
  let recorded = false
  const record = (): void => {
    if (recorded) return
    recorded = true
    touched.push('Scripture Catalogue')
  }
  return {
    passageTexts: (...inputs) => {
      record()
      return bundledScriptureCatalogue.passageTexts(...inputs)
    },
    hexagramNames: (...inputs) => {
      record()
      return bundledScriptureCatalogue.hexagramNames(...inputs)
    },
    receivedSequenceNumber: (...inputs) => {
      record()
      return bundledScriptureCatalogue.receivedSequenceNumber(...inputs)
    },
    trigramNames: (...inputs) => {
      record()
      return bundledScriptureCatalogue.trigramNames(...inputs)
    },
    editions: (...inputs) => {
      record()
      return bundledScriptureCatalogue.editions(...inputs)
    },
  }
}
