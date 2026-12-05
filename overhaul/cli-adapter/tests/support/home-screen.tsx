import {
  lookUpHexagramNames,
  lookUpReceivedSequenceNumber,
} from '@hexagram/application/look-up-catalogue'
import { bundledScriptureCatalogue } from '@hexagram/catalogue-bundled/bundled-scripture-catalogue'
import type { Hexagram } from '@hexagram/oracle/hexagram'
import { hexagramTable } from '@hexagram/oracle/hexagram-table'
import { defaultReadingPreference } from '@hexagram/scripture-catalogue/default-reading-preference'
import type { ReadingPreference } from '@hexagram/scripture-catalogue/reading-preference'
import { vi, type Mock } from 'vitest'

import type { HomeEnding, HomeItem } from '#src/viewer/home-flow.js'
import { Home, type BannerNames, type HomeProps } from '#src/viewer/home.js'

import { plainFrame, renderAt } from './ink-terminal.js'
import { waitForReady } from './ink-waits.js'

// `hexagram`'s Home screen (CLI manual, section 6.2) mounted on its own,
// at a chosen size, with a fixed `random` and its banner's names read from
// the bundled Catalogue, as the run reads them once before the menu.

// The legacy app's identity block, row by row, and its key line (ADR-0014).

export const seal = '易　筮　占'
export const motto = '黑窗問易　受命終端'
export const divider = '──── ◇ ────'
export const wordmark = [
  '▗▖ ▗▖▗▄▄▄▖▗▖  ▗▖ ▗▄▖  ▗▄▄▖▗▄▄▖  ▗▄▖ ▗▖  ▗▖',
  '▐▌ ▐▌▐▌    ▝▚▞▘ ▐▌ ▐▌▐▌   ▐▌ ▐▌▐▌ ▐▌▐▛▚▞▜▌',
  '▐▛▀▜▌▐▛▀▀▘  ▐▌  ▐▛▀▜▌▐▌▝▜▌▐▛▀▚▖▐▛▀▜▌▐▌  ▐▌',
  '▐▌ ▐▌▐▙▄▄▖▗▞▘▝▚▖▐▌ ▐▌▝▚▄▞▘▐▌ ▐▌▐▌ ▐▌▐▌  ▐▌',
] as const
export const tagline = 'Yijing Yarrow Oracle in your terminal'
export const keyLine = ' ↑/↓ nav · Enter select · Esc quit'

/** The bundled Catalogue's number and names for every Hexagram, under `preference`. */
export async function catalogueNames(
  preference: ReadingPreference = defaultReadingPreference,
): Promise<(hexagram: Hexagram) => BannerNames | undefined> {
  const ports = { scriptureCatalogue: bundledScriptureCatalogue }
  const read = await Promise.all(
    hexagramTable.map(async ({ figure }) => {
      const [number, names] = await Promise.all([
        lookUpReceivedSequenceNumber(ports, figure),
        lookUpHexagramNames(ports, figure, preference),
      ])
      return [
        figure.join(' '),
        { number, names: names.map(({ name }) => name) },
      ] as const
    }),
  )
  const byFigure = new Map<string, BannerNames>(read)
  return (hexagram) => byFigure.get(hexagram.join(' '))
}

/** A stand-in for the run's interrupts, a row raising a `SIGINT` itself. */
export interface InterruptSource {
  readonly signals: HomeProps['signals']
  readonly interrupt: () => void
  readonly listening: () => number
}

export function interruptSource(): InterruptSource {
  const listeners = new Set<() => void>()
  return {
    signals: {
      on: (_event: 'SIGINT', listener: () => void) => {
        listeners.add(listener)
      },
      off: (_event: 'SIGINT', listener: () => void) => {
        listeners.delete(listener)
      },
    },
    interrupt: () => {
      for (const listener of Array.from(listeners)) listener()
    },
    listening: () => listeners.size,
  }
}

const mountedScreens: { readonly unmount: () => void }[] = []

/** Takes down every Home mounted since the last call; for an `afterEach`. */
export function unmountHomes(): void {
  for (const each of mountedScreens.splice(0)) each.unmount()
}

/** A mounted Home: its terminal, its interrupts and how it ended, and its frame. */
export interface MountedHome {
  readonly stdin: { readonly write: (data: string) => void }
  readonly unmount: () => void
  readonly interrupts: InterruptSource
  readonly onEnd: Mock<(ending: HomeEnding) => void>
  readonly frame: () => string
  readonly plain: () => string
  readonly lines: () => readonly string[]
}

export async function mountHome(
  options: {
    readonly focus?: HomeItem
    readonly colour?: boolean
    readonly animated?: boolean
    readonly bannerIntervalMs?: number
    readonly random?: () => number
    readonly bannerPace?: { readonly halfMs: number; readonly beatMs: number }
    readonly names?: HomeProps['names']
    readonly columns?: number
    readonly rows?: number
  } = {},
): Promise<MountedHome> {
  const interrupts = interruptSource()
  const onReady = vi.fn()
  const onEnd = vi.fn<(ending: HomeEnding) => void>()
  const props: HomeProps = {
    focus: options.focus,
    colour: options.colour ?? true,
    animated: options.animated ?? true,
    // A fixed `random`, so the banner draws the same Hexagram each time.
    random: options.random ?? (() => 0.3),
    bannerPace: options.bannerPace ?? {
      halfMs: options.bannerIntervalMs ?? 2160,
      beatMs: 108,
    },
    names: options.names ?? (await catalogueNames()),
    signals: interrupts.signals,
    onEnd,
    onReady,
  }
  const screen = await renderAt(
    <Home {...props} />,
    options.columns ?? 120,
    options.rows ?? 40,
  )
  mountedScreens.push(screen)
  await waitForReady(onReady)
  const frame = (): string => screen.lastFrame() ?? ''
  const plain = (): string => plainFrame(frame())
  return {
    stdin: screen.stdin,
    unmount: screen.unmount,
    interrupts,
    onEnd,
    frame,
    plain,
    lines: (): readonly string[] => plain().split('\n'),
  }
}
