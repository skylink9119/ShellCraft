import { useEffect, useRef } from 'react'

// A small deterministic pixel landscape. One paint per mount, no animation loop.
function draw(ctx: CanvasRenderingContext2D) {
  let seed = 97
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c
    ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h))
  }
  const w = 600,
    h = 150
  const sky = ctx.createLinearGradient(0, 0, 0, 123)
  ;['#101b31', '#164054', '#236a76', '#70c5b0'].forEach((color, i) => sky.addColorStop(i / 3, color))
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 160; i++) {
    const x = rand() * w,
      y = rand() * 80
    rect(x, y, 1, 1, `rgba(204,255,243,${rand() * 0.85})`)
    if (i % 21 === 0) {
      rect(x - 1, y, 3, 1, '#bdffed80')
      rect(x, y - 1, 1, 3, '#bdffed80')
    }
  }
  const glow = ctx.createRadialGradient(438, 52, 21, 438, 52, 83)
  glow.addColorStop(0, '#79edc865')
  glow.addColorStop(1, '#7df9c800')
  ctx.fillStyle = glow
  ctx.fillRect(340, 0, 200, 140)
  for (let y = -21; y <= 21; y++) {
    const half = Math.round(Math.sqrt(21.4 ** 2 - y * y))
    rect(438 - half, 52 + y, half * 2, 1, y > 10 ? '#99edcf' : '#b8ffdf')
  }
  for (let i = 0; i < 62; i++) rect(190 + rand() * 425, 49 + rand() * 36, rand() * 40, 1, '#a1ffe934')
  for (const [x, y] of [
    [330, 32],
    [502, 25],
    [361, 18],
  ] as const) {
    for (let i = 0; i < 18; i++) rect(x + i, y - i * 0.45, 2, 1, `rgba(179,249,230,${0.82 - i / 22})`)
  }
  function pine(x: number, y: number, size: number, color: string) {
    rect(x, y - size, 1, size, color)
    for (let n = 1; n < size * 0.91; n++) {
      const r = (0.6 + ((n % Math.ceil(size / 5)) / size) * 2 + rand() * 0.35) * n * 0.2
      rect(x - r, y - size + n, r * 2, 1, color)
    }
  }
  function ridge(points: [number, number][], color: string, trees = 0, lit?: string) {
    let j = 0
    for (let x = 0; x < w; x++) {
      if (x > points[j + 1]![0]) j++
      const [a, b] = points[j]!,
        [d, e] = points[j + 1]!
      const z =
        b +
        ((e - b) * (x - a)) / (d - a) +
        1.4 * Math.sin(x * 0.23) +
        0.8 * Math.sin(0.72 * x) +
        rand() * 2
      rect(x, z, 1, 117 - z, color)
      if (lit && b > e)
        rect(x, z, 1, (3 + Math.sin(x * 0.6) * 2 + rand() * 6) * (1 - (d - x) / (d - a)), lit)
      if (trees && rand() < 0.65) pine(x, z + 2, 3 + rand() * trees, color)
    }
  }
  ridge(
    [
      [0, 70],
      [266, 80],
      [307, 60],
      [349, 82],
      [382, 65],
      [404, 78],
      [426, 72],
      [443, 83],
      [476, 62],
      [520, 81],
      [600, 53],
    ],
    '#438b8c',
    0,
    '#69b4aa',
  )
  ridge(
    [
      [0, 70],
      [250, 94],
      [315, 76],
      [333, 79],
      [372, 48],
      [401, 80],
      [415, 84],
      [434, 97],
      [470, 78],
      [521, 43],
      [540, 64],
      [556, 60],
      [600, 90],
    ],
    '#225668',
    0,
    '#47888f',
  )
  ridge(
    [
      [0, 64],
      [292, 74],
      [361, 91],
      [410, 109],
      [437, 115],
      [501, 87],
      [538, 85],
      [600, 51],
    ],
    '#133d50',
    5,
  )
  ridge(
    [
      [0, 62],
      [288, 91],
      [335, 90],
      [383, 111],
      [429, 117],
      [475, 108],
      [508, 93],
      [600, 79],
    ],
    '#0c2939',
    9,
  )
  for (let y = 116; y < h; y++) {
    rect(0, y, w, 1, `hsl(187 44% ${37 - (y - 116) * 0.7}%)`)
    for (let i = 0; i < 60; i++) rect(rand() * w, y, rand() * 23, 1, '#09263b4d')
    for (let i = 0; i < 4; i++)
      rect(438 + (rand() - 0.5) * (y - 96) * 1.5, y, rand() * 12, 1, '#9fffdc98')
  }
  for (let x = 0; x < w; x++) {
    const y = 143 - Math.max(0, Math.abs(x - 427) - 55) * 0.29 + Math.sin(0.06 * x) * 2
    rect(x, y, 1, h - y, '#081a27')
    if (rand() < 0.35 && (x < 330 || x > 523)) pine(x, y + 3, 10 + rand() * 32, '#081a27')
  }
  for (const [x, y, size] of [
    [267, 111, 57],
    [285, 119, 44],
    [316, 134, 35],
    [542, 128, 46],
    [561, 122, 72],
    [591, 115, 89],
  ] as const)
    pine(x, y, size, '#081a27')
}
export function Landscape() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (ctx) draw(ctx)
  }, [])
  return <canvas aria-hidden="true" width={600} height={150} ref={canvas} />
}
