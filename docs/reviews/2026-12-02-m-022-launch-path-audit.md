# M-022 launch-path audit of the adapters

- Date: 2026-12-02
- Matter: M-022 (launch-path hardening), slice 4 (R-611, R-612 Q-12)
- Branch read: `m/M-022-s4`, cut from `matters` after slices 1, 2, 3a, 3b,
  3d and 3c landed (tip `56b954a`)
- Kind: a reading audit. No test was run, no bin or root script was run, and
  nothing under `consultations/` was opened.

## What "real" means here

An adapter is tested with its **real implementation** when a test calls the
function or object the bins pass (`processIo`, `processPorts` and what they
build), not a stand-in of the same port. **Real entry reached** says how far
toward the launch path such a test gets:

- **bin**: a test spawns the real `overhaul/cli-adapter/src/bin/*.ts`.
- **root script**: a test spawns a process from the repository root with
  `node --import tsx --conditions=source`, as the root scripts run a bin,
  through one of the `tests/support/*-from-the-root.ts` harnesses.
- **harness**: the real implementation is exercised in process (under
  vitest) with test io.
- **none**: no test exercises the real implementation.

R-521 forbids any spawned test from reaching a keep or a Journal, so no test
reaches the real Journal, `consultations/` at the repository root.

**A correction to the brief.** The brief expected `bin` never to be reached
except by a source-text check. That is not so: two tests spawn the real bins.
`cutover.test.ts:215-224` spawns each root script's file from the repository
root under `CI`, and `frame-spawn.test.ts:197-211` spawns each bin from the
`cli-adapter` package root. Each row ends before any port is used: the
refusal under `CI` or a non-TTY stdout, the plain mode ending with no Query,
or a usage line for a bad option. Each is guarded by an in-process twin over
ports that fail if touched (`cutover.test.ts:243-266`,
`frame-spawn.test.ts:278-313`). So in these rows the real `processIo` and the
real `processPorts` are built (`src/bin/*.ts:9`), and `journalFolder()` walks
up from its module, but no port is ever called and no full-screen screen is
mounted. R-521 holds. Where the table says `bin`, it means only these early
endings.

## The table

