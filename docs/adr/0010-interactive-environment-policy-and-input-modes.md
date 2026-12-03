# Interactive-environment policy & input modes

Status: Accepted
Date: 2026-05-29

> **Amended 2026-11-29: [ADR-0044](0044-no-color-runs-the-ink-only-commands.md) is folded in.** ADR-0044 (2026-11-26, R-384) amended this ADR's environment guard for the overhaul only. Its text now reads below, in "The overhaul's Ink-only commands under `NO_COLOR`". For the overhaul, `NO_COLOR` on a TTY no longer makes the Ink-only commands refuse: they run without colour and with typed input. Only a non-TTY stdout or `CI` refuses. For the legacy app, this ADR stands whole, its 2026-06-06 amendment included.

The CLIs make an explicit decision about _when_ a rich terminal UI is appropriate
and _what input widget_ to present, driven by the environment rather than assumed.

**Environment guard.** `isInteractiveEnv()` (in `viewer-core`) is true only when
stdout is a TTY **and** `NO_COLOR` is unset **and** `CI` is unset. The Ink-only
bins refuse to start otherwise, exiting with a clear stderr message and code 1.

**Two CLI tiers:**

- **Ink + `--plain` fallback** — `hexagram-random`, `hexagram-interactive`. These
  are algorithmic enough to be automated, so they keep a classic Inquirer + console
  path (also taken automatically on non-TTY stdout).
- **Ink-only** — `hexagram-history`, `hexagram-manual`, `hexagram-playground`.
  Browsing past readings, transcribing physical stalks, and exploring lines are
  inherently interactive; there is no meaningful headless rendering, so they refuse
  non-TTY outright rather than degrade.

**Input modes (interactive casting).** The default casting widget is a
bouncing-**slider** the user locks with SPACE; `--numeric-input` selects the legacy
typed-number prompt. Crucially, the slider is **force-overridden to typed input
when `NO_COLOR=1` or `CI=true`** — a moving cursor carries no semantic value at any
single frame, so a screen-reader or automation environment must not be left
watching an animation. This accessibility fallback is the same signal family as the
environment guard, applied to widget choice instead of startup.

## The overhaul's Ink-only commands under `NO_COLOR`

This section was ADR-0044 (2026-11-26), which folded R-332. It changes this
ADR on one point only, and for the overhaul only: what `NO_COLOR` does to the
Ink-only commands. Everything else in this ADR stands as "What binds the
overhaul" sets out.

In the overhaul's CLI, the Ink-only commands are `hexagram`,
`hexagram-manual`, `hexagram-playground` and `hexagram-history`. Each one:

- **runs on a TTY with `NO_COLOR` set**, full-screen, without colour, and
  with typed input in place of any slider;
- **refuses** when stdout is not a TTY, or when `CI` is set, even on a TTY.

A refusal is as the environment guard above has it: a message on stderr and
exit 1. The CLI manual's section 2 holds the full table, `hexagram-random` and
`hexagram-interactive` included.

### Why

The environment guard above treats `NO_COLOR` as a sign of a screen reader.
Under it, a screen-reader user on a real terminal could not cast with Physical
Division or browse the Journal at all, since only the Ink-only commands do
those things. The guard's aim is to spare that user an animation. Typed input
in place of the slider already does that, as the input modes above show.
Refusing the whole command goes further than the aim needs.

`CI` is different. It signals that no person is watching, and an Ink-only
command has no headless meaning ("Two CLI tiers" above). It still refuses.

### What binds the overhaul

- **For the legacy app**, this ADR stands whole, its 2026-06-06 amendment
  included, until the cutover. This section does not change the legacy app.
- **For the overhaul**, these parts still hold:
  - the two tiers: commands with a plain mode, and Ink-only commands that
    refuse rather than degrade;
  - the input modes: the slider by default, `--numeric-input` for typed
    input, and typed input forced by `NO_COLOR`, and by `CI` where a command
    still runs;
  - from the 2026-06-06 amendment below: the plain-versus-Ink choice reads
    only whether stdout is a TTY, and `hexagram-manual` refuses to start in a
    terminal under 34 rows (amended 2026-12-03). A terminal that shrinks below
    34 rows during a Casting shows a notice instead (R-339).
