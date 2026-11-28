// The bytes a terminal sends for each key, for ink-testing-library's
// `stdin.write()`, named once so tests never drift apart.

export const ENTER = '\r'
/** DEL, what most terminals send for Backspace. */
export const BACKSPACE = '\u007F'
export const ESCAPE = '\u001B'
export const CTRL_C = '\u0003'
export const SPACE = ' '

export const ARROW_UP = '\u001B[A'
export const ARROW_DOWN = '\u001B[B'
export const ARROW_RIGHT = '\u001B[C'
export const ARROW_LEFT = '\u001B[D'

export const TAB = '\t'
export const CTRL_R = '\u0012'