| Adapter | Port or role | Real implementation | Real entry reached | Test file | Gap and why |
| --- | --- | --- | --- | --- | --- |
| `processIo` | `CommandIo`: the process's stdin, signals, stdout, stderr, TTY flags, size, `NO_COLOR` and `CI` | `overhaul/cli-adapter/src/process-adapters.ts:17` | bin (early endings only); root script | `cutover.test.ts:215-224`, `frame-spawn.test.ts:197-211` (bin, stdout a pipe, with and without `CI`); `root-script-full-screen.test.ts:156-191` via `first-frame-from-the-root.ts:72`, and `:202-227` via `plain-from-the-root.ts:97`; `screen-crash.test.tsx:1426-1450` via `screen-fails-from-the-root.ts:106`; `stopped-unexpectedly.test.ts:126-195` via `drained-from-the-root.ts:90,109` | It is never run on a real TTY. Every full-screen row dresses the pipes as a 120 by 40 terminal (`first-frame-from-the-root.ts:44-55`), so the `isTTY` and size it reads are the harness's own. No row sets `NO_COLOR` for the real `processIo`: every spawn deletes it (e.g. `cutover.test.ts:116`), so passing `NO_COLOR` through (`process-adapters.ts:28`) is untested. Nothing tests `processIo` alone with a stand-in process. Why: R-521 keeps spawned bins away from any full-screen run, which could reach a keep, and a real TTY needs a pseudo-terminal, which no test has. **Proposed Matter 1** (the `NO_COLOR` and TTY mapping); the real TTY falls under Proposed Matter 3. |
| `processMount` | `MountFullScreen`: Ink's `render` on the process's streams, alternate screen, and hearing the screen go by itself | `overhaul/cli-adapter/src/commands/full-screen.ts:96` | root script | `root-script-full-screen.test.ts:156-191` (first screen of all six commands, then a SIGINT); `screen-crash.test.tsx:1426-1450` (Ink closes the screen four ways); `stopped-unexpectedly.test.ts:156-177` (the loop drains with the screen up); `command-io.test-d.ts:19` (types only) | The spawned bins build it (through `processIo`) but never mount it. Every mount runs over dressed pipes: `setRawMode` is a stand-in (`first-frame-from-the-root.ts:48-54`, `screen-fails-from-the-root.ts:101-104`, `drained-from-the-root.ts:100-108`), so real raw mode, real keystrokes, `Ctrl+C` as a key from a terminal, and resize are never exercised. The quit is a SIGINT the harness emits, not a key. Why: R-521 (a full-screen bin could reach a keep), and there is no pseudo-terminal in the tests. The owner's landing step in `docs/agents/clerk.md` (run the six commands once on any launch-path PR) is the only check of this today. **Proposed Matter 3.** |
| `systemClock` | `Clock` | `overhaul/node-effects/src/system-clock.ts:5` | harness | `node-effects/tests/system-clock.test.ts:30-40`; `cli-adapter/tests/real-effects-casting.test.ts:80-81` (through `composeCli`) | No spawned test calls it: every root harness uses a stand-in or a fixed Clock (`plain-from-the-root.ts:63`, `untouched-ports.ts:39`), and the spawned bins end before reading the time. Why: a real time makes the output differ on every run, and reaching a cast's Readout from a bin would reach a keep (R-521). Low risk: it is a one-line wrapper over `Date`, and how it is compiled is the same as for the root harnesses. No Matter proposed. |
| `cryptoRandomSource` | `RandomSource` | `overhaul/node-effects/src/crypto-random-source.ts:10` | harness | `node-effects/tests/crypto-random-source.test.ts:16-36`; `cli-adapter/tests/real-effects-casting.test.ts:80-81` | As for `systemClock`: no spawned test draws from it (`plain-from-the-root.ts:54-62` gives fixed draws). Why: random draws give an unknown Readout, and a cast from a bin reaches a keep (R-521). Low risk, for the same reasons. No Matter proposed. |
| `bundledScriptureCatalogue` | `ScriptureCatalogue` | `overhaul/catalogue-bundled/src/bundled-scripture-catalogue.ts:117` | root script | `catalogue-bundled/tests/{names,editions,passage-texts,preferences}.test.ts`; `cli-adapter/tests/bundled-catalogue.test.ts`, the Readout and fixture tests (e.g. `plain-readout-fixtures.test.ts`, `readout-from-catalogue.test.ts`); `process-adapters.test.ts:52-56` (`processPorts` passes this object); spawned from the root by all four harnesses (`first-frame-from-the-root.ts:58-60`, `screen-fails-from-the-root.ts:113-115`, `drained-from-the-root.ts:67-69`, `plain-from-the-root.ts:80-84`) | The best covered adapter. `root-script-full-screen.test.ts:202-227` reads a whole Readout from it from the root and checks it byte for byte against the fixture. Not reached from a bin: the spawned bins end before any Readout. Why: R-521. No gap that needs work. |
| `markdownConsultationStore` and `journalFolder()` | `ConsultationStore`, `moveToLegacy`, `rerenderBodies`; the Journal's folder (ADR-0020) | `overhaul/store-markdown/src/markdown-consultation-store.ts:101`; `overhaul/cli-adapter/src/journal-folder.ts:34` | Store: harness. `journalFolder()`: bin (it runs as each spawned bin builds its ports), but no test checks its value | Store: `store-markdown/tests/{keep-get-list,keep-cleanup,remove,unreadable,move-across-devices}.test.ts` over temporary folders (`store-markdown/tests/support/journal-folder.ts:18`); in `cli-adapter`, `journal.test.ts:92-121`, `commands/{export,import-legacy,merge-journal,rerender-bodies,export-journal-cleanup}.test.ts`, `viewer/{browse,record-form}.test.tsx`, and `support/plain-casting-ports.ts:126` behind `random-plain.test.ts`, `interactive-plain.test.ts` and the Viewer tests. `journalFolder()`: only `process-adapters.test.ts:58-74`, with the Store mocked | Store: never reached from a spawned process. The root harnesses use an empty-Journal stand-in (`first-frame-from-the-root.ts:65`) or an in-memory keep (`plain-from-the-root.ts:65-78`). So the real Store, compiled by tsx from the root, is never run over any folder. `journalFolder()`: no test checks what it returns. `process-adapters.test.ts:68,70` only compares `journalFolder()` with itself. The walk up to `pnpm-workspace.yaml` and the throw when there is none (`journal-folder.ts:19-31`) are untested. Why: R-521 (no test reaches the real Journal), and so far no test has given `journalFolder` a `moduleUrl` in a temporary tree. **Proposed Matters 1 and 2.** |
| `markdownBodyRenderer` | `RenderBody`, the Markdown body of a Consultation file | `overhaul/cli-adapter/src/readout/markdown-body.ts:130` | harness | `markdown-file-fixtures.test.ts:78-89` (against the byte fixtures); `commands/rerender-bodies.test.ts:122-124`; `viewer/{browse,record-form}.test.tsx`; `support/plain-casting-ports.ts:88,128` | Never reached from a spawned process, since no root harness builds a real Store. `process-adapters.test.ts:58-74` checks that `processPorts` builds it over the bundled Catalogue, but with the builder mocked. Why: as for the Store; it runs only inside a keep or a re-render, which R-521 keeps out of spawned bins. **Proposed Matter 2.** |
| `typstPdfCompiler` and `exportFontFolder` | `CompilePdf` for `--export <path>.pdf`; the export's font folder | `overhaul/cli-adapter/src/typst-pdf.ts:110`; `:49` | harness | `typst-pdf.test.ts:81-85` (`exportFontFolder` from its module), `:87-112` (the real compiler over the real fonts against the Typst byte fixtures), `:114-330` (loading once, failures); `commands/export.test.ts:835-922` (`hexagram-history --export <path>.pdf` with the real compiler over the real fonts and a temporary Journal); `export-fonts.test.ts:243-402` (the fonts' coverage, bytes and LFS) | Never reached from a spawned process. The spawned bins build it (`process-adapters.ts:63`) but it loads nothing until its first call (`typst-pdf.ts:110-121`, checked by `typst-pdf.test.ts:153`). So loading Typst's WebAssembly module and the fonts in a process started from the root under tsx with `--conditions=source` is never tested. Vitest's module resolution is not the root script's: the same difference hid the exit 13 (R-610). `process-adapters.test.ts:76-88` mocks the builder. Why: an export needs a Journal holding a Consultation, so from a bin it would read the real Journal (R-521). **Proposed Matter 2.** |
| the six bins: `hexagram`, `hexagram-random`, `hexagram-interactive`, `hexagram-manual`, `hexagram-playground`, `hexagram-history` | composition: `stoppedUnexpectedly(name, run(argv, processIo(process), processPorts(process)), process)` | `overhaul/cli-adapter/src/bin/*.ts:7-11` | bin (early endings only) | `cutover.test.ts:209-213` (each root script is exactly `tsx --conditions=source overhaul/cli-adapter/src/bin/<name>.ts`) and `:215-224` (each spawned from the root under `CI`: refusal, no Query, `--bogus`); `frame-spawn.test.ts:197-211` (spawned from the package root: stdout not a TTY, `CI`, an unreadable stdin, a maintenance option refused); `stopped-unexpectedly.test.ts:197-212` (source text: each wraps its run in the net under its own name); `compiler-settings.test.ts:84-95` (the root tsconfig includes every bin) | No spawned bin reaches a full-screen run, a cast, a keep, a maintenance run or an export. The full-screen and plain paths from the root run through harnesses that use the same `run` and the real `processIo`, but in place of `processPorts` they take stand-in ports. The spawns use `node --import tsx` and not the `.bin/tsx` launcher that `pnpm <script>` runs (`frame-spawn.test.ts:74-76` gives the reason: Windows pipes). So the launcher, and pnpm itself, are never run. Why: R-521 (a spawned bin uses this checkout's real Journal), and the launcher's grandchild process. The owner's landing step covers the rest by hand. Proposed Matter 3 would narrow it, but cannot close it under R-521. |

The table has 9 rows: 8 adapter rows and one row for all six bins.

## Summary

- **Counts.** 9 rows, each counted by the furthest entry it reaches:
  - `bin`, on early endings that use no port: 1 adapter row (`processIo`)
    and the bins' row.
  - `root script`: 2 (`processMount`, `bundledScriptureCatalogue`).
  - `harness` only: 5 (`systemClock`, `cryptoRandomSource`, the Store with
    `journalFolder()`, `markdownBodyRenderer`, `typstPdfCompiler` with
    `exportFontFolder`).
  - `none`: 0. `journalFolder()` comes close: it runs in the spawned bins,
    but no test checks the value it returns.
- **Main gaps.**
  1. No test runs on a real TTY. Raw mode, real keys, `Ctrl+C` typed as a
     key, and resize under `processMount` are checked only by the owner's
     landing step.
  2. The real Store, the body renderer and the Typst compiler are never run
     in a process started from the root under tsx. Only vitest's in-process
     runs cover them. That is the kind of difference that hid the exit 13.
  3. `journalFolder()`, which decides where the real Journal lives
     (ADR-0020), has no test of its value, its walk up, or its throw.
  4. `NO_COLOR` passed through the real `processIo` is untested.
  5. No spawned bin gets past an early ending (by design, R-521), and the
     `.bin/tsx` launcher that the root scripts use is never spawned.

## Proposed Matters

These are for the clerk to weigh. None is added to `MATTERS.md` here.

1. **Direct tests of `processIo` and `journalFolder()`**
   - Scope: in-process tests. `processIo` gets a stand-in process: `isTTY`
     only when strictly true, `rows` and `columns` unset off a TTY, `env`
     carrying `NO_COLOR` and `CI` alone, and `mountFullScreen` built. Then
     `journalFolder(moduleUrl)` gets a `moduleUrl` inside a temporary tree:
     the folder that holds `pnpm-workspace.yaml` plus `consultations`, and
     the throw when no folder up the tree holds the marker. It reads no real
     Journal; computing the default path is enough.
   - Why: these two functions decide the terminal mode, the colour, and
     where the owner's Journal lives. Today the only check of
     `journalFolder()` compares it with itself, and no row passes `NO_COLOR`
     through the real `processIo`.
2. **A root-harness row over a temporary Journal: keep, then export a PDF**
   - Scope: a new `tests/support/*-from-the-root.ts` harness and its test.
     It is spawned from the repository root with `--import tsx
     --conditions=source`. It builds the real `markdownConsultationStore`
     with `markdownBodyRenderer` over a temporary folder that the harness
     names, never `journalFolder()`, plus `typstPdfCompiler(exportFontFolder())`.
     It keeps one invented Consultation through a plain cast, then runs
     `hexagram-history --export <tmp>.pdf`. The test checks the file against
     the Markdown fixture and that the PDF begins `%PDF-`.
   - Why: these adapters run from the root only in the real app. The
     WebAssembly and font loading, and the Store's compiled form, have never
     run outside vitest.
   - Before drafting: the owner should confirm that a spawned harness, not a
     bin, over a temporary Journal fits R-521. The Matter's own notes already
     allow "a temporary Journal" for spawned rows.
3. **A pseudo-terminal row for the full-screen launch**
   - Scope: spawn the full-screen harness from the root on a real
     pseudo-terminal. A key quits it, not an emitted SIGINT, and a resize is
     seen. Ports stay stand-ins, as in `first-frame-from-the-root.ts`.
   - Why: every full-screen row uses dressed pipes, so real raw mode and
     key input are checked only by the owner's landing step.
   - Before drafting: this needs a pseudo-terminal library, a new dependency
     (Tier A), and it may be hard to run on CI across platforms. The owner
     may judge the landing step enough. If so, record that decision rather
     than leave the gap unnamed.
