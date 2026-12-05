/**
 * Home's origin value, which only Home's hand-off passes: a run opened
 * from Home names `Esc` as Home wherever `Escape` would quit, and says so
 * in each box `Escape` opens (CLI manual, sections 6.1 and 6.2). A run
 * called as its own command calls it passes none, and keeps its own
 * wording. Its name and spelling are the adapter's own; renaming it
 * changes this one line.
 */
export const openedFromHome = { escapeTo: 'Home' } as const
