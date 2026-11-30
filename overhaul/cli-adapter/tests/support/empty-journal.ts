import type { ConsultationStore } from '@hexagram/application/consultation-store'

// A Consultation Store that holds an empty Journal and nothing else: its
// `list` answers no Consultation and no Unreadable file, and any other use
// throws. Each use is recorded as `Consultation Store`, so a row can count
// how often `hexagram-history` lists the Journal and prove it went no
// further. No Journal folder is read or written.

export function emptyJournalStore(touched: string[]): ConsultationStore {
  const untouched = (): never => {
    touched.push('Consultation Store')
    throw new Error('the run used more of the empty Journal than its listing')
  }
  return {
    list: () => {
      touched.push('Consultation Store')
      return Promise.resolve({ consultations: [], unreadable: [] })
    },
    keep: untouched,
    get: untouched,
    remove: untouched,
    deletionRecords: untouched,
  }
}
