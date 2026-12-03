/*
 * Every string `hexagram-playground`'s screen draws besides the Readout's
 * own sections, whose bytes are the fixtures' (ADR-0013), and besides
 * what it reuses (CLI manual, section 6.6). Today's Playground draws its
 * own Figure over a panel of passages, shows the Line Statements only
 * when exactly one Line moves, and offers a save strip. The full-screen
 * Readout, with three tabs and no Casting tab (CLI manual, section 5),
 * replaces the panel; ADR-0024 replaces the one-Moving-Line rule, and
 * ADR-0026 the save. So all of this is new or reused.
 *
 * Reused, not repeated:
 *
 * - each Line's row is the Record form's `recordLine`, `Line 6  7 Young
 *   Yang`, and its Line Values' names `lineValueNames`, since the form's
 *   Lines are "set as in the Playground" (CLI manual, section 6.8);
 * - the tab labels are `tabLabels`' less the Casting tab's, numbered by
 *   `numberedTabLabel`;
 * - the footer's key hints once the Readout is shown are the casting
 *   Viewers' `keyHints.readout`, and the scroll and pan status theirs;
 * - what the run writes to stderr once the screen is restored is
 *   `portFailureLine`, `stdinUnreadableLine` and `stdoutUnwritableLine`,
 *   naming `hexagram-playground`.
 *
 * Nothing here relies on colour alone (ADR-0010): the chosen Line is
 * marked by text, as the Record form's is.
 */

/** The title line above the Lines. New. */
export const playgroundTitle = 'Playground · Explore a Transformation'

/**
 * The dim hint under the six Lines, which the Playground draws where a
 * Consultation's Readout draws its Query: how a Line is set and chosen,
 * in the order of the Record form's `transformationHint`. The digits and
 * arrows that set a Line Value are the Record form's; a Line is chosen with
 * `Shift+↑` and `Shift+↓` instead of the form's `↑` and `↓`, which
 * scroll every full-screen Readout here (CLI manual, section 6.1).
 */
export const linesHint =
  'Type 6, 7, 8 or 9, or step with ←/→. Shift+↑↓ choose the Line.'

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
