import { consultationReadoutFor } from '@hexagram/application/consultation-readout'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'

import {
  CatalogueFailureError,
  namingCatalogueFailure,
} from '#src/commands/catalogue-failure.js'
import type { CommandPorts } from '#src/commands/entry-point.js'
import { keptFile } from '#src/commands/plain-casting.js'
import { namingRandomSourceFailure } from '#src/commands/random-source-failure.js'
import { composeCli } from '#src/composition-root.js'
import { inkSections } from '#src/readout/ink-sections.js'
import type { ShellSteps } from '#src/viewer/casting-viewer-shell.js'

/*
 * What the full-screen casting runs of `hexagram-random` and
 * `hexagram-interactive` share over the ports: the use cases they go
 * through, and the Readout and keep steps that follow the Casting whatever
 * its Division Method.
 */

/**
 * The use cases a full-screen casting run goes through, over the four
 * driven ports alone: the Journal's folder is read only once a keep names
 * its file, never before the Query is given. A Random Source failure is
 * named, so building can tell it from the Clock's.
 */
export function castingUseCases(
  ports: CommandPorts,
): ReturnType<typeof composeCli> {
  return composeCli({
    scriptureCatalogue: ports.scriptureCatalogue,
    consultationStore: ports.consultationStore,
    clock: ports.clock,
    randomSource: namingRandomSourceFailure(ports.randomSource),
  })
}

/**
 * The steps after the Casting is made, the same for every Division
 * Method: the Readout goes through use case 3 and the Catalogue, its
 * failures named; the keep through use case 1's keep, naming the file by
 * the Store's file name in the Journal's folder.
 */
export function readoutAndKeep(
  cli: Pick<ReturnType<typeof composeCli>, 'keepCastConsultation'>,
  ports: CommandPorts,
  preference: ReadingPreference,
  colour: boolean,
): ShellSteps {
  const scriptureCatalogue = namingCatalogueFailure(ports.scriptureCatalogue)
  return {
    readout: async (consultation) => {
      try {
        const readout = await consultationReadoutFor(
          { scriptureCatalogue },
          consultation,
          preference,
        )
        return { outcome: 'built', sections: inkSections(readout, { colour }) }
      } catch (error) {
        if (error instanceof CatalogueFailureError) return { outcome: 'failed' }
        throw error
      }
    },
    keep: async (consultation) => {
      try {
        await cli.keepCastConsultation(consultation)
      } catch {
        return { outcome: 'failed' }
      }
      return { outcome: 'kept', file: keptFile(ports, consultation) }
    },
  }
}
