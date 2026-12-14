import type { ITheme, ITerminalOptions } from '@xterm/xterm'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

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
  'Catppuccin Mocha': palette(
    '#1e1e2e',
    '#cdd6f4',
    '#f5e0dc',
    '#45475a',
    '45475a f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5 bac2de 585b70 f38ba8 a6e3a1 f9e2af 89b4fa f5c2e7 94e2d5 a6adc8',
  ),
  'Tokyo Night': palette(
    '#1a1b26',
    '#c0caf5',
    '#7dcfff',
    '#33467c',
    '15161e f7768e 9ece6a e0af68 7aa2f7 bb9af7 7dcfff a9b1d6 565f89 ff7a93 b9f27c ffc777 82aaff c099ff 86e1fc c0caf5',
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
  'GitHub Light': palette(
    '#ffffff',
    '#24292f',
    '#0969da',
    '#b6d7ff',
    '24292f cf222e 116329 4d2d00 0969da 8250df 1b7c83 6e7781 57606a a40e26 1a7f37 9a6700 0550ae 8250df 0a7d80 8c959f',
  ),
}
export type Appearance = {
  theme: keyof typeof themes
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
export const useLook = create<Appearance & { update: (change: Partial<Appearance>) => void }>()(
  persist((set) => ({ ...base, update: (partial) => set(partial) }), { name: 'shellcraft.terminal.v1' }),
)
export function options(p: Appearance): ITerminalOptions {
  const stack = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim()
  return {
    theme: themes[p.theme],
    fontFamily: (p.font.trim() ? JSON.stringify(p.font.trim()) + ', ' : '') + stack,
    fontSize: p.fontSize,
    lineHeight: p.lineHeight,
    cursorStyle: p.cursorStyle,
    cursorBlink: p.cursorBlink,
    scrollback: p.scrollback,
  }
}
