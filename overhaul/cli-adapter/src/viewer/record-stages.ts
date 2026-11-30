import type { Consultation } from '@hexagram/consultation-journal/consultation'
import type { ConsultationId } from '@hexagram/consultation-journal/consultation-id'
import type { UtcOffset } from '@hexagram/consultation-journal/divined-at'

import type { InkSections } from '#src/readout/ink-sections.js'
import {
  checkedRecord,
  hasEdits,
  openingDraft,
  type RecordDraft,
  type RecordEntry,
  type RecordRefusal,
} from '#src/viewer/record-flow.js'

/*
 * Recording a Consultation as a pure state machine (ADR-0009): the form,
 * its Readout and its keep (CLI manual, section 6.8), wherever the form is
 * reached from: `hexagram-history`'s list by `r`, or Home's Record item.
 * It calls no port and reads no clock or terminal size; the screen feeds
 * it events and runs the steps it asks for. Where the form was reached
 * from decides what leaving it does, so leaving is given back, not done.
 *
 * In order:
 *
 * 1. `recording`, the form; `Escape` or `Ctrl+C` on a form with anything
 *    in it asks `discardRecord` first. `Enter` checks it and, when every
 *    field passes, builds the Readout first, `building`, through use case
 *    3 and the Catalogue, from the form's fields; then, the Readout shown
 *    on its unlocked tabs, `keeping` keeps it through use case 2, which
 *    gives it its Consultation Id. As in the casting Viewers, the Readout
 *    comes first and the keep after it (CLI manual, section 6.1):
 *    - kept: `recorded`, its file named; `Escape` leaves, the Consultation
 *      kept;
 *    - not kept: `recorded` with the keep failed, the Readout still shown;
 *      `r` keeps it again through use case 2, so each try gives it a new
 *      Consultation Id; `Escape` or `Ctrl+C` asks `discardRecorded` first;
 *    - the Catalogue fails while the Readout is built: it is kept all the
 *      same, with no Readout to show.
 * 2. `Escape` on an untouched form leaves at once; `Ctrl+C` there, or on
 *    a Readout once kept, asks nothing, and quitting is the screen's.
 *    Under a confirmation, `Y` asked by `Escape` leaves, and asked by
 *    `Ctrl+C` quits, which the screen does.
 */

/** The record stages, from the form to the Readout once its keep settled. */
export type RecordStage =
  | {
      readonly stage: 'recording'
      readonly draft: RecordDraft
      /** The draft as the form opened, which `hasEdits` measures from. */
      readonly opening: RecordDraft
      readonly refusal: RecordRefusal | undefined
    }
  | { readonly stage: 'building'; readonly entry: RecordEntry }
  | {
      readonly stage: 'keeping'
      readonly entry: RecordEntry
      /**
       * The Readout shown while the keep runs; absent when the Catalogue
       * failed, the keep then running before the screens end.
       */
      readonly sections: InkSections | undefined
    }
  | {
      readonly stage: 'recorded'
      readonly entry: RecordEntry
      readonly sections: InkSections
      readonly keep:
        | {
            readonly outcome: 'kept'
            readonly consultation: Consultation
            readonly file: string
          }
        | { readonly outcome: 'failed' }
    }

/**
 * Which discard is open over a record stage, if any: `discardRecord` on
 * the form, `discardRecorded` on a Readout whose keep failed, each asked
 * by `Escape`, which confirmed leaves, or by `Ctrl+C`, which confirmed
 * quits.
 */
export type RecordConfirming =
  | 'none'
  | 'discard and go back'
  | 'discard and quit'

export type RecordEvent =
  | {
      readonly event: 'form edited'
      readonly edit: (draft: RecordDraft) => RecordDraft
    }
  | { readonly event: 'record entered' }
  | { readonly event: 'record built'; readonly sections: InkSections }
  | { readonly event: 'record catalogue failed' }
  | {
      readonly event: 'record kept'
      readonly consultation: Consultation
      readonly file: string
    }
  | { readonly event: 'record not kept' }
  /** `r` on a Readout whose keep failed. */
  | { readonly event: 'retry asked' }
  /** `Escape`. */
  | { readonly event: 'back' }
  /** `Ctrl+C`, or a `SIGINT` from outside. */
  | { readonly event: 'quit asked' }
  | { readonly event: 'confirmed' }
  | { readonly event: 'cancelled' }

/**
 * What an event does to a record stage: the stage it moves to, with the
 * confirmation open over it; or leaving, untouched or confirmed discarded,
 * `as it was`, or once kept, `kept`, naming the Consultation.
 */
export type RecordMove =
  | { readonly stage: RecordStage; readonly confirming: RecordConfirming }
  | { readonly left: 'as it was' }
  | { readonly left: 'kept'; readonly id: ConsultationId }

/** A port's failure that ends recording, as its line names it. */
export type RecordFailure =
  | { readonly failure: 'catalogue' }
  | { readonly failure: 'clock' }
  | { readonly failure: 'random source' }

/**
 * The steps recording runs over the ports, each settling with its
 * outcome; a port's failure that ends the screens is `failed` with what
 * failed, and an error that is no port's failure rejects.
 */
