import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// One source of truth for the compiler settings the root scripts run
// under. tsx, run from the repository root, compiles the overhaul's
// sources by the root `tsconfig.json`; tsc and editors check each
// package by its own. Each config is read as TypeScript itself reads it,
// `extends` resolved, so the root's effective options must equal every
// package's, but for `noEmit` (the root alone emits nothing, and says
// so) and `configFilePath` (each file's own path). The root must also
// include every bin's source, or a bin runs without those settings.

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
)
const overhaulFolder = path.join(repositoryRoot, 'overhaul')
const binFolder = path.join(overhaulFolder, 'cli-adapter', 'src', 'bin')

const binNames = [
  'hexagram',
  'hexagram-history',
  'hexagram-random',
  'hexagram-interactive',
  'hexagram-manual',
  'hexagram-playground',
]

const forwardSlashes = (filePath: string): string =>
  filePath.replaceAll('\\', '/')

function parsedConfig(configPath: string): ts.ParsedCommandLine {
  const read = ts.readConfigFile(configPath, ts.sys.readFile)
  expect(read.error).toBeUndefined()
  const parsed = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    path.dirname(configPath),
    undefined,
    configPath,
  )
  expect(parsed.errors).toEqual([])
  return parsed
}

function withoutRootOnlyKeys(options: ts.CompilerOptions): ts.CompilerOptions {
  const { noEmit: _noEmit, configFilePath: _configFilePath, ...rest } = options
  return rest
}

const rootConfigPath = path.join(repositoryRoot, 'tsconfig.json')

const packageConfigPaths = readdirSync(overhaulFolder, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => path.join(overhaulFolder, entry.name, 'tsconfig.json'))
  .filter((configPath) => ts.sys.fileExists(configPath))

describe('the root tsconfig.json', () => {
  it('emits nothing', () => {
    expect(parsedConfig(rootConfigPath).options.noEmit).toBe(true)
  })

  it('finds at least one overhaul package tsconfig.json', () => {
    expect(packageConfigPaths.length).toBeGreaterThan(0)
  })

  it.each(
    packageConfigPaths.map((configPath) => [
      forwardSlashes(path.relative(repositoryRoot, configPath)),
      configPath,
    ]),
  )('has the same effective compiler options as %s', (_name, configPath) => {
    expect(withoutRootOnlyKeys(parsedConfig(rootConfigPath).options)).toEqual(
      withoutRootOnlyKeys(parsedConfig(configPath).options),
    )
  })

  it('finds exactly the six root scripts’ bins', () => {
    expect(readdirSync(binFolder).toSorted()).toEqual(
      binNames.map((name) => `${name}.ts`).toSorted(),
    )
  })

  it.each(binNames)('includes the bin %s.ts', (name) => {
    const fileNames = parsedConfig(rootConfigPath).fileNames.map(forwardSlashes)
    expect(fileNames).toContain(
      forwardSlashes(path.join(binFolder, `${name}.ts`)),
    )
  })
})
