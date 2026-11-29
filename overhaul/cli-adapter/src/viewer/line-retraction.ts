import type { PartialCasting } from '@hexagram/oracle/casting'
import type { LinePosition } from '@hexagram/oracle/line-position'

/*
 * Line Retraction (`CONTEXT.md`): silently discarding the Picks of the
 * incomplete Line, or of the just-completed Line before the next Line's
 * first Pick, so its Rounds can be transcribed again. It is a client
 * policy over the Casting (ADR-0038), offered only for Physical Division,
 * and it leaves no trace in the Casting. A Casting itself is never
 * rewound: a retraction gives an earlier partial Casting, built as a
 * literal, never one the Oracle is asked to undo.
 */

/** A Line that `Ctrl+R` would retract, and the Casting left without it. */
export interface Retraction {
  readonly line: LinePosition
  readonly casting: PartialCasting
}

/**
 * The Line `Ctrl+R` retracts at a partial Casting, if any. The window is
 * the incomplete Line and the Line just completed, never more (ADR-0011's
 * two-line window, not unlimited undo):
 *
 * - the incomplete Line, when it holds one or two Rounds: the Casting
 *   left is the finished Lines alone;
 * - otherwise the last finished Line, only when `lineJustCompleted`: the
 *   Casting left holds the Lines before it;
 * - otherwise none, as at the Empty Casting.
 *
 * `lineJustCompleted` is the caller's, since a partial Casting cannot say
 * how it was reached. It is true only from the commit of a Line's third
 * Round until the next Line's first Pick, and only until that Line is
 * retracted. So the window reaches back at most one finished Line: once a
 * finished Line is retracted, the Line before it is not retractable. And
 * it closes at the next Line's first Pick and does not reopen when that
 * Round is retracted: retracting the incomplete Line never makes the
 * finished Line below it retractable.
 *
 * After the eighteenth Round the Casting is complete, never a partial
 * one, so the sixth Line is never retractable once committed.
 */
export function lineRetraction(
  casting: PartialCasting,
  lineJustCompleted: boolean,
): Retraction | undefined {
  throw new Error('not built', { cause: { casting, lineJustCompleted } })
}
