import { describe, expect, it } from 'vitest'
import { integerQrScale, readBlockQr, readQr } from './qr'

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

  it('handles inverse block output with an indent and trimmed trailing spaces', () => {
    const inverse = lines.map(
      (line) => '   ' + line.replace(/[ █▀▄]/g, (c) => ' ▀▄█'['█▄▀ '.indexOf(c)]!),
    )
    const code = parse(inverse)!
    expect(code.start).toBe(3)
    expect(code.pixels).toEqual(parse(lines)?.pixels)

    // Real xterm translateToString(true) strips trailing spaces on every row.
    const trimmed = inverse.map((line) => line.trimEnd())
    const trimmedCode = readQr((i) => trimmed[i], 1)!
    expect(trimmedCode.size).toBe(21)
    expect(trimmedCode.pixels).toEqual(parse(lines)?.pixels)
  })

  it('handles margin=0 half-block output even when trailing space is trimmed', () => {
    const tight = lines.slice(1, -1).map((line) => line.slice(2, 23).trimEnd())
    const code = readQr((i) => tight[i], 0)!
    expect(code).toMatchObject({ start: 0, top: 0, width: 21, rows: 11, size: 21 })
    expect(code.pixels).toEqual(parse(lines)?.pixels)
  })

  it('recognizes double-cell ANSI background QR codes with quiet zones', () => {
    const ref = parse(lines)!
    const dark = 40
    const light = 47
    const margin = 4
    const width = ref.size * 2 + margin * 2
    const rows: number[][] = []
    for (let q = 0; q < 2; q++) rows.push(Array(width).fill(light))
    for (let y = 0; y < ref.size; y++) {
      const row = Array(margin).fill(light)
      for (let x = 0; x < ref.size; x++) {
        const key = ref.pixels[y * ref.size + x] ? dark : light
        row.push(key, key)
      }
      row.push(...Array(margin).fill(light))
      rows.push(row)
    }
    for (let q = 0; q < 2; q++) rows.push(Array(width).fill(light))
    const code = readBlockQr((i) => rows[i], 2)!
    expect(code).toMatchObject({ start: 0, top: 0, width, rows: ref.size + 4, size: 21 })
    expect(code.pixels).toEqual(ref.pixels)
  })

  it('computes exact integer physical pixel scales for distortion-free modules', () => {
    expect(integerQrScale(49, 190, 2)).toEqual({ scale: 7, bitmap: 343, cssPx: 171.5 })
    expect(integerQrScale(29, 100, 1)).toEqual({ scale: 3, bitmap: 87, cssPx: 87 })
    expect(integerQrScale(49, 20, 1)).toEqual({ scale: 1, bitmap: 49, cssPx: 49 })
  })

  it('leaves neighbouring output outside the mask', () => {
    const rows = ['title', ...lines.slice(1, -1), 'next code']
    expect(parse(rows)).toMatchObject({ top: 1, rows: 11 })
    rows[5] += ' status'
    expect(parse(rows)).toBeUndefined()
  })

  it('ignores partial and truncated output', () => {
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
