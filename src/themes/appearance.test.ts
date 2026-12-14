import { describe, expect, it, vi } from 'vitest'
import { partializePreferences, defaults, mergePreferences, usePreferences } from '../stores/workspace'
import { resolveMode } from './appearance'
vi.mock('../utils/ipc', () => ({ desktop: false, call: vi.fn(), failure: String }))

describe('appearance preferences', () => {
  it('keeps v1 values and initializes the new fields', () => {
    expect(mergePreferences({ width: 288, accent: 'violet', log: false }, defaults)).toEqual({
      ...defaults,
      width: 288,
      accent: 'violet',
      log: false,
    })
    expect(
      mergePreferences({ theme: 'light', glassSidebar: false, accent: 'rose' }, defaults),
    ).toMatchObject({ theme: 'light', glassSidebar: false, accent: 'rose' })
  })
  it('ignores invalid, inherited and unknown values and never persists methods', () => {
    const values = Object.assign(Object.create({ log: false }), {
      theme: 'night',
      glassSidebar: 0,
      accent: 'red',
      sidebar: 1,
      width: NaN,
      set: 'override',
    })
    expect(mergePreferences(values, defaults)).toEqual(defaults)
    const state = usePreferences.getState()
    expect(mergePreferences(values, state).set).toBe(state.set)
    expect(partializePreferences(state)).toEqual(defaults)
  })
  it('follows system only when selected', () => {
    expect(resolveMode('system', true)).toBe('light')
    expect(resolveMode('system', false)).toBe('obsidian')
    expect(resolveMode('slate', true)).toBe('slate')
    expect(resolveMode('light', false)).toBe('light')
  })
})
