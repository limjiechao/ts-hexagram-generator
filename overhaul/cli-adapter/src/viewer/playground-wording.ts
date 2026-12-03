/*
 * Every string `hexagram-playground`'s screen draws besides the Readout's
 * own sections, whose bytes are the fixtures' (ADR-0013), and besides
 * what it reuses (CLI manual, section 6.6). Today's Playground draws its
 * own Figure over a panel of passages, shows the Line Statements only
 * when exactly one Line moves, and offers a save strip. The full-screen
 * Readout, with three tabs and no Casting tab (CLI manual, section 5),
 * replaces the panel; ADR-0024 replaces the one-Moving-Line rule, and
 * ADR-0026 the save. So all of this but the title is new or reused.
 *
 * Reused, not repeated:
 *
 * - the Lines pane's rows are the Readout's Transformation tab's, without
 *   its title;
 * - the tab labels are `tabLabels`' less the Casting tab's, numbered by
 *   `numberedTabLabel`;
 * - the footer's key hints in the Readout pane are the casting Viewers'
 *   `keyHints.readout`, the scroll and pan status theirs, and while the
 *   terminal is too short `physicalKeyHints.tooShort`;
 * - what the run writes to stderr once the screen is restored is
 *   `portFailureLine`, `stdinUnreadableLine` and `stdoutUnwritableLine`,
 *   naming `hexagram-playground`.
 *
 * Nothing here relies on colour alone (ADR-0010): the chosen Line is
 * marked by `› `, and the active pane by its border's style.
 */

/** The title line above the panes. As today. */
export const playgroundTitle = 'Playground'

/** The labels on the panes' top edges, naming the key that makes each active. */
export const paneLabels = {
  lines: 'Lines · E',
  readout: 'Readout · V',
} as const

/**
 * The footer's key hints while the Lines pane is active, on one row.
 * Today's named every key of both panes and wrapped onto two rows.
 */
export const linesKeyHints =
  '↑↓ focus · Space flip · ←/→ cycle · 6-9 type · Del erase · r reset · Esc quit'

/**
 * In place of both panes and the tab bar while the terminal is too short
 * to draw both: `rows` there are and `needed`. New.
 */
export function playgroundTooShortNotice(
  rows: number,
  needed: number,
): readonly string[] {
  return [
    `This terminal is ${String(rows)} rows tall; the Playground needs at least ${String(needed)}.`,
    'Make it taller to go on. Nothing is lost.',
  ]
}

/**
 * The footer's bottom line, always: the Playground keeps nothing
 * (ADR-0026), and says so, since every other full-screen command's
 * bottom line names the file a Consultation is kept in.
 */
export const playgroundNote = 'Nothing in the Playground is kept.'

/*
 * The Playground asks no confirmation, so it has no wording for one:
 * quitting loses nothing, since nothing is kept (CLI manual, section 6.1,
 * "If quitting would lose unsaved work").
 */
