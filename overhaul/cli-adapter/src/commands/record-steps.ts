import { consultationReadoutFor } from '@hexagram/application/consultation-readout'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import {
  CatalogueFailureError,
  namingCatalogueFailure,
} from '#src/commands/catalogue-failure.js'
import type { CommandPorts } from '#src/commands/entry-point.js'
import {
  JournalFailureError,
  useCases,
} from '#src/commands/maintenance-runs.js'
import { keptFile } from '#src/commands/plain-casting.js'
import {
  namingRandomSourceFailure,
  RandomSourceFailureError,
} from '#src/commands/random-source-failure.js'
import { inkSections } from '#src/readout/ink-sections.js'
import type { RecordSteps } from '#src/viewer/record-stages.js'

/**
 * Recording's steps over the ports, through the composition root, from
 * `hexagram-history`'s list or Home alike: a Record's Readout from the
 * form's fields through use case 3 and the Catalogue, before anything is
 * kept; keeping it through use case 2 as built, a new Consultation Id at
 * each call, and the file by the Store's file name in the Journal's
 * folder, `keptFile`, read only once kept. A Store failure is `not kept`;
 * every other port's failure is named as `RecordFailure` has it.
 */
export function recordSteps(
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): RecordSteps {
  const scriptureCatalogue = namingCatalogueFailure(ports.scriptureCatalogue)
  // The four ports one by one: spreading `ports` would read the Journal's
  // folder, which recording reads only once a Consultation is kept.
  const cli = useCases({
    scriptureCatalogue,
    randomSource: namingRandomSourceFailure(ports.randomSource),
    consultationStore: ports.consultationStore,
    clock: ports.clock,
  })
  return {
    recordReadout: async (entry) => {
      try {
        // The Readout reads no Consultation Id, so it is built before use
        // case 2 gives the Recorded Consultation one.
        const readout = await consultationReadoutFor(
          { scriptureCatalogue },
          { origin: 'recorded', ...entry },
          preference,
        )
        return { outcome: 'built', sections: inkSections(readout, { colour }) }
      } catch (error) {
        if (error instanceof CatalogueFailureError)
          return { outcome: 'failed', failure: 'catalogue' }
        throw error
      }
    },
    record: async (entry) => {
      let consultation: RecordedConsultation
      try {
        consultation = await cli.recordConsultation(
          entry.query,
          entry.divinedAt,
          entry.transformation,
        )
      } catch (error) {
        if (error instanceof JournalFailureError) return { outcome: 'not kept' }
        // Building the Id reads only the Clock besides the Random Source,
        // whose failures are named, so any other failure is the Clock's.
        return {
          outcome: 'failed',
          failure:
            error instanceof RandomSourceFailureError
              ? 'random source'
              : 'clock',
        }
      }
      return {
        outcome: 'kept',
        consultation,
        file: keptFile(ports, consultation),
      }
    },
  }
}
