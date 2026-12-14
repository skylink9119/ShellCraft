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
