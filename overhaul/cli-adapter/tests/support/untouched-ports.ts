import type { Clock } from '@hexagram/application/clock'
import type { ConsultationStore } from '@hexagram/application/consultation-store'
import type { RandomSource } from '@hexagram/application/random-source'
import type { ScriptureCatalogue } from '@hexagram/application/scripture-catalogue'

import type { CommandPorts } from '#src/commands/entry-point.js'

// Ports that fail the row if touched: every use is recorded by port and
// throws, the Journal folder's read among them, save the ports a row
// gives in their place. No Journal folder is read or written.

export function untouchedPorts(
  touched: string[],
  given: Partial<
    Pick<CommandPorts, 'scriptureCatalogue' | 'clock' | 'randomSource'>
  > = {},
): CommandPorts {
  const untouched = (port: string) => (): never => {
    touched.push(port)
    throw new Error(`the run touched the ${port}`)
  }
  const scriptureCatalogue: ScriptureCatalogue = {
    passageTexts: untouched('Scripture Catalogue'),
    hexagramNames: untouched('Scripture Catalogue'),
    receivedSequenceNumber: untouched('Scripture Catalogue'),
    trigramNames: untouched('Scripture Catalogue'),
    editions: untouched('Scripture Catalogue'),
  }
  const consultationStore: ConsultationStore = {
    keep: untouched('Consultation Store'),
    list: untouched('Consultation Store'),
    get: untouched('Consultation Store'),
    remove: untouched('Consultation Store'),
    deletionRecords: untouched('Consultation Store'),
  }
  const randomSource: RandomSource = {
    integerBelow: untouched('Random Source'),
  }
  const clock: Clock = { now: untouched('Clock') }
  return {
    scriptureCatalogue: given.scriptureCatalogue ?? scriptureCatalogue,
    consultationStore,
    randomSource: given.randomSource ?? randomSource,
    clock: given.clock ?? clock,
    get journalFolder(): string {
      touched.push('Journal folder')
      throw new Error('the run read the Journal folder')
    },
    moveToLegacy: untouched('Markdown Consultation Store'),
    rerenderBodies: untouched('Markdown Consultation Store'),
    compilePdf: untouched('PDF compiler'),
  }
}
