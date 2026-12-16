import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
const accents = ['mint', 'cyan', 'blue', 'indigo', 'violet', 'rose', 'coral', 'amber']
function rgb(hex) {
  const s = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16))
}
function luminance(channels) {
  return [0.2126, 0.7152, 0.0722].reduce((y, weight, i) => {
    const channel = channels[i] / 255
    return y + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  }, 0)
}
const block = (selector) => tokens.split(selector)[1].split('}')[0]
const palette = (selector) =>
  Object.fromEntries(
    [...block(selector).matchAll(/--([\w-]+):\s*#([\da-f]+);/gi)].map((m) => [m[1], m[2]]),
  )
const base = palette(':root {')
describe.each(['obsidian', 'midnight', 'slate', 'nord', 'espresso', 'light', 'paper'])(
  '%s text on accent',
  (mode) => {
  const selector = mode === 'obsidian' ? ':root {' : "data-theme='" + mode + "'"
  const colors = { ...base, ...palette(selector) }
  it('keeps muted glass text legible over white and black', () => {
    const [r, g, b, alpha] = block(selector)
      .match(/--bg-glass: rgba\(([^)]+)\)/)[1]
      .split(',')
      .map(Number)
    const text = luminance(rgb(colors['glass-text-muted']))
    for (const backdrop of [0, 255]) {
      const surface = luminance([r, g, b].map((c) => Math.round(alpha * c + (1 - alpha) * backdrop)))
      expect((Math.max(text, surface) + 0.05) / (Math.min(text, surface) + 0.05)).toBeGreaterThanOrEqual(
        4.5,
      )
    }
  })
  it.each(accents)('%s meets 4.5:1', (accent) => {
    const a = luminance(rgb(colors[accent])),
      b = luminance(rgb(colors['text-on-accent']))
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
  })
})
