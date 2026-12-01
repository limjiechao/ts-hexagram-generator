# ts-hexagram-generator

[![Unit Test](https://github.com/limjiechao/ts-hexagram-generator/actions/workflows/unit-test.yml/badge.svg)](https://github.com/limjiechao/ts-hexagram-generator/actions/workflows/unit-test.yml)

## Since the cutover

The root scripts now run the overhaul's CLI, 易筮占, from source under `overhaul/cli-adapter`; no build or global install is needed. Run each command from this checkout's root, its options after `--`:

```bash
pnpm hexagram              # Home: a menu leading to the other five
pnpm hexagram-random       # cast with Automatic Division
pnpm hexagram-interactive  # cast with Virtual Division
pnpm hexagram-manual       # cast with Physical Division
pnpm hexagram-playground   # explore a Transformation; keeps nothing
pnpm hexagram-history      # browse, open and delete; record a Consultation
pnpm hexagram-random -- --plain
```

Only version-2 records load, so a Journal kept by the legacy app lists as Unreadable files until it is migrated, once:

```bash
pnpm hexagram-history -- --import-legacy --division-method physical|virtual|automatic
```

Before migrating, check whether a legacy install is still on your `PATH` for any of the six names:

```bash
for name in hexagram hexagram-random hexagram-interactive hexagram-manual hexagram-playground hexagram-history; do
  command -v "$name"
done
```

A globally installed legacy `hexagram` would write version-1 files into the migrated Journal, so remove any that resolve to one, by whichever way it was installed (see the legacy section below):

- `pnpm link --global` (Option 1): `pnpm unlink --global`, run in `apps/cli`;
- `pnpm add -g` (Options 2 and 3): `pnpm remove -g @hexagram/cli`;
- `npm link` or `npm install -g`: `npm uninstall -g @hexagram/cli`.

Every command, option, default and ending is in the CLI manual, [`docs/manual/cli.md`](docs/manual/cli.md): the terminal each command needs (section 2), how each runs (section 6) and its options (section 7).

---

The rest of this README describes the legacy app, as it stood before the cutover. Its packages stay in the repository until they are deleted, but no root script runs them.

A TypeScript library that implements the Yarrow Stalk Method for generating I Ching (Yijing) hexagrams. It provides a pipeline-style implementation that models the traditional Chinese divination method using 49 yarrow stalks.

## Features (legacy)

The pre-cutover app's features; for the current CLI, see the manual.

- Accurate simulation of the yarrow stalk method
- Random and interactive hexagram generation in the CLI
- A manual flow for transcribing a physical yarrow-stalk cast (`hexagram-manual`)
- A browser for past consultations (`hexagram-history`) and an interactive line explorer (`hexagram-playground`)
- A full-screen tabbed terminal UI for reading the consultation (with a `--plain` fallback)
- A casting record of all eighteen stalk divisions, shown in the UI and the saved reading
- Unit test to validate the statistical analysis of line distributions
- Type-safe implementation in TypeScript

## Monorepo layout

The repo is a **Turborepo + pnpm-workspaces** monorepo. The root is private. Packages live under three top-level buckets: `domain/*` (medium-neutral, reusable — algorithm, data, types, presentation IR), `cli/*` (medium-bound terminal-layer libraries — chrome, serializers, Ink UIs), and `apps/*` (runnable apps — the CLI bins). A `domain/* → cli/*` import is a lint error (enforced by ESLint, via `pnpm lint:check`); `apps/*` sits at the top of the DAG and may depend on both. See [docs/adr/0019](docs/adr/0019-domain-cli-boundary.md).

| Package                       | Description                                                                                                                                                                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@hexagram/core`              | The domain type vocabulary (`Line`, `Hexagram`, `CastingRecord`, `LineState` + assertions, at `./types`), the yarrow-stalk algorithm, RNG-driven generators, hexagram/trigram lookups, and the canonical 64-hexagram + 8-trigram records. |
| `@hexagram/consultation-file` | The saved-reading file format (Markdown + YAML frontmatter), the Markdown-body serializer of the view IR, and the legacy `.txt` converter.                                                                                                |
| `@hexagram/text-layout`       | `visualWidth` + glyph/column maths shared by the serializers — no divination meaning.                                                                                                                                                     |
| `@hexagram/consultation-view` | The medium-neutral Consultation-view IR (presentation vocabulary, section order, ledger geometry) that `readout` (ANSI) and the markdown body renderer both serialize.                                                                    |
| `@hexagram/viewer-core`       | Generic terminal-UI building blocks shared by the UIs (the `ScreenShell`, palette, chrome, keymap, layout maths, line glyphs) — no divination knowledge.                                                                                  |
| `@hexagram/readout`           | The ANSI serializer of the Consultation-view IR: the `ConsultationReadout` component + the per-section ANSI string builders.                                                                                                              |
| `@hexagram/casting-ui`        | The casting Viewer (Ink tabbed viewer + interactive/manual flows), plus the `--plain` Inquirer flow and console renderers.                                                                                                                |
| `@hexagram/history-ui`        | The Ink browser for past consultations.                                                                                                                                                                                                   |
| `@hexagram/playground-ui`     | The Ink interactive 4-state line explorer.                                                                                                                                                                                                |
| `@hexagram/shell`             | The Home hub that aggregates the casting, history, and playground UIs into one app.                                                                                                                                                       |
| `@hexagram/test-utils`        | Workspace-private test helpers (polling + readiness-witness utilities). Not published.                                                                                                                                                    |
| `@hexagram/cli` _(private)_   | The runnable CLI app (lives under `apps/cli`), exposing the bins (`hexagram`, `hexagram-random`, `hexagram-interactive`, `hexagram-manual`, `hexagram-history`, `hexagram-playground`).                                                   |

Every library package publishes via `package.json#exports` only — no `main` / `module` / `types`. Each subpath exposes `source` (for `tsx`/`vitest`), `types` (`.d.mts`), and `import` (`.mjs`) conditions. See [docs/adr/0002](docs/adr/0002-monorepo-structure-and-package-decomposition.md) and [docs/adr/0003](docs/adr/0003-package-publishing-and-module-strategy.md).

---

## Library usage

Once published, consumers can reach into the library at these subpaths:

```ts
// The casting algorithm.
import { makeLineGenerator, stalksBeforeParting } from '@hexagram/core'

// RNG-driven generators.
import {
  generateRandomConsultation,
  generateRandomHexagram,
  generateRandomHexagrams,
} from '@hexagram/core/random-casting'

// Hexagram / trigram record lookup.
import {
  getEmergingHexagram,
  getHexagramRecord,
  getTrigramRecord,
} from '@hexagram/core/getters'

// Direct access to the data tables (typed).
import { HEXAGRAM_RECORDS } from '@hexagram/core/hexagrams'
import { TRIGRAM_RECORDS } from '@hexagram/core/trigrams'

// The domain type vocabulary ships as a subpath of core.
import type {
  CastingRecord,
  Hexagram,
  Line,
  LineGeneratorResult,
  SplitRecord,
} from '@hexagram/core/types'

// Terminal UI (viewer + Inquirer flow + formatters), if you want to embed
// the CLI experience in your own host.
import {
  getHexagramViaInteraction,
  logAndSaveConsultationOutput,
  runConsultationViewer,
} from '@hexagram/casting-ui'
```

## Install globally from local source (legacy)

> **Legacy.** This installs the pre-cutover app from `apps/cli`, and its flags and behaviour below are that app's, not the current CLI's. Do not install it alongside a migrated Journal; see "Since the cutover" above for running the current CLI and removing a legacy install.

The CLI bins are exposed by the `@hexagram/cli` workspace package (under `apps/cli`). Until publishing lands you can install them globally from your local clone.

`hexagram` opens on a Home menu from which you can cast a new consultation or browse past ones. The `hexagram-random` and `hexagram-interactive` CLIs present the reading directly in a full-screen tabbed viewer by default (Casting / Transformation / Standing Hexagram / Emerging Hexagram tabs), opening on the Casting tab — a record of the eighteen stalk divisions that produced the hexagram. Pass `--plain` (or `--no-ui`) for the classic scrolling console output; non-interactive (piped) runs fall back to plain output automatically. Either mode saves the reading as a timestamped `.md` under `consultations/`.

In the tabbed viewer, content hard-wraps at 120 columns by default; pass `--wrap-width <n>` (e.g. `hexagram-random --wrap-width 100`) to change the cap. It is capped to the terminal width on narrower terminals and floored so the fixed-width hexagram diagrams are never broken; `--wrap-width` has no effect in plain mode.

Pass `--slider-sweep-ms <n>` (default 1800) to set the end-to-end sweep duration of the interactive bouncing slider; the per-cast tick is derived so each sweep takes the same time regardless of stalk count.

### Option 1 — `pnpm link --global` from `apps/cli` (live development)

Creates a symlink from the global pnpm bin directory to `apps/cli/dist/`. Edits in any workspace package are picked up by the next `pnpm build` — no reinstall.

```bash
pnpm install
pnpm build                            # turbo builds all packages in topological order
pnpm --filter @hexagram/cli link --global

hexagram
hexagram-random
hexagram-interactive

# When you're done:
pnpm --filter @hexagram/cli uninstall --global
```

### Option 2 — `pnpm add -g` against the workspace path

Copies the built `@hexagram/cli` package (plus its workspace dependencies) into the global pnpm store. Re-run after every change.

```bash
pnpm install
pnpm build
pnpm add -g "$PWD/apps/cli"

hexagram-random
```

### Option 3 — `pnpm pack` per package + global install (closest to publishing)

`pnpm pack` honors each package's `files` field, so the resulting tarballs are byte-identical to what an `npm publish` consumer would receive. Best for verifying the published package will actually work.

```bash
pnpm install
pnpm build

# Pack the library packages (workspace deps) and the CLI. The CLI depends,
# transitively, on every published package, so pack them all (skip the
# private @hexagram/test-utils, which is dev-only).
pnpm --filter @hexagram/core              pack
pnpm --filter @hexagram/consultation-file pack
pnpm --filter @hexagram/text-layout       pack
pnpm --filter @hexagram/consultation-view pack
pnpm --filter @hexagram/viewer-core       pack
pnpm --filter @hexagram/readout           pack
pnpm --filter @hexagram/casting-ui        pack
pnpm --filter @hexagram/history-ui        pack
pnpm --filter @hexagram/playground-ui     pack
pnpm --filter @hexagram/shell             pack
pnpm --filter @hexagram/cli               pack

# Install the CLI tarball globally; pnpm resolves the workspace deps from
# the same store (or use --offline against the just-packed tarballs).
pnpm add -g ./apps/cli/hexagram-cli-0.0.0.tgz

hexagram-random
```

### npm equivalents

If you'd rather use npm:

```bash
npm link                                 # in any workspace package → global symlink
npm install -g ./apps/cli                # install a copy from the workspace path
npm install -g ./apps/cli/hexagram-cli-0.0.0.tgz   # install from a packed tarball
```

### Verify & troubleshoot

- Confirm the bin directory is on your `PATH`: `pnpm bin -g` (or `npm bin -g`).
- Confirm the symlink resolves: `which hexagram-random && ls -l "$(which hexagram-random)"`.
- The CLI files require Node `>=24.6.0` (see `engines` in the root `package.json`); older Node versions may refuse to install with `--engine-strict`.
- Always `pnpm build` first — the `bin` entries point at `./dist/*.mjs`, which don't exist until the build runs.

---

## Tech Stack

Scaffolded from [sxzz/ts-starter](https://github.com/sxzz/ts-starter); migrated to a Turborepo + pnpm-workspaces monorepo.

- Package manager [pnpm](https://pnpm.js.org/), safe and fast
- Monorepo orchestration with [Turborepo](https://turbo.build/repo)
- Bundle each package with blazing fast [tsdown](https://github.com/sxzz/tsdown)
- Test with [Vitest](https://vitest.dev)
