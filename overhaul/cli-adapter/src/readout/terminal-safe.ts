/*
 * Text from outside the CLI on its way to a terminal: a Query from the
 * Journal, kept exactly as written (CONTEXT.md, Query), possibly imported
 * or merged in; an Unreadable file's name, as the Store found it; and any
 * text a later command shows from a file it did not write. Such text is
 * stored exactly; only what reaches the terminal changes, so an escape
 * sequence hidden in a Query can never move the cursor, recolour the
 * screen or rename the window. This is the one place that rule is
 * written; every terminal renderer of outside text calls it, the plain
 * and full-screen Readouts' Query section, the browse list's rows, the
 * delete confirmation and the Unreadable rows among them. The Markdown
 * body and the Typst export are not terminal output and never call it.
 */

/** U+FFFD REPLACEMENT CHARACTER, shown in place of each control character. */
export const controlCharacterShown = '�'

/**
 * How a renderer lays out the line breaks in outside text, a line break
 * being LF, CR LF or a lone CR:
 *
 * - `kept`: where the text may span several lines, as the Readout's Query
 *   does (CLI manual, section 3: "A Query of several lines ... is shown in
 *   full"), each line break is shown as one LF.
 * - `one line`: where the text must fit one row, as a browse row's Query
 *   does, each run of line breaks, of whatever kinds, is shown as one
 *   space.
 *
 * No line break is ever shown as U+FFFD.
 */
export type LineBreaks = 'kept' | 'one line'

/**
 * `text` as a terminal is given it: each control character, Unicode's
 * general category Cc (U+0000 to U+001F, U+007F, U+0080 to U+009F), is
 * shown as U+FFFD, one for one, save the line breaks, which `lineBreaks`
 * lays out; every other character is kept as it is, so nothing is dropped
 * or reordered and the text's own width is unchanged but for each
 * U+FFFD's one column. A tab is shown as U+FFFD too: its width on a terminal
 * depends on the column it starts in, so it would break the screen's
 * column arithmetic.
 *
 * For example, `"Will the granary\u001B]0;owned\u0007 hold?"` is shown as
 * `"Will the granary\uFFFD]0;owned\uFFFD hold?"`, and with `one line`,
 * `"First line\r\nSecond line"` as `"First line Second line"`.
 */
export function shownOnTerminal(text: string, lineBreaks: LineBreaks): string {
  const safe = text.replaceAll(otherControlCharacter, controlCharacterShown)
  return lineBreaks === 'kept'
    ? safe.replaceAll(lineBreak, '\n')
    : safe.replaceAll(runOfLineBreaks, ' ')
}

/** A Cc character that is no part of a line break. */
const otherControlCharacter = /(?![\n\r])\p{Cc}/gu

/** One line break: CR LF, a lone CR, or LF, so LF then CR is two. */
const lineBreak = /\r\n|\r|\n/gu

/** A run of line breaks, of whatever kinds. */
const runOfLineBreaks = /[\n\r]+/gu
