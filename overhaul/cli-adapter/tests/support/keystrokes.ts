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

/** The shifted arrows, as xterm and most terminals send them. */
export const SHIFT_ARROW_UP = '\u001B[1;2A'
export const SHIFT_ARROW_DOWN = '\u001B[1;2B'
export const SHIFT_ARROW_RIGHT = '\u001B[1;2C'
export const SHIFT_ARROW_LEFT = '\u001B[1;2D'

export const TAB = '\t'
export const CTRL_R = '\u0012'
