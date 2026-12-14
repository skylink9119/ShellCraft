import { describe, expect, it } from 'vitest'
import { readQr } from './qr'

// qrencode -t UTF8 -m 2 ShellCraft
const lines = [
  '█████████████████████████',
  '██ ▄▄▄▄▄ █▀█ █ █ ▄▄▄▄▄ ██',
  '██ █   █ █▄█▄▄▀█ █   █ ██',
  '██ █▄▄▄█ █   ▄▄█ █▄▄▄█ ██',
  '██▄▄▄▄▄▄▄█ █▄█▄█▄▄▄▄▄▄▄██',
  '██  ▀ ▀▀▄ ██  ▄▀▄  ▀  ▀██',
  '██▀█▀ ▀█▄▀ ▄▄▄▀█  ▀▀▄█▄██',
  '██▄▄▄███▄█  █▄█▀██▄██▀▄██',
  '██ ▄▄▄▄▄ █▄▄▀▄▄█▄▄ █▄ ▀██',
  '██ █   █ █▀█▄█▄█▀▀█▀▀ ▀██',
  '██ █▄▄▄█ █▀▀▄ ▀█▄  █▄█▄██',
  '██▄▄▄▄▄▄▄█▄▄█████▄█▄█▄███',
  '█████████████████████████',
]
const parse = (rows: string[]) => readQr((i) => rows[i], 1)

describe('terminal QR rendering', () => {
  it('preserves the exact modules including the odd last scanline', async () => {
    const code = parse(lines)!
    expect(code).toMatchObject({ start: 0, top: 0, width: 25, rows: 13, size: 21 })
    // Reference bits from qrencode -t ASCII -m 0 ShellCraft, one byte per module.
    const hash = await crypto.subtle.digest('SHA-256', code.pixels)
    expect(Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')).toBe(
      'f0cc4716fb278a04bfa382be6848c1bc06d17431ae8646e30a3f4d172b4043e5',
    )
  })

  it('handles inverse block output with an indent', () => {
    const inverse = lines.map(
      (line) => '   ' + line.replace(/[ █▀▄]/g, (c) => ' ▀▄█'['█▄▀ '.indexOf(c)]!),
    )
    const code = parse(inverse)!
    expect(code.start).toBe(3)
    expect(code.pixels).toEqual(parse(lines)?.pixels)
  })

  it('leaves neighbouring output outside the mask', () => {
    const rows = ['title', ...lines.slice(1, -1), 'next code']
    expect(parse(rows)).toMatchObject({ top: 1, rows: 11 })
    rows[5] += ' status'
    expect(parse(rows)).toBeUndefined()
  })

  it('ignores partial and wrapped output', () => {
    expect(parse(lines.slice(0, -2))).toBeUndefined()
    expect(readQr((i) => (i === 6 ? undefined : lines[i]), 1)).toBeUndefined()
    expect(parse(lines.map((line) => line.slice(0, 20)))).toBeUndefined()
  })

  it('rejects damaged finders, timing tracks and unrelated block art', () => {
    for (const [y, x] of [
      [10, 2],
      [4, 10],
      [5, 8],
    ] as const) {
      const rows = lines.slice()
      const row = rows[y]!
      rows[y] = row.slice(0, x) + (row[x] === '█' ? ' ' : '█') + row.slice(x + 1)
      expect(parse(rows)).toBeUndefined()
    }
    expect(parse(lines.map(() => '█'.repeat(25)))).toBeUndefined()
  })
})
