import { describe, expect, it } from 'vitest'
import { change, geometry, fuzzy, renew } from './layout'
import type { Layout } from '../types/session'
const root: Layout = {
  id: 'x',
  axis: 'x',
  ratio: 0.6,
  a: 'left',
  b: { id: 'y', axis: 'y', ratio: 0.25, a: 'top', b: 'bottom' },
}
describe('terminal layout', () => {
  it('keeps leaf ids and partitions both axes', () => {
    const { panes, bars } = geometry(root)
    expect(panes.map((p) => p.id)).toEqual(['left', 'top', 'bottom'])
    expect(bars).toHaveLength(2)
    expect(panes[2]?.rect).toEqual({ left: 60, top: 25, width: 40, height: 75 })
    expect(panes.reduce((sum, p) => sum + p.rect.width * p.rect.height, 0)).toBe(10000)
  })
  it('collapses single-child parents without replacing other terminals', () => {
    const next = change(root, 'top', () => null)!
    const { panes } = geometry(next)
    expect(panes.map((p) => p.id)).toEqual(['left', 'bottom'])
    expect(panes[1]?.rect.height).toBe(100)
    expect(change(next, 'left', () => null)).toBe('bottom')
    expect(change('bottom', 'bottom', () => null)).toBeNull()
  })
  it('matches ordered subsequences across Chinese and Latin metadata', () => {
    expect(fuzzy('生产环境 · Web-01', '生we1')).toBe(true)
    expect(fuzzy('localhost', 'ohl')).toBe(false)
  })
})

it('reconnect preserves split ratios and focus with fresh channel IDs', () => {
  let n = 0
  const next = renew(root, 'top', () => String(++n))
  const panes = geometry(next.root).panes
  expect(panes.map((p) => p.rect)).toEqual(geometry(root).panes.map((p) => p.rect))
  expect(next.focus).toBe(panes[1]?.id)
  expect(
    panes.every((p) => next.states[p.id] === 'opening' && !['top', 'bottom', 'left'].includes(p.id)),
  ).toBe(true)
})

describe('resizable terminal viewport', () => {
  it('reserves the minimum size for both axes without changing stored ratios', () => {
    const { panes, minimum, bars } = geometry(root, { width: 820, height: 350 })
    expect(minimum).toEqual({ width: 448, height: 272 })
    expect(bars[1]!.split.ratio).toBeCloseTo(136 / 350)
    expect(panes[1]!.rect.height * 3.5).toBeCloseTo(136)
    expect(geometry(root, { width: 1196, height: 779 }).panes).toEqual(geometry(root).panes)
  })

  it('uses a scrollable grid when stacked splits no longer fit', () => {
    const deep: Layout = { id: 'stack', axis: 'y', ratio: 0.88, a: root, b: 'last' }
    for (const width of [0, 200, 448, 950]) {
      for (const height of [0, 110, 408, 900]) {
        const { panes, minimum } = geometry(deep, { width, height })
        expect(minimum).toEqual({ width: 448, height: 408 })
        for (const { rect } of panes) {
          expect((rect.width * Math.max(width, minimum.width)) / 100).toBeGreaterThanOrEqual(223.99)
          expect((rect.height * Math.max(height, minimum.height)) / 100).toBeGreaterThanOrEqual(135.99)
        }
        expect(panes.reduce((area, p) => area + p.rect.width * p.rect.height, 0)).toBeCloseTo(10000)
      }
    }
  })
})
