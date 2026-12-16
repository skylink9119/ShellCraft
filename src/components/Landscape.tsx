import { useEffect, useRef } from 'react'
import { useColorMode, type ColorMode } from '../themes/appearance'

type Scene = {
  sky: [string, string, string, string]
  starRgb: string
  starCross: string
  glowInner: string
  glowOuter: string
  moonTop: string
  moonBottom: string
  cloud: string
  meteorRgb: string
  ridge1: [string, string]
  ridge2: [string, string]
  ridge3: string
  ridge4: string
  waterHue: number
  waterSat: number
  waterLight: number
  waterShade: string
  waterShimmer: string
  shore: string
}

const scenes: Record<ColorMode, Scene> = {
  obsidian: {
    sky: ['#101b31', '#164054', '#236a76', '#70c5b0'],
    starRgb: '204,255,243',
    starCross: '#bdffed80',
    glowInner: '#79edc865',
    glowOuter: '#7df9c800',
    moonTop: '#b8ffdf',
    moonBottom: '#99edcf',
    cloud: '#a1ffe934',
    meteorRgb: '179,249,230',
    ridge1: ['#438b8c', '#69b4aa'],
    ridge2: ['#225668', '#47888f'],
    ridge3: '#133d50',
    ridge4: '#0c2939',
    waterHue: 187,
    waterSat: 44,
    waterLight: 37,
    waterShade: '#09263b4d',
    waterShimmer: '#9fffdc98',
    shore: '#081a27',
  },
  midnight: {
    sky: ['#0e132c', '#1a2757', '#2f4587', '#7aa2f7'],
    starRgb: '216,228,255',
    starCross: '#c4d8ff88',
    glowInner: '#8ab4ff66',
    glowOuter: '#8ab4ff00',
    moonTop: '#dce8ff',
    moonBottom: '#b2ccff',
    cloud: '#b8d0ff30',
    meteorRgb: '192,216,255',
    ridge1: ['#4a63a3', '#7590cf'],
    ridge2: ['#2a3c70', '#4f65a3'],
    ridge3: '#1a2750',
    ridge4: '#101835',
    waterHue: 224,
    waterSat: 48,
    waterLight: 36,
    waterShade: '#0b122b52',
    waterShimmer: '#b8d4ff96',
    shore: '#0a0f24',
  },
  slate: {
    sky: ['#182233', '#253d56', '#3a627b', '#87b8cc'],
    starRgb: '220,238,248',
    starCross: '#cbe5f580',
    glowInner: '#8cc9e05e',
    glowOuter: '#8cc9e000',
    moonTop: '#d9f0fa',
    moonBottom: '#b0d9eb',
    cloud: '#bde0f030',
    meteorRgb: '205,232,245',
    ridge1: ['#51768c', '#79a1b5'],
    ridge2: ['#314d63', '#527790'],
    ridge3: '#213649',
    ridge4: '#152434',
    waterHue: 204,
    waterSat: 36,
    waterLight: 38,
    waterShade: '#1020304d',
    waterShimmer: '#bfe6f594',
    shore: '#101b27',
  },
  nord: {
    sky: ['#1d2534', '#2c3d55', '#42607a', '#88c0d0'],
    starRgb: '229,233,240',
    starCross: '#d8dee980',
    glowInner: '#88c0d060',
    glowOuter: '#88c0d000',
    moonTop: '#e5f4f8',
    moonBottom: '#b7dde8',
    cloud: '#c4e3ec32',
    meteorRgb: '198,232,242',
    ridge1: ['#5e81ac', '#81a1c1'],
    ridge2: ['#3b4f69', '#5a7696'],
    ridge3: '#2b394d',
    ridge4: '#1f2938',
    waterHue: 202,
    waterSat: 34,
    waterLight: 41,
    waterShade: '#1722304d',
    waterShimmer: '#bfe6f092',
    shore: '#18202c',
  },
  espresso: {
    sky: ['#1e1513', '#422820', '#7a4530', '#e3a66b'],
    starRgb: '255,236,214',
    starCross: '#ffe0ba80',
    glowInner: '#f2b87966',
    glowOuter: '#f2b87900',
    moonTop: '#ffebd0',
    moonBottom: '#f2c896',
    cloud: '#ffd8ae32',
    meteorRgb: '255,220,180',
    ridge1: ['#8c5c45', '#b88263'],
    ridge2: ['#59382a', '#825641'],
    ridge3: '#3b241c',
    ridge4: '#261712',
    waterHue: 26,
    waterSat: 40,
    waterLight: 34,
    waterShade: '#1c100c52',
    waterShimmer: '#ffd8a894',
    shore: '#170e0b',
  },
  light: {
    sky: ['#8bb5d4', '#a7cde3', '#c8e3ee', '#e9f4f8'],
    starRgb: '255,255,255',
    starCross: '#ffffff70',
    glowInner: '#ffffff78',
    glowOuter: '#ffffff00',
    moonTop: '#ffffff',
    moonBottom: '#eaf6fb',
    cloud: '#ffffff55',
    meteorRgb: '255,255,255',
    ridge1: ['#7ca5be', '#9cc0d6'],
    ridge2: ['#56819c', '#77a0b8'],
    ridge3: '#3c627b',
    ridge4: '#29485c',
    waterHue: 202,
    waterSat: 42,
    waterLight: 66,
    waterShade: '#4a769138',
    waterShimmer: '#ffffffb0',
    shore: '#213a4a',
  },
  paper: {
    sky: ['#c9ab88', '#dec29e', '#edd8ba', '#f9efe0'],
    starRgb: '255,250,242',
    starCross: '#fff7eb70',
    glowInner: '#fff3de88',
    glowOuter: '#fff3de00',
    moonTop: '#fffaf0',
    moonBottom: '#fae5c3',
    cloud: '#fff8ec55',
    meteorRgb: '255,248,235',
    ridge1: ['#ad8e6e', '#c9ab8a'],
    ridge2: ['#85674c', '#a38364'],
    ridge3: '#614834',
    ridge4: '#423023',
    waterHue: 34,
    waterSat: 38,
    waterLight: 64,
    waterShade: '#6e523836',
    waterShimmer: '#fff4dfaa',
    shore: '#332419',
  },
}

