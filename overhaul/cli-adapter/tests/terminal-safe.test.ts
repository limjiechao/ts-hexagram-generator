import { describe, expect, it } from 'vitest'

import {
  controlCharacterShown,
  shownOnTerminal,
  type LineBreaks,
} from '#src/readout/terminal-safe.js'

// Text from outside the CLI on its way to a terminal: each control
// character, Unicode's general category Cc, is shown as U+FFFD, one for
// one, save the line breaks (LF, CR LF and a lone CR), which are kept as LF
// where the text may span several lines and folded, each run of them, into
// one space where it must fit one row. A tab is a control character like
// any other. Every other character, the format characters (Cf) among them,
// is kept as it is. Every Query below is invented.

const modes: readonly LineBreaks[] = ['kept', 'one line']

const replacement = '�'

const codePointText = (codePoint: number): string =>
  `U+${codePoint.toString(16).toUpperCase().padStart(4, '0')}`

/** Every Cc character: U+0000 to U+001F, U+007F, U+0080 to U+009F. */
const controlCharacters: readonly number[] = [
  ...Array.from({ length: 0x20 }, (_, at) => at),
  0x7f,
  ...Array.from({ length: 0x20 }, (_, at) => 0x80 + at),
]

const lineBreakCharacters: ReadonlySet<number> = new Set([0x0a, 0x0d])

/** The Cc characters that are not one of the line breaks' parts. */
const replacedCharacters = controlCharacters.filter(
  (codePoint) => !lineBreakCharacters.has(codePoint),
)

describe('the replacement character', () => {
  it('is U+FFFD', () => {
    expect(controlCharacterShown).toBe(replacement)
  })
})

describe('shownOnTerminal keeps text with no control character as it is', () => {
  it.each(modes)('%s: the empty text', (mode) => {
    expect(shownOnTerminal('', mode)).toBe('')
  })

  it.each(modes)(
    '%s: Latin, accented, CJK, emoji and U+FFFD itself',
    (mode) => {
      const text =
        'Will the Élan festival at 灰沼堡 draw the guilds? 🌾 Already shown: �'
      expect(shownOnTerminal(text, mode)).toBe(text)
    },
  )

  it.each(modes)(
    '%s: a line separator (U+2028) and a paragraph separator (U+2029), which are not Cc',
    (mode) => {
      const text = 'First part\u2028second part\u2029third part'
      expect(shownOnTerminal(text, mode)).toBe(text)
    },
  )
})

describe('shownOnTerminal shows each control character but the line breaks as U+FFFD, one for one', () => {
  const rows = modes.flatMap((mode) =>
    replacedCharacters.map((codePoint) => ({
      mode,
      codePoint,
      shown: codePointText(codePoint),
    })),
  )

  it.each(rows)('$mode: $shown', ({ mode, codePoint }) => {
    const character = String.fromCodePoint(codePoint)
    expect(shownOnTerminal(`Will the ford${character} hold?`, mode)).toBe(
      `Will the ford${replacement} hold?`,
    )
  })

  it.each(modes)('%s: a run of them, each its own U+FFFD', (mode) => {
    expect(
      shownOnTerminal('a\u0000\u0007\u001B\u007F\u0085\u009Fb', mode),
    ).toBe(`a${replacement.repeat(6)}b`)
  })

  it.each(modes)(
    '%s: an escape sequence that would rename the window',
    (mode) => {
      expect(
        shownOnTerminal('Will the granary\u001B]0;owned\u0007 hold?', mode),
      ).toBe('Will the granary�]0;owned� hold?')
    },
  )

  it.each(modes)(
    '%s: a CSI sequence that would move the cursor and recolour the screen',
    (mode) => {
      expect(shownOnTerminal('Go\u001B[2J\u001B[31mnow', mode)).toBe(
        `Go${replacement}[2J${replacement}[31mnow`,
      )
    },
  )

  it.each(modes)('%s: a tab, and two tabs as two', (mode) => {
    expect(shownOnTerminal('Will\tthe\t\tweir hold?', mode)).toBe(
      `Will${replacement}the${replacement}${replacement}weir hold?`,
    )
  })

  it.each(modes)(
    '%s: U+0085 NEXT LINE, a control character but none of the line breaks',
    (mode) => {
      expect(shownOnTerminal('First\u0085second', mode)).toBe(
        `First${replacement}second`,
      )
    },
  )

  it.each(modes)(
    '%s: a vertical tab and a form feed, none of the line breaks either',
    (mode) => {
      expect(shownOnTerminal('a\u000Bb\u000Cc', mode)).toBe(
        `a${replacement}b${replacement}c`,
      )
    },
  )
})

