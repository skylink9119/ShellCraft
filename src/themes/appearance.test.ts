import { describe, expect, it, vi } from 'vitest'
import { partializePreferences, defaults, mergePreferences, usePreferences } from '../stores/workspace'
import { isLightTheme, resolveMode } from './appearance'
import {
  base as terminalDefaults,
  mergeLook,
  partializeLook,
  resolveTerminalTheme,
  themes,
  useLook,
} from './terminal'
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
    expect(
      mergePreferences({ theme: 'paper', accent: 'coral' }, defaults),
    ).toMatchObject({ theme: 'paper', accent: 'coral' })
    expect(
      mergePreferences({ theme: 'nord', accent: 'cyan' }, defaults),
    ).toMatchObject({ theme: 'nord', accent: 'cyan' })
    expect(
      mergePreferences({ theme: 'espresso', accent: 'indigo' }, defaults),
    ).toMatchObject({ theme: 'espresso', accent: 'indigo' })
    expect(
      mergePreferences({ theme: 'midnight', accent: 'amber' }, defaults),
    ).toMatchObject({ theme: 'midnight', accent: 'amber' })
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
  it('follows system only when selected and classifies light themes', () => {
    expect(resolveMode('system', true)).toBe('light')
    expect(resolveMode('system', false)).toBe('obsidian')
    expect(resolveMode('slate', true)).toBe('slate')
    expect(resolveMode('nord', true)).toBe('nord')
    expect(resolveMode('paper', false)).toBe('paper')
    expect(resolveMode('light', false)).toBe('light')
    expect(isLightTheme('light')).toBe(true)
    expect(isLightTheme('paper')).toBe(true)
    expect(isLightTheme('obsidian')).toBe(false)
    expect(isLightTheme('espresso')).toBe(false)
  })
})

describe('terminal appearance persistence', () => {
  it('accepts valid themes and clamps numeric ranges', () => {
    expect(
      mergeLook(
        {
          theme: 'Catppuccin Latte',
          fontSize: 48,
          lineHeight: 0.4,
          scrollback: 250_000,
          cursorStyle: 'bar',
          webgl: false,
        },
        terminalDefaults,
      ),
    ).toEqual({
      ...terminalDefaults,
      theme: 'Catppuccin Latte',
      fontSize: 30,
      lineHeight: 1,
      scrollback: 100_000,
      cursorStyle: 'bar',
      webgl: false,
    })
  })
  it('ignores invalid, inherited and unknown values and preserves actions', () => {
    const dirty = Object.assign(Object.create({ fontSize: 22 }), {
      theme: 'Removed Theme',
      font: 123,
      fontSize: NaN,
      lineHeight: Infinity,
      scrollback: -Infinity,
      cursorStyle: 'beam',
      cursorBlink: 'yes',
      ligatures: 1,
      webgl: null,
      update: 'hijack',
    })
    expect(mergeLook(dirty, terminalDefaults)).toEqual(terminalDefaults)
    const state = useLook.getState()
    expect(mergeLook(dirty, state).update).toBe(state.update)
    expect(partializeLook(state)).toEqual(terminalDefaults)
    expect(resolveTerminalTheme('Removed Theme')).toBe(themes[terminalDefaults.theme])
    expect(resolveTerminalTheme('Nord')).toBe(themes.Nord)
  })
})