- The environment guard above, true only when stdout is a TTY and neither
  `NO_COLOR` nor `CI` is set, no longer decides whether an Ink-only command
  starts. `NO_COLOR` now only removes colour and forces typed input.

## Considered options

- **Always render Ink** (no guard). Rejected: pipes, CI logs, and screen readers
  get a broken or meaningless animation.
- **`--plain` for every bin.** Rejected: a plain history browser or manual
  scratchpad is not a coherent experience; the honest answer for those is "needs a
  terminal."
- **Slider always, or numeric always.** Rejected: the slider is the better default
  for sighted interactive use; numeric is the correct fallback for
  accessibility/automation. The environment picks.

For the overhaul's Ink-only commands under `NO_COLOR` (from ADR-0044):

- **Run with `NO_COLOR`, refuse with `CI` (chosen).** The screen-reader user
  keeps every command; automation still gets a clear refusal.
- **Keep the legacy guard.** Rejected. It locks a screen-reader user out of
  Physical Division and the Journal.
- **Run with `NO_COLOR` or `CI`.** Rejected (R-332, clerk's note). Under `CI`
  no one can drive a full-screen command.

## Consequences

- `NO_COLOR` and `CI` are first-class inputs to UX, not just colour toggles — code
  that reads them is making a deliberate accessibility decision.
- Adding a new interactive bin means choosing a tier; if it has no headless meaning,
  guard it Ink-only.

For the overhaul (from ADR-0044):

- `NO_COLOR` and `CI` are no longer one signal family for the Ink-only
  commands. Code that checks them must treat each on its own.
- Every Ink-only command must stay usable without colour, so nothing it
  shows may rely on colour alone.

## Where it's enforced

- `cli/viewer-core/src/env-policy.ts` — `classifyEnv` (the interactive /
  headless / forceNumeric policy) plus `warnIfNonInteractive` /
  `refuseIfNonInteractive` (the refusal message + exit-1 guard the Ink-only bins
  call). `run-utils.ts`'s `isInteractiveEnv` is a thin live-snapshot wrapper
  over `classifyEnv(...).interactive`.
- `cli/casting-ui/src/utils-mode.ts` — `resolveOutputMode` / `resolveInputMode`
  and the NO_COLOR/CI overrides.
- `apps/cli/src/{history,manual,playground}.ts` — the Ink-only non-TTY guards.
- `apps/cli/src/{random,interactive}.ts` — the `--plain` branch.
- `overhaul/cli-adapter/src/commands/frame.ts`: `fullScreenOnlyMode` and
  `castingMode` (the overhaul's rows of the CLI manual's section 2 table).

## Amendment — 2026-06-06

- `EnvPolicy` now carries three orthogonal projections of one snapshot:
  `interactive`, `forceNumeric`, and `headless` (= `!isTTY`). The plain-vs-Ink
  decision reads `headless` and is explicitly NOT gated on NO_COLOR/CI — a
  NO_COLOR/CI TTY stays Ink with typed input (tier-1 behaviour above).
- `MANUAL_MIN_TERMINAL_ROWS = 32` (`apps/cli/src/manual.ts`) is a fourth,
  manual-only gate: the manual prompt needs ≥32 rows for its diagram + chrome,
  so the bin refuses shorter terminals. It stays in the bin (it needs
  `process.stdout.rows`) but is recorded here as policy.

## Amendment — 2026-12-03: the Physical minimum is 34 rows

The overhaul's casting screens draw the legacy four-row Query block, a
`QUERY:` heading and a blank above the Query box, from the first frame, so
nothing shifts when a Casting completes. With the Transcription form as it
stands, Physical Division then needs 34 rows, not 32: `hexagram-manual`
refuses to start under 34 rows, and a terminal that shrinks below 34 shows the
notice (R-642). A redraw of the form may lower the minimum again.