describe('shownOnTerminal keeps the format characters (Cf) as they are', () => {
  const formatCharacters = [
    { name: 'soft hyphen', codePoint: 0x00ad },
    { name: 'zero width space', codePoint: 0x200b },
    { name: 'zero width non-joiner', codePoint: 0x200c },
    { name: 'zero width joiner', codePoint: 0x200d },
    { name: 'left-to-right mark', codePoint: 0x200e },
    { name: 'right-to-left override', codePoint: 0x202e },
    { name: 'left-to-right isolate', codePoint: 0x2066 },
    { name: 'word joiner', codePoint: 0x2060 },
    { name: 'byte order mark', codePoint: 0xfeff },
  ]
  const rows = modes.flatMap((mode) =>
    formatCharacters.map((each) => ({ mode, ...each })),
  )

  it.each(rows)('$mode: $name', ({ mode, codePoint }) => {
    const text = `Will the ${String.fromCodePoint(codePoint)}ford hold?`
    expect(shownOnTerminal(text, mode)).toBe(text)
  })
})

describe('shownOnTerminal, kept: each line break shown as one LF', () => {
  it.each([
    {
      shown: 'LF',
      text: 'First line\nSecond line',
      expected: 'First line\nSecond line',
    },
    {
      shown: 'CR LF',
      text: 'First line\r\nSecond line',
      expected: 'First line\nSecond line',
    },
    {
      shown: 'a lone CR',
      text: 'First line\rSecond line',
      expected: 'First line\nSecond line',
    },
    {
      shown: 'two LFs, a blank line between',
      text: 'a\n\nb',
      expected: 'a\n\nb',
    },
    { shown: 'two CR LFs', text: 'a\r\n\r\nb', expected: 'a\n\nb' },
    { shown: 'two lone CRs', text: 'a\r\rb', expected: 'a\n\nb' },
    {
      shown: 'LF then a lone CR, two line breaks',
      text: 'a\n\rb',
      expected: 'a\n\nb',
    },
    { shown: 'a lone CR, then CR LF', text: 'a\r\r\nb', expected: 'a\n\nb' },
    { shown: 'one of each kind', text: 'a\nb\r\nc\rd', expected: 'a\nb\nc\nd' },
    {
      shown: 'a line break at either end',
      text: '\r\nmiddle\r',
      expected: '\nmiddle\n',
    },
    {
      shown: 'a tab beside a line break',
      text: 'a\t\r\nb',
      expected: `a${replacement}\nb`,
    },
  ])('$shown', ({ text, expected }) => {
    expect(shownOnTerminal(text, 'kept')).toBe(expected)
  })
})

describe('shownOnTerminal, one line: each run of line breaks, of whatever kinds, shown as one space', () => {
  it.each([
    {
      shown: 'LF',
      text: 'First line\nSecond line',
      expected: 'First line Second line',
    },
    {
      shown: 'CR LF',
      text: 'First line\r\nSecond line',
      expected: 'First line Second line',
    },
    {
      shown: 'a lone CR',
      text: 'First line\rSecond line',
      expected: 'First line Second line',
    },
    { shown: 'two LFs', text: 'a\n\nb', expected: 'a b' },
    { shown: 'a run of every kind', text: 'a\n\r\n\r\r\n\nb', expected: 'a b' },
    { shown: 'two runs', text: 'a\r\nb\n\nc', expected: 'a b c' },
    {
      shown: 'a run at either end',
      text: '\n\nmiddle\r\n',
      expected: ' middle ',
    },
    {
      shown: 'spaces around a line break are kept',
      text: 'a \n b',
      expected: 'a   b',
    },
    {
      shown: 'a tab beside a line break',
      text: 'a\t\nb',
      expected: `a${replacement} b`,
    },
    {
      shown: 'a control character between two line breaks splits the run',
      text: 'a\n\u0007\nb',
      expected: `a ${replacement} b`,
    },
  ])('$shown', ({ text, expected }) => {
    expect(shownOnTerminal(text, 'one line')).toBe(expected)
  })
})

describe('shownOnTerminal never drops or reorders a character', () => {
  it.each(modes)(
    '%s: text with no line break keeps its length in code points',
    (mode) => {
      const text = 'a\u0000b\tc\u001B[0m\u200Dd中🌾'
      expect([...shownOnTerminal(text, mode)]).toHaveLength([...text].length)
    },
  )
})