export interface RecordSteps {
  /**
   * The Readout of the Recorded Consultation the form's fields make,
   * through use case 3 and the Catalogue, before it is kept: the Readout
   * shows no Consultation Id, so it needs none yet.
   */
  readonly recordReadout: (
    entry: RecordEntry,
  ) => Promise<
    | { readonly outcome: 'built'; readonly sections: InkSections }
    | ({ readonly outcome: 'failed' } & RecordFailure)
  >
  /**
   * Use case 2 as built: one Clock read and the Random Source give a new
   * Consultation Id at each call, then the Store keeps it; with the file
   * it is kept in. `not kept` when the Store cannot be written.
   */
  readonly record: (entry: RecordEntry) => Promise<
    | {
        readonly outcome: 'kept'
        readonly consultation: Consultation
        readonly file: string
      }
    | { readonly outcome: 'not kept' }
    | ({ readonly outcome: 'failed' } & RecordFailure)
  >
}

/** The form as it opens, holding the Clock's `offset`. */
export function openingRecord(offset: UtcOffset): RecordStage {
  const opening = openingDraft(offset)
  return { stage: 'recording', draft: opening, opening, refusal: undefined }
}

/** The move an event makes; an event the stage does not take changes nothing. */
export function nextRecordStage(
  stage: RecordStage,
  confirming: RecordConfirming,
  event: RecordEvent,
): RecordMove {
  const unchanged: RecordMove = { stage, confirming }
  if (confirming !== 'none') {
    if (event.event === 'cancelled') return shown(stage)
    if (event.event === 'confirmed' && confirming === 'discard and go back')
      return { left: 'as it was' }
    return unchanged
  }
  switch (stage.stage) {
    case 'recording':
      return onForm(stage, event) ?? unchanged
    case 'building':
      if (event.event === 'record built')
        return shown({
          stage: 'keeping',
          entry: stage.entry,
          sections: event.sections,
        })
      if (event.event === 'record catalogue failed')
        return shown({
          stage: 'keeping',
          entry: stage.entry,
          sections: undefined,
        })
      return unchanged
    case 'keeping':
      return onKeeping(stage, event) ?? unchanged
    case 'recorded':
      return onRecorded(stage, event) ?? unchanged
  }
}

/** A stage with no confirmation open. */
const shown = (stage: RecordStage): RecordMove => ({
  stage,
  confirming: 'none',
})

/**
 * The form: an edit clears the refusal; `Enter` checks it and, when every
 * field passes, builds the Readout first; `Escape` or `Ctrl+C` on a form
 * with anything in it asks first. `Ctrl+C` on an untouched form quits,
 * which the screen does.
 */
function onForm(
  stage: Extract<RecordStage, { readonly stage: 'recording' }>,
  event: RecordEvent,
): RecordMove | undefined {
  const edited = hasEdits(stage.draft, stage.opening)
  switch (event.event) {
    case 'form edited': {
      // A key that types or sets nothing leaves the refusal shown.
      const draft = event.edit(stage.draft)
      if (draft === stage.draft) return undefined
      return shown({ ...stage, draft, refusal: undefined })
    }
    case 'record entered': {
      const checked = checkedRecord(stage.draft)
      return checked.outcome === 'refused'
        ? shown({ ...stage, refusal: checked.refusal })
        : shown({ stage: 'building', entry: checked.entry })
    }
    case 'back':
      return edited
        ? { stage, confirming: 'discard and go back' }
        : { left: 'as it was' }
    case 'quit asked':
      return edited ? { stage, confirming: 'discard and quit' } : undefined
    default:
      return undefined
  }
}

/**
 * The keep through use case 2: kept or not, the Readout stays shown with
 * its outcome. After a Catalogue failure there is no Readout, and the
 * screens end once the keep settles.
 */
function onKeeping(
  stage: Extract<RecordStage, { readonly stage: 'keeping' }>,
  event: RecordEvent,
): RecordMove | undefined {
  const { entry, sections } = stage
  if (sections === undefined) return undefined
  if (event.event === 'record kept')
    return shown({
      stage: 'recorded',
      entry,
      sections,
      keep: {
        outcome: 'kept',
        consultation: event.consultation,
        file: event.file,
      },
    })
  if (event.event === 'record not kept')
    return shown({
      stage: 'recorded',
      entry,
      sections,
      keep: { outcome: 'failed' },
    })
  return undefined
}

/**
 * A Recorded Consultation's Readout once its keep settled. Kept, `Escape`
 * leaves. Not kept, `r` keeps it again, and `Escape` or `Ctrl+C` asks
 * `discardRecorded` first.
 */
function onRecorded(
  stage: Extract<RecordStage, { readonly stage: 'recorded' }>,
  event: RecordEvent,
): RecordMove | undefined {
  const { keep } = stage
  if (keep.outcome === 'kept')
    return event.event === 'back'
      ? { left: 'kept', id: keep.consultation.id }
      : undefined
  switch (event.event) {
    case 'retry asked':
      return shown({
        stage: 'keeping',
        entry: stage.entry,
        sections: stage.sections,
      })
    case 'back':
      return { stage, confirming: 'discard and go back' }
    case 'quit asked':
      return { stage, confirming: 'discard and quit' }
    default:
      return undefined
  }
}
