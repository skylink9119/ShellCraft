import type { ITheme, ITerminalOptions } from '@xterm/xterm'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ColorMode } from './appearance'

function palette(
  background: string,
  foreground: string,
  cursor: string,
  selectionBackground: string,
  colors: string,
): ITheme {
  const keys = [
    'black',
    'red',
    'green',
    'yellow',
    'blue',
    'magenta',
    'cyan',
    'white',
    'brightBlack',
    'brightRed',
    'brightGreen',
    'brightYellow',
    'brightBlue',
    'brightMagenta',
    'brightCyan',
    'brightWhite',
  ]
  return {
    background,
    foreground,
    cursor,
    cursorAccent: background,
    selectionBackground,
    ...Object.fromEntries(colors.split(' ').map((c, i) => [keys[i], '#' + c])),
  }
}
export const themes = {
  'Tokyo Night': palette(
    '#1a1b26',
    '#c0caf5',
    '#7dcfff',
    '#33467c',
    '15161e f7768e 9ece6a e0af68 7aa2f7 bb9af7 7dcfff a9b1d6 565f89 ff7a93 b9f27c ffc777 82aaff c099ff 86e1fc c0caf5',
  ),
  'Catppuccin Mocha': palette(
    '#1e1e2e',
    '#cdd6f4',
    '#f5e0dc',
    '#45475a',
    '45475a f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5 bac2de 585b70 f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5 a6adc8',
  ),
  Dracula: palette(
    '#282a36',
    '#f8f8f2',
    '#f8f8f2',
    '#44475a',
    '21222c ff5555 50fa7b f1fa8c bd93f9 ff79c6 8be9fd f8f8f2 6272a4 ff6e6e 69ff94 ffffA5 d6acff ff92df a4ffff ffffff',
  ),
  'One Dark Pro': palette(
    '#282c34',
    '#abb2bf',
    '#528bff',
    '#3e4451',
    '1e2127 e06c75 98c379 d19a66 61afef c678dd 56b6c2 abb2bf 5c6370 e06c75 98c379 e5c07b 61afef c678dd 56b6c2 ffffff',
  ),
  Nord: palette(
    '#2e3440',
    '#d8dee9',
    '#88c0d0',
    '#434c5e',
    '3b4252 bf616a a3be8c ebcb8b 81a1c1 b48ead 88c0d0 e5e9f0 4c566a bf616a a3be8c ebcb8b 81a1c1 b48ead 8fbcbb eceff4',
  ),
  'Gruvbox Dark': palette(
    '#282828',
    '#ebdbb2',
    '#fabd2f',
    '#504945',
    '282828 cc241d 98971a d79921 458588 b16286 689d6a a89984 928374 fb4934 b8bb26 fabd2f 83a598 d3869b 8ec07c ebdbb2',
  ),
  'Rose Pine': palette(
    '#191724',
    '#e0def4',
    '#ebbcba',
    '#403d52',
    '26233a eb6f92 31748f f6c177 9ccfd8 c4a7e7 ebbcba e0def4 6e6a86 eb6f92 31748f f6c177 9ccfd8 c4a7e7 ebbcba e0def4',
  ),
  Kanagawa: palette(
    '#1f1f28',
    '#dcd7ba',
    '#c8c093',
    '#2d4f67',
    '16161d c34043 76946a c0a36e 7e9cd8 957fb8 6a9589 c8c093 727169 e82424 98bb6c e6c384 7fb4ca 938aa9 7aa89f dcd7ba',
  ),
  'Solarized Dark': palette(
    '#002b36',
    '#93a1a1',
    '#93a1a1',
    '#073642',
    '073642 dc322f 859900 b58900 268bd2 d33682 2aa198 eee8d5 586e75 cb4b16 586e75 657b83 839496 6c71c4 93a1a1 fdf6e3',
  ),
  'Everforest Dark': palette(
    '#272e33',
    '#d3c6aa',
    '#a7c080',
    '#414b50',
    '2e383c e67e80 a7c080 dbbc7f 7fbbb3 d699b6 83c092 d3c6aa 5c6a72 e67e80 a7c080 dbbc7f 7fbbb3 d699b6 83c092 e6dfc8',
  ),
  'GitHub Light': palette(
    '#ffffff',
    '#24292f',
    '#0969da',
    '#b6d7ff',
    '24292f cf222e 116329 4d2d00 0969da 8250df 1b7c83 6e7781 57606a a40e26 1a7f37 9a6700 0550ae 8250df 0a7d80 8c959f',
  ),
  'Catppuccin Latte': palette(
    '#eff1f5',
    '#4c4f69',
    '#dc8a78',
    '#bcc0cc',
    '5c5f77 d20f39 40a02b df8e1d 1e66f5 ea76cb 179299 acb0be 6c6f85 d20f39 40a02b df8e1d 1e66f5 ea76cb 179299 bcc0cc',
  ),
  'Rose Pine Dawn': palette(
    '#faf4ed',
    '#575279',
    '#d7827e',
    '#dfdad9',
    '575279 b4637a 286983 ea9d34 56949f 907aa9 d7827e 797593 9893a5 b4637a 286983 ea9d34 56949f 907aa9 d7827e 575279',
  ),
  'Solarized Light': palette(
    '#fdf6e3',
    '#586e75',
    '#657b83',
    '#eee8d5',
    '073642 dc322f 859900 b58900 268bd2 d33682 2aa198 eee8d5 002b36 cb4b16 586e75 657b83 839496 6c71c4 93a1a1 fdf6e3',
  ),
}
export type TerminalTheme = keyof typeof themes
export const lightTerminalThemes = new Set<TerminalTheme>([
  'GitHub Light',
  'Catppuccin Latte',
  'Rose Pine Dawn',
  'Solarized Light',
])
export const companionTerminalTheme: Record<ColorMode, TerminalTheme> = {
  obsidian: 'Tokyo Night',
  midnight: 'Tokyo Night',
  slate: 'One Dark Pro',
  nord: 'Nord',
  espresso: 'Gruvbox Dark',
  light: 'GitHub Light',
  paper: 'Catppuccin Latte',
}
export type Appearance = {
  theme: TerminalTheme
  font: string
  fontSize: number
  lineHeight: number
  ligatures: boolean
  cursorStyle: 'block' | 'underline' | 'bar'
  scrollback: number
  cursorBlink: boolean
  webgl: boolean
}
export const base: Appearance = {
  theme: 'Tokyo Night',
  font: '',
  fontSize: 14,
  lineHeight: 1.24,
  ligatures: false,
  cursorStyle: 'block',
  scrollback: 10000,
  cursorBlink: true,
  webgl: true,
}
const cursorStyles: Appearance['cursorStyle'][] = ['block', 'underline', 'bar']
export function resolveTerminalTheme(name: unknown): ITheme {
  return typeof name === 'string' && Object.hasOwn(themes, name)
    ? themes[name as TerminalTheme]
    : themes[base.theme]
}
export function mergeLook<T extends Appearance>(saved: unknown, current: T): T {
  const result = { ...current }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return result
  for (const name of Object.keys(base) as (keyof Appearance)[]) {
    if (!Object.hasOwn(saved, name)) continue
    const value = (saved as Record<string, unknown>)[name]
    if (typeof value !== typeof base[name]) continue
    if (name === 'theme') {
      if (typeof value !== 'string' || !Object.hasOwn(themes, value)) continue
    } else if (name === 'cursorStyle') {
      if (!cursorStyles.includes(value as Appearance['cursorStyle'])) continue
    } else if (name === 'fontSize') {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      Object.assign(result, { fontSize: Math.max(10, Math.min(30, Math.round(value))) })
      continue
    } else if (name === 'lineHeight') {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      Object.assign(result, { lineHeight: Math.max(1, Math.min(2, value)) })
      continue
    } else if (name === 'scrollback') {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      Object.assign(result, { scrollback: Math.max(1000, Math.min(100000, Math.round(value))) })
      continue
    }
    Object.assign(result, { [name]: value })
  }
  return result
}
export function partializeLook(state: Appearance): Appearance {
  return Object.fromEntries(Object.keys(base).map((k) => [k, state[k as keyof Appearance]])) as Appearance
}
export const useLook = create<Appearance & { update: (change: Partial<Appearance>) => void }>()(
  persist((set) => ({ ...base, update: (partial) => set(partial) }), {
    name: 'shellcraft.terminal.v1',
    partialize: (state) => partializeLook(state),
    merge: (saved, current) => mergeLook(saved, current),
  }),
)
export function options(p: Appearance): ITerminalOptions {
  const stack = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim()
  return {
    theme: resolveTerminalTheme(p.theme),
    fontFamily: (p.font.trim() ? JSON.stringify(p.font.trim()) + ', ' : '') + stack,
    fontSize: p.fontSize,
    lineHeight: p.lineHeight,
    cursorStyle: p.cursorStyle,
    cursorBlink: p.cursorBlink,
    scrollback: p.scrollback,
  }
}
