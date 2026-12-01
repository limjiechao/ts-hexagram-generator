# Consultations directory anchoring

Status: Accepted
Date: 2026-06-06

Saved consultations must land in `<repo-root>/consultations` regardless of the
directory a bin is invoked from. The app computes that path once at the shell
edge (`workspaceConsultationsDir()`, derived from `pnpm-workspace.yaml`) and
threads it as an explicit `consultationsDir`/`dir` to the save and history APIs.
No bin mutates `process.cwd()`.

## Considered options

- **Global `process.chdir(workspaceRoot())` at bin entry.** Rejected: a
  process-wide mutation to avoid threading one value; it changes resolution of
  every relative path for the process lifetime and hid the save dir from the
  call signature.
- **Thread an explicit dir (chosen).** The side effect (path resolution) stays
  at the shell edge; the save path is a pure function of its argument.

## Consequences

- `defaultConsultationsDir()` (cwd-based) stays the domain default; the app's
  answer is always the threaded `workspaceConsultationsDir()`.
- A new save-producing bin must compute and pass the dir.

## Where it's enforced

- `overhaul/cli-adapter/src/journal-folder.ts` — `journalFolder`, the repository root found from the module by `pnpm-workspace.yaml`, never from the working folder.
- `overhaul/cli-adapter/src/process-adapters.ts` — `processPorts` computes it once at the shell edge and threads it to the Markdown Consultation Store and to the commands as `journalFolder`; no bin changes `process.cwd()`.
- The legacy app, until its packages are deleted: `apps/cli/src/workspace-root.ts` (`workspaceConsultationsDir`) and the `apps/cli` bins that thread it.
