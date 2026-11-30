import { consultationReadoutFor } from '@hexagram/application/consultation-readout'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import { isConsultationId } from '@hexagram/consultation-journal/consultation-id'
import { isDay } from '@hexagram/consultation-journal/divined-at'
import { isQuery } from '@hexagram/consultation-journal/query'
import type { RecordedConsultation } from '@hexagram/consultation-journal/recorded-consultation'
import type { ConsultationReadout } from '@hexagram/presentation/readout'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import { describe, expect, it } from 'vitest'

import { inkSections } from '#src/readout/ink-sections.js'
import { plainReadout } from '#src/readout/plain-readout.js'

// The Readout's Query section, plain and full-screen, shows a Query from
// the Journal as a terminal may be given it: each control character as
// U+FFFD, one for one, and each line break, LF, CR LF or a lone CR, as one
// LF, the Query's later lines indented as today. Its bytes change only
// for a Query holding a control character other than LF; the byte
// fixtures, whose Queries hold none, are unchanged (their own tests pin
// them). Every Query, Id and date is invented.

const replacement = '�'

/** A Recorded Consultation of 乾之乾, dated to the day, asking `text`. */
function recordedAsking(text: string): RecordedConsultation {
  const id = '01M6E6AHA84T7V2M5N6P0R1S2Q'
  const divinedAt = { precision: 'day', year: 2026, month: 11, day: 3 } as const
  if (!isConsultationId(id) || !isQuery(text) || !isDay(divinedAt))
    throw new Error('invalid invented Consultation')
  return {
    origin: 'recorded',
    id,
    query: text,
    divinedAt,
    transformation: [7, 7, 7, 7, 7, 7],
  }
}

function readoutAsking(text: string): Promise<ConsultationReadout> {
  return consultationReadoutFor(
    { scriptureCatalogue: bundledScriptureCatalogue },
    recordedAsking(text),
    defaultReadingPreference,
  )
}

/** Each pair: the Query as kept, and the Query as the terminal is given it. */
const shownQueries = [
  {
    shown: 'an escape sequence that would rename the window',
    kept: 'Will the granary\u001B]0;owned\u0007 hold?',
    expected: `Will the granary${replacement}]0;owned${replacement} hold?`,
  },
  {
    shown: 'a CSI sequence that would clear the screen',
    kept: 'Will the mill\u001B[2J at Brackenford turn?',
    expected: `Will the mill${replacement}[2J at Brackenford turn?`,
  },
  {
    shown: 'a tab',
    kept: 'Will the weir\thold?',
    expected: `Will the weir${replacement}hold?`,
  },
  {
    shown: 'a C1 control character',
    kept: 'Will the ferry\u009B run?',
    expected: `Will the ferry${replacement} run?`,
  },
  {
    shown: 'a CR LF',
    kept: 'Should the guild keep its old ledger?\r\nOr start a new one?',
    expected: 'Should the guild keep its old ledger?\nOr start a new one?',
  },
  {
    shown: 'a lone CR',
    kept: 'Should the guild keep its old ledger?\rOr start a new one?',
    expected: 'Should the guild keep its old ledger?\nOr start a new one?',
  },
  {
    shown: 'a blank line of CR LFs, and a control character on the second line',
    kept: 'First line\r\n\r\nSecond\u0007 line',
    expected: `First line\n\nSecond${replacement} line`,
  },
] as const

describe('the plain Readout shows the Query as a terminal may be given it', () => {
  it.each(shownQueries)(
    '$shown: the same bytes as the Query shown, with colour and without',
    async ({ kept, expected }) => {
      const [keptReadout, expectedReadout] = await Promise.all([
        readoutAsking(kept),
        readoutAsking(expected),
      ])
      for (const colour of [true, false]) {
        expect(plainReadout(keptReadout, { colour })).toBe(
          plainReadout(expectedReadout, { colour }),
        )
      }
    },
  )

  it('holds no escape character from the Query', async () => {
    const readout = await readoutAsking(
      'Will the granary\u001B]0;owned\u0007 hold?',
    )
    const plain = plainReadout(readout, { colour: false })
    expect(plain).not.toContain('\u001B')
    expect(plain).not.toContain('\u0007')
    expect(plain).toContain(
      `  Will the granary${replacement}]0;owned${replacement} hold?\n`,
    )
  })

  it('indents a CR LF Query’s second line as an LF Query’s', async () => {
    const readout = await readoutAsking('First line\r\nSecond line')
    expect(plainReadout(readout, { colour: false })).toContain(
      '  First line\n  Second line\n',
    )
  })

  it('keeps a format character (Cf) as it is', async () => {
    const text = 'Will the \u200Dford at \u202EOstmere hold?'
    const readout = await readoutAsking(text)
    expect(plainReadout(readout, { colour: false })).toContain(`  ${text}\n`)
  })

  it('keeps a Query with no control character but LF byte for byte', async () => {
    const text =
      'Should the Greyfen Hold council\nseat a new reeve this spring?'
    const readout = await readoutAsking(text)
    expect(plainReadout(readout, { colour: false })).toContain(
      '  Should the Greyfen Hold council\n  seat a new reeve this spring?\n',
    )
  })
})

describe('the full-screen Readout’s Query section shows the Query as a terminal may be given it', () => {
  it.each(shownQueries)(
    '$shown: the same Query section as the Query shown, with colour and without',
    async ({ kept, expected }) => {
      const [keptReadout, expectedReadout] = await Promise.all([
        readoutAsking(kept),
        readoutAsking(expected),
      ])
      for (const colour of [true, false]) {
        expect(inkSections(keptReadout, { colour }).query).toBe(
          inkSections(expectedReadout, { colour }).query,
        )
      }
    },
  )

  it('holds no escape character from the Query', async () => {
    const readout = await readoutAsking(
      'Will the granary\u001B]0;owned\u0007 hold?',
    )
    const { query } = inkSections(readout, { colour: false })
    expect(query).not.toContain('\u001B')
    expect(query).toContain(
      `Will the granary${replacement}]0;owned${replacement} hold?`,
    )
  })
})
