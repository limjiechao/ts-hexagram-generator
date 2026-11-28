import type { Buffer } from 'node:buffer'

import type { MarkdownConsultationStore } from '@hexagram/store-markdown/markdown-consultation-store'

import type { MountFullScreen } from '#src/commands/full-screen.js'
import type { composeCli } from '#src/composition-root.js'
import type { CompilePdf } from '#src/typst-pdf.js'

/** What a command may end with: 0 on a normal ending, 1 on a refusal or an error. */
export type ExitCode = 0 | 1

/**
 * The stdin a command reads: only what it uses, so the process's stdin and a
 * test's fake both fit. Its end lets a closed stdin end a plain-mode run, its
 * error lets one that cannot be read end it too, and `pause` lets a stdin
 * read to its last line stop holding the process open once the run ends.
 */
export interface CommandInput {
  readonly isTTY?: boolean
  readonly setRawMode?: (mode: boolean) => unknown
  readonly on: {
    (event: 'data', listener: (chunk: string | Buffer) => void): unknown
    (event: 'end', listener: () => void): unknown
    (event: 'error', listener: (error: Error) => void): unknown
  }
  readonly off: {
    (event: 'data', listener: (chunk: string | Buffer) => void): unknown
    (event: 'end', listener: () => void): unknown
    (event: 'error', listener: (error: Error) => void): unknown
  }
  readonly pause: () => unknown
}

/**
 * The interrupt a command hears: `Ctrl+C` at a terminal whose stdin is not
 * in raw mode reaches the process as `SIGINT`, never as a byte on stdin.
 * The process fits it; a test passes a fake it can fire.
 */
export interface CommandSignals {
  readonly on: (event: 'SIGINT', listener: () => void) => unknown
  readonly off: (event: 'SIGINT', listener: () => void) => unknown
}

/**
 * A stdout or stderr a command writes to: only what it uses, so the process's
 * streams and a test's fake both fit.
 */
export interface CommandOutput {
  readonly isTTY?: boolean
  readonly columns?: number
  readonly rows?: number
  /**
   * Writes the chunk; the callback, when given, is called once the stream
   * has handled it, with the error that kept it from being written.
   */
  readonly write: (
    chunk: string,
    callback?: (error?: Error | null) => void,
  ) => unknown
  readonly on: {
    (event: 'resize', listener: () => void): unknown
    (event: 'error', listener: (error: Error) => void): unknown
  }
  readonly off: {
    (event: 'resize', listener: () => void): unknown
    (event: 'error', listener: (error: Error) => void): unknown
  }
}

/**
 * The terminal a command runs in. The bin passes the process's own; a test
 * passes fakes, so a TTY can be driven in process.
 */
export interface CommandIo {
  readonly stdin: CommandInput
  readonly signals: CommandSignals
  readonly stdout: CommandOutput
  readonly stderr: CommandOutput
  /**
   * Whether stdout is a TTY. Only stdout decides between full-screen and plain
   * mode, or a refusal (ADR-0010, amended by ADR-0044).
   */
  readonly isTTY: boolean
  /** The terminal's size when the command starts; undefined when stdout is not a TTY. */
  readonly rows: number | undefined
  readonly columns: number | undefined
  /**
   * The environment variables a command reads. `NO_COLOR` removes colour and
   * forces typed input; `CI` forces typed input, or refuses an Ink-only
   * command (ADR-0044).
   */
  readonly env: {
    readonly NO_COLOR?: string | undefined
    readonly CI?: string | undefined
  }
  /**
   * How a full-screen command draws its Viewer on this terminal: the
   * process's own with Ink, a test's in process.
   */
  readonly mountFullScreen: MountFullScreen
}

/**
 * The adapters a command works through: the four driven ports, as the
 * composition root takes them (ADR-0037), the Journal's folder (ADR-0020),
 * and the Markdown Store's own maintenance, which no port offers since only
 * that Store has the folder: its move of an imported original into
 * `legacy/`, and its re-rendering of every body; and the compiler that
 * turns `--export`'s Typst source into a PDF, an adapter's effect
 * (ADR-0037).
 */
export type CommandPorts = Parameters<typeof composeCli>[0] & {
  readonly journalFolder: string
  readonly moveToLegacy: MarkdownConsultationStore['moveToLegacy']
  readonly rerenderBodies: MarkdownConsultationStore['rerenderBodies']
  readonly compilePdf: CompilePdf
}

/**
 * A command's in-process entry point. `argv` holds the arguments
 * after the command's name. It resolves to the exit code; the bin passes the
 * process and the real adapters, and sets the process's exit code from it.
 */
export type Command = (
  argv: readonly string[],
  io: CommandIo,
  ports: CommandPorts,
) => Promise<ExitCode>
