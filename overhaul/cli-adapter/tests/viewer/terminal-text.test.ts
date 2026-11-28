import { describe, expect, it } from 'vitest'

import { rowsOf } from '#src/viewer/terminal-text.js'

// Wrapping a tab's text into rows by terminal column never ends an empty
// row (ADR-0022): a character wider than the width opens its own row, and
// an indent wider than the width is dropped.

describe('rowsOf never adds an empty row', () => {
  it('puts each wide character on its own row at width 1', () => {
    expect(rowsOf('中文字', 1)).toEqual(['中', '文', '字'])
  })

  it('drops an indent wider than the width without a blank row', () => {
    const rows = rowsOf('     word', 3)
    expect(rows).not.toContain('')
    expect(rows).toEqual(['wor', 'd'])
  })
})