// A small deterministic pixel landscape. Repaints only when the workspace color mode changes.
function draw(ctx: CanvasRenderingContext2D, s: Scene) {
  let seed = 97
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const rect = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c
    ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h))
  }
  const w = 600,
    h = 150
  const sky = ctx.createLinearGradient(0, 0, 0, 123)
  s.sky.forEach((color, i) => sky.addColorStop(i / 3, color))
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  for (let i = 0; i < 160; i++) {
    const x = rand() * w,
      y = rand() * 80
    rect(x, y, 1, 1, `rgba(${s.starRgb},${rand() * 0.85})`)
    if (i % 21 === 0) {
      rect(x - 1, y, 3, 1, s.starCross)
      rect(x, y - 1, 1, 3, s.starCross)
    }
  }
  const glow = ctx.createRadialGradient(438, 52, 21, 438, 52, 83)
  glow.addColorStop(0, s.glowInner)
  glow.addColorStop(1, s.glowOuter)
  ctx.fillStyle = glow
  ctx.fillRect(340, 0, 200, 140)
  for (let y = -21; y <= 21; y++) {
    const half = Math.round(Math.sqrt(21.4 ** 2 - y * y))
    rect(438 - half, 52 + y, half * 2, 1, y > 10 ? s.moonBottom : s.moonTop)
  }
  for (let i = 0; i < 62; i++) rect(190 + rand() * 425, 49 + rand() * 36, rand() * 40, 1, s.cloud)
  for (const [x, y] of [
    [330, 32],
    [502, 25],
    [361, 18],
  ] as const) {
    for (let i = 0; i < 18; i++)
      rect(x + i, y - i * 0.45, 2, 1, `rgba(${s.meteorRgb},${0.82 - i / 22})`)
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
    s.ridge1[0],
    0,
    s.ridge1[1],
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
    s.ridge2[0],
    0,
    s.ridge2[1],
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
    s.ridge3,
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
    s.ridge4,
    9,
  )
  for (let y = 116; y < h; y++) {
    rect(0, y, w, 1, `hsl(${s.waterHue} ${s.waterSat}% ${s.waterLight - (y - 116) * 0.7}%)`)
    for (let i = 0; i < 60; i++) rect(rand() * w, y, rand() * 23, 1, s.waterShade)
    for (let i = 0; i < 4; i++)
      rect(438 + (rand() - 0.5) * (y - 96) * 1.5, y, rand() * 12, 1, s.waterShimmer)
  }
  for (let x = 0; x < w; x++) {
    const y = 143 - Math.max(0, Math.abs(x - 427) - 55) * 0.29 + Math.sin(0.06 * x) * 2
    rect(x, y, 1, h - y, s.shore)
    if (rand() < 0.35 && (x < 330 || x > 523)) pine(x, y + 3, 10 + rand() * 32, s.shore)
  }
  for (const [x, y, size] of [
    [267, 111, 57],
    [285, 119, 44],
    [316, 134, 35],
    [542, 128, 46],
    [561, 122, 72],
    [591, 115, 89],
  ] as const)
    pine(x, y, size, s.shore)
}

export function Landscape() {
  const mode = useColorMode()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (ctx) draw(ctx, scenes[mode])
  }, [mode])
  return <canvas aria-hidden="true" width={600} height={150} ref={canvas} />
}
