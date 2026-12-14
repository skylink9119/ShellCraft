import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
const tokens = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8')
const accents = ['mint', 'blue', 'violet', 'amber', 'rose']
function luminance(hex) {
  const s = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  return [0.2126, 0.7152, 0.0722].reduce((y, weight, i) => {
    const channel = parseInt(s.slice(i * 2, i * 2 + 2), 16) / 255
    return y + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
  }, 0)
}
const palette = (selector) =>
  Object.fromEntries(
    [
      ...tokens
        .split(selector)[1]
        .split('}')[0]
        .matchAll(/--([\w-]+):\s*#([\da-f]+);/gi),
    ].map((m) => [m[1], m[2]]),
  )
const base = palette(':root {')
describe.each(['obsidian', 'slate', 'light'])('%s text on accent', (mode) => {
  const colors = mode === 'obsidian' ? base : { ...base, ...palette("data-theme='" + mode + "'") }
  it.each(accents)('%s meets 4.5:1', (accent) => {
    const a = luminance(colors[accent]),
      b = luminance(colors['text-on-accent'])
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
  })
})
