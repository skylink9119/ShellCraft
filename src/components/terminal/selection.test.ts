import { describe, expect, it } from 'vitest'
import { selectionPosition } from './selection'

const screen = { left: 12, top: 44, width: 800, height: 400 }
const bar = { width: 156, height: 32 }
const place = (x: number, y: number, start = y, scroll = 0) =>
  selectionPosition({ start: { x: 0, y: start }, end: { x, y } }, scroll, 80, 20, screen, bar)

describe('terminal selection toolbar', () => {
  it('sits next to the final cell and accounts for scrollback', () => {
    expect(place(13, 53, 52, 50)).toEqual({ left: 148, top: 98 })
  })
  it('uses the next row at the right edge and flips up near the bottom', () => {
    expect(place(80, 0)).toEqual({ left: 656, top: 70 })
    expect(place(80, 19)).toEqual({ left: 656, top: 386 })
    expect(place(0, 20, 19)).toEqual(place(80, 19))
  })
  it('hides outside the viewport and clamps partly visible selections', () => {
    expect(place(20, 20)).toBeNull()
    expect(place(20, 5, 4, 6)).toBeNull()
    expect(place(12, 0)).toEqual({ left: 138, top: 44 })
    expect(place(30, 23, 19)).toEqual({ left: 656, top: 386 })
  })
})

it('keeps the selection toolbar off the active input row and hides it if there is no space', () => {
  const range = { start: { x: 1, y: 19 }, end: { x: 8, y: 19 } }
  const pos = selectionPosition(range, 0, 80, 20, screen, bar, 19)
  expect(pos!.top + bar.height).toBeLessThan(screen.top + 19 * 20)
  expect(selectionPosition(range, 19, 80, 1, { ...screen, height: 20 }, bar, 0)).toBeNull()
  expect(selectionPosition(range, 0, 80, 20, screen, bar, 25)).toEqual(place(8, 19))
})
