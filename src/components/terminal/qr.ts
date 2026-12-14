import type { Terminal } from '@xterm/xterm'

// qrencode UTF8 and ANSIUTF8 pack two vertical modules into each terminal cell.
// Reconstruct the bitmap only. The payload is never decoded or sent elsewhere.
const blocks = '█▄▀ '
const finder = ' ▄▄▄▄▄ '
const inverseFinder = '█▀▀▀▀▀█'
const maxSide = 177
type Read = (index: number) => string | undefined

export function readQr(read: Read, row: number) {
  const first = read(row)
  if (!first || !/^[ █▀▄]+$/.test(first)) return
  const inverted = first.trimStart().startsWith(inverseFinder)
  const marker = inverted ? inverseFinder : finder
  const left = first.indexOf(marker)
  const size = first.lastIndexOf(marker) + 7 - left
  if (left < 0 || size < 21 || size > maxSide || size % 4 !== 1) return

  const white = inverted ? ' ' : '█'
  const pad = first.slice(left + size).trimEnd()
  const margin = inverted ? first.length - left - size : pad.length
  if (margin > 16 || margin > left) return
  const start = left - margin
  const width = size + margin * 2
  const height = (size + 1) / 2
  const pixels = new Uint8Array(size * size)
  const border = white.repeat(margin)
  for (let i = 0; i < height; i++) {
    const line = read(row + i)
    if (!line || line.slice(0, start).trim() || line.slice(start + width).trim()) return
    if (line.slice(start, left) !== border || line.slice(left + size, left + size + margin) !== border)
      return
    for (let x = 0; x < size; x++) {
      const value = blocks.indexOf(line[left + x] ?? '?')
      if (value === -1) return
      const pair = inverted ? 3 - value : value
      const pos = 2 * i * size + x
      pixels[pos] = pair & 1
      if (i < height - 1) pixels[pos + size] = pair >> 1
      else if (pair & 2) return
    }
  }

  // Require all three finder patterns and the two timing tracks. Never cover
  // ordinary block art, partial output or a line containing other text.
  for (const origin of [0, size - 7, (size - 7) * size]) {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3))
        if (pixels[origin + y * size + x] !== Number(ring !== 2)) return
      }
    }
  }
  for (let i = 8; i < size - 8; i++) {
    const expected = 1 - (i % 2)
    if (pixels[6 * size + i] !== expected || pixels[i * size + 6] !== expected) return
  }

  const blank = ' '.repeat(start) + white.repeat(width)
  const padding = Math.floor(margin / 2)
  let above = 0,
    below = 0
  while (above < padding && read(row - above - 1) === blank) above++
  while (below < padding && read(row + height + below) === blank) below++
  return { start, top: row - above, width, rows: above + height + below, size, pixels }
}

type Code = NonNullable<ReturnType<typeof readQr>>

function draw(code: Code) {
  const mask = document.createElement('div')
  mask.className = 'terminalQr'
  mask.setAttribute('aria-hidden', 'true')
  const canvas = document.createElement('canvas')
  // One bitmap pixel per module and a four-module white quiet zone.
  canvas.width = canvas.height = code.size + 8
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'
  for (let i = 0; i < code.pixels.length; i++) {
    if (code.pixels[i]) ctx.fillRect(4 + (i % code.size), 4 + Math.floor(i / code.size), 1, 1)
  }
  mask.append(canvas)
  return mask
}

export function attachQr(terminal: Terminal) {
  const screen = terminal.element?.querySelector<HTMLElement>('.xterm-screen')
  if (!screen) return
  const overlays = new Map<number, { node: HTMLElement; code: Code }>()
  function clear() {
    for (const { node } of overlays.values()) node.remove()
    overlays.clear()
  }
  function refresh(start: number, end: number) {
    const buffer = terminal.buffer.active
    if (!screen || terminal.hasSelection() || buffer.type === 'alternate') return clear()
    const first = buffer.viewportY
    const last = first + terminal.rows - 1
    const lines = new Map<number, string | undefined>()
    const read: Read = (n) => {
      if (n < 0 || n >= buffer.length) return
      if (!lines.has(n)) {
        const line = buffer.getLine(n)
        lines.set(n, line && !line.isWrapped ? line.translateToString(true) : undefined)
      }
      return lines.get(n)
    }
    // Normal shell output only needs a quick check of the damaged rows.
    if (!overlays.size) {
      let i = first + start
      while (i <= first + end && !/[█▄▀]/.test(read(i) ?? '')) i++
      if (i > first + end) return
    }
    const stale = new Set(overlays.keys())
    let row = first
    // The viewport can begin part-way through a code in scrollback.
    while (row > 0 && first - row < Math.ceil(maxSide / 2) + 8 && /^[ █▀▄]+$/.test(read(row) ?? ''))
      row--
    for (; row <= last; row++) {
      const line = read(row)
      if (!line || (!line.includes('▄▄▄▄▄') && !line.includes('▀▀▀▀▀'))) continue
      const code = readQr(read, row)
      if (!code || code.top + code.rows <= first || code.start + code.width > terminal.cols) continue
      let entry = overlays.get(row)
      const previous = entry?.code
      if (
        !previous ||
        code.size !== previous.size ||
        !code.pixels.every((v, i) => v === previous.pixels[i])
      ) {
        entry?.node.remove()
        const node = draw(code)
        if (!node) continue
        screen.append(node)
        entry = { node, code }
        overlays.set(row, entry)
      }
      if (!entry) continue
      const { node } = entry
      stale.delete(row)
      node.style.left = (100 * code.start) / terminal.cols + '%'
      node.style.top = (100 * (code.top - first)) / terminal.rows + '%'
      node.style.width = (100 * code.width) / terminal.cols + '%'
      node.style.height = (100 * code.rows) / terminal.rows + '%'
      row = code.top + code.rows - 1
    }
    for (const row of stale) {
      overlays.get(row)?.node.remove()
      overlays.delete(row)
    }
  }
  const render = terminal.onRender(({ start, end }) => refresh(start, end))
  const select = terminal.onSelectionChange(() => refresh(0, terminal.rows - 1))
  return () => {
    render.dispose()
    select.dispose()
    clear()
  }
}
