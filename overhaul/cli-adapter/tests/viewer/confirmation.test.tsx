import { render } from 'ink-testing-library'
import { describe, expect, it, vi } from 'vitest'

import { textWidth } from '#src/readout/text-width.js'
import {
  Confirmation,
  type ConfirmationProps,
} from '#src/viewer/confirmation.js'
import {
  abandonCasting,
  discardConsultation,
  leaveQuery,
} from '#src/viewer/viewer-wording.js'

import {
  colourParameters,
  plainFrame,
  sgrParameters,
} from '../support/ink-terminal.js'
import { waitFor, waitForReady, yieldMacrotask } from '../support/ink-waits.js'
import {
  ARROW_DOWN,
  CTRL_C,
  ENTER,
  ESCAPE,
  SPACE,
} from '../support/keystrokes.js'

// The box asking before quitting would lose something (CLI manual,
// section 6.1): it shows its wording, answers only `y`, `n` and `Escape`,
// and holds every other key, `Ctrl+C` among them. Each key waits for its
// `onReady` witness (ADR-0012).

// Ink's colour library reads FORCE_COLOR once, when first loaded; the
// package's test script sets it, and this sets it too for a bare
// `vitest run`.
await vi.hoisted(async () => {
  const { env } = await import('node:process')
  env.FORCE_COLOR = '1'
})

const CTRL_Y = '\u0019'
const META_Y = '\u001By'

async function confirmation(overrides: Partial<ConfirmationProps> = {}) {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  const onReady = vi.fn()
  const instance = render(
    <Confirmation
      wording={abandonCasting}
      innerColumns={60}
      colour
      onConfirm={onConfirm}
      onCancel={onCancel}
      onReady={onReady}
      {...overrides}
    />,
  )
  await waitForReady(onReady)
  return { ...instance, onConfirm, onCancel, onReady }
}

describe('what it shows', () => {
  for (const [name, wording] of [
    ['leaving a typed Query', leaveQuery],
    ['abandoning a Casting', abandonCasting],
    ['discarding a Consultation', discardConsultation],
  ] as const)
    it(`its title, body and prompt, for ${name}`, async () => {
      const box = await confirmation({ wording })
      const frame = plainFrame(box.lastFrame() ?? '')
      expect(frame).toContain(wording.title)
      for (const line of wording.body) expect(frame).toContain(line)
      expect(frame).toContain(wording.prompt)
      expect(frame.indexOf(wording.title)).toBeLessThan(
        frame.indexOf(wording.prompt),
      )
      box.unmount()
    })

  it('a border round it', async () => {
    const box = await confirmation()
    expect(plainFrame(box.lastFrame() ?? '')).toMatch(/[╭┌╔]/u)
    box.unmount()
  })

  it('on a narrow terminal, wraps its title, body and prompt, cutting none', async () => {
    const box = await confirmation({ innerColumns: 27 })
    const frame = plainFrame(box.lastFrame() ?? '')
    for (const line of frame.split('\n'))
      expect(textWidth(line.trimEnd())).toBeLessThanOrEqual(27)
    const words = frame
      .replaceAll(/[│╭╮╰╯─┌┐└┘╔╗╚╝║═]/gu, ' ')
      .replaceAll(/\s+/gu, ' ')
    for (const text of [
      abandonCasting.title,
      ...abandonCasting.body,
      abandonCasting.prompt,
    ])
      expect(words).toContain(text)
    box.unmount()
  })

  it('stays within the columns it is given', async () => {
    const box = await confirmation({ innerColumns: 50 })
    for (const line of plainFrame(box.lastFrame() ?? '').split('\n'))
      expect(textWidth(line.trimEnd())).toBeLessThanOrEqual(50)
    box.unmount()
  })

  it('with colour, its border and title are red', async () => {
    const box = await confirmation()
    expect(sgrParameters(box.lastFrame() ?? '').has(31)).toBe(true)
    box.unmount()
  })

  it('without colour, its title is bold and nothing is coloured', async () => {
    const box = await confirmation({ colour: false })
    const frame = box.lastFrame() ?? ''
    const titleLine =
      frame.split('\n').find((line) => line.includes(abandonCasting.title)) ??
      ''
    expect(sgrParameters(titleLine).has(1)).toBe(true)
    expect(colourParameters(frame)).toEqual([])
    box.unmount()
  })
})

describe('its keys', () => {
  for (const key of ['y', 'Y'])
    it(`${key} confirms`, async () => {
      const box = await confirmation()
      box.stdin.write(key)
      await waitFor(() => expect(box.onConfirm).toHaveBeenCalledTimes(1))
      expect(box.onCancel).not.toHaveBeenCalled()
      box.unmount()
    })

  for (const [name, key] of [
    ['n', 'n'],
    ['N', 'N'],
    ['Escape', ESCAPE],
  ] as const)
    it(`${name} cancels`, async () => {
      const box = await confirmation()
      box.stdin.write(key)
      await waitFor(() => expect(box.onCancel).toHaveBeenCalledTimes(1))
      expect(box.onConfirm).not.toHaveBeenCalled()
      box.unmount()
    })

  it('Ctrl+C does nothing while it is open', async () => {
    const box = await confirmation()
    box.stdin.write(CTRL_C)
    await yieldMacrotask()
    expect(box.onConfirm).not.toHaveBeenCalled()
    expect(box.onCancel).not.toHaveBeenCalled()
    box.unmount()
  })

  it('y held with Ctrl or Meta does nothing', async () => {
    const box = await confirmation()
    box.stdin.write(CTRL_Y)
    await yieldMacrotask()
    box.stdin.write(META_Y)
    await yieldMacrotask()
    expect(box.onConfirm).not.toHaveBeenCalled()
    expect(box.onCancel).not.toHaveBeenCalled()
    box.unmount()
  })

  it('every other key does nothing', async () => {
    const box = await confirmation()
    for (const key of [ENTER, SPACE, 'x', 'q', ARROW_DOWN, '\t']) {
      box.stdin.write(key)
      await yieldMacrotask()
    }
    expect(box.onConfirm).not.toHaveBeenCalled()
    expect(box.onCancel).not.toHaveBeenCalled()
    box.unmount()
  })
})

describe('the witness', () => {
  it('calls onReady once, after its key handler is bound', async () => {
    const box = await confirmation()
    await yieldMacrotask()
    expect(box.onReady).toHaveBeenCalledTimes(1)
    box.unmount()
  })
})
