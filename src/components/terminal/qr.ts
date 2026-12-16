import type { IBuffer, IBufferCell, IBufferLine, Terminal } from '@xterm/xterm'

// Reconstruct terminal QR bitmaps locally for crisp, scannable display at any window size.
// Payloads are never decoded or transmitted anywhere.
const blocks = '█▄▀ '
const finder = ' ▄▄▄▄▄ '
const inverseFinder = '█▀▀▀▀▀█'
const maxSide = 177
const scanMarginRows = 240

type Read = (index: number) => string | undefined
type ReadCells = (index: number) => number[] | undefined

export type QrCode = {
  start: number
  top: number
  width: number
  rows: number
  size: number
  pixels: Uint8Array<ArrayBuffer>
}

function validateQr(pixels: Uint8Array, size: number) {
  if (size < 21 || size > maxSide || size % 4 !== 1) return false
  // Require all three 7x7 finder patterns and both timing tracks so ordinary
  // block art, partial output, or lines with neighbouring text are never masked.
  for (const origin of [0, size - 7, (size - 7) * size]) {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3))
        if (pixels[origin + y * size + x] !== Number(ring !== 2)) return false
      }
    }
  }
  for (let i = 8; i < size - 8; i++) {
    const expected = 1 - (i % 2)
    if (pixels[6 * size + i] !== expected || pixels[i * size + 6] !== expected) return false
  }
  return true
}

export function readQr(read: Read, row: number): QrCode | undefined {
  const first = read(row)
  if (!first || !/^[ █▀▄]+$/.test(first)) return
  const inverted = first.trimStart().startsWith(inverseFinder)
  const marker = inverted ? inverseFinder : finder
  // translateToString(true) strips trailing spaces, which removes the final column
  // of a margin=0 non-inverted finder (' ▄▄▄▄▄ '). Pad one space when searching.
  const scanFirst = inverted ? first : first + ' '
  const left = scanFirst.indexOf(marker)
  const size = scanFirst.lastIndexOf(marker) + 7 - left
  if (left < 0 || size < 21 || size > maxSide || size % 4 !== 1) return

  const white = inverted ? ' ' : '█'
  let margin = 0
  if (inverted) {
    margin = Math.max(0, first.length - left - size)
  } else {
    const pad = first.slice(left + size).trimEnd()
    if (pad && !/^█+$/.test(pad)) return
    margin = pad.length
  }
  if (margin > 16 || margin > left) return
  const start = left - margin
  const width = size + margin * 2
  const height = (size + 1) / 2
  const pixels = new Uint8Array(size * size)
  const border = white.repeat(margin)
  for (let i = 0; i < height; i++) {
    const line = read(row + i)
    if (line === undefined || line.slice(0, start).trim() || line.slice(start + width).trim()) return
    if (margin > 0) {
      if (inverted) {
        if (line.slice(start, left).trim() || line.slice(left + size, left + size + margin).trim()) return
      } else if (
        line.slice(start, left) !== border ||
        line.slice(left + size, left + size + margin) !== border
      ) {
        return
      }
    }
    for (let x = 0; x < size; x++) {
      // Missing cells past trimmed line length are spaces (white in inverted mode,
      // black in margin=0 non-inverted mode).
      const ch = left + x < line.length ? line[left + x]! : ' '
      const value = blocks.indexOf(ch)
      if (value === -1) return
      const pair = inverted ? 3 - value : value
      const pos = 2 * i * size + x
      pixels[pos] = pair & 1
      if (i < height - 1) pixels[pos + size] = pair >> 1
      else if (pair & 2) return
    }
  }
  if (!validateQr(pixels, size)) return

  const padding = Math.floor(margin / 2)
  const blank = ' '.repeat(start) + white.repeat(width)
  let above = 0,
    below = 0
  const matchesQuietRow = (value: string | undefined) => {
    if (value === undefined) return false
    return inverted ? value.trim() === '' : value === blank || value.trimEnd() === blank
  }
  while (above < padding && matchesQuietRow(read(row - above - 1))) above++
  while (below < padding && matchesQuietRow(read(row + height + below))) below++
  return { start, top: row - above, width, rows: above + height + below, size, pixels }
}

function matchesBlockFinder(r0: number[], r1: number[], pos: number, dark: number, light: number) {
  if (pos < 0 || pos + 14 > r0.length || pos + 14 > r1.length || dark === light) return false
  for (let k = 0; k < 14; k++) {
    if (r0[pos + k] !== dark) return false
    const want = k < 2 || k >= 12 ? dark : light
    if (r1[pos + k] !== want) return false
  }
  return true
}

// Recognizes double-cell ANSI background or full-block QR codes (e.g. qrencode -t ANSI/ANSI256,
// google-authenticator, qrcode-terminal) where each module is 2 cells wide and 1 row tall.
export function readBlockQr(read: ReadCells, row: number): QrCode | undefined {
  const r0 = read(row)
  const r1 = read(row + 1)
  if (!r0 || !r1 || r0.length < 42 || r1.length < 42) return

  let left = -1,
    dark = 0,
    light = 0
  for (let x = 0; x + 14 <= r0.length && x + 14 <= r1.length; x++) {
    const d = r0[x]!
    const l = r1[x + 2]!
    if (d !== l && matchesBlockFinder(r0, r1, x, d, l)) {
      left = x
      dark = d
      light = l
      break
    }
  }
  if (left < 0) return

  let right = -1
  for (let x = r0.length - 14; x >= left + 28; x--) {
    if (matchesBlockFinder(r0, r1, x, dark, light)) {
      right = x
      break
    }
  }
  if (right < 0) return
  const cellSpan = right + 14 - left
  if (cellSpan % 2 !== 0) return
  const size = cellSpan / 2
  if (size < 21 || size > maxSide || size % 4 !== 1) return

  // Measure painted quiet-zone margin when light modules use a non-default color.
  let leftMargin = 0
  let rightMargin = 0
  if (light !== 0) {
    while (leftMargin < 32 && left - leftMargin - 1 >= 0 && r0[left - leftMargin - 1] === light)
      leftMargin++
    while (
      rightMargin < 32 &&
      left + cellSpan + rightMargin < r0.length &&
      r0[left + cellSpan + rightMargin] === light
    )
      rightMargin++
  }
  const margin = Math.min(leftMargin, rightMargin)
  const start = left - margin
  const width = cellSpan + margin * 2
  const pixels = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    const line = read(row + y)
    if (!line) return
    for (let c = 0; c < start; c++) if ((line[c] ?? 0) !== 0) return
    for (let c = start + width; c < line.length; c++) if ((line[c] ?? 0) !== 0) return
    if (margin > 0) {
      for (let c = start; c < left; c++) if ((line[c] ?? 0) !== light) return
      for (let c = left + cellSpan; c < start + width; c++) if ((line[c] ?? 0) !== light) return
    }
    for (let x = 0; x < size; x++) {
      const a = line[left + x * 2] ?? 0
      const b = line[left + x * 2 + 1] ?? 0
      if (a !== b || (a !== dark && a !== light)) return
      pixels[y * size + x] = a === dark ? 1 : 0
    }
  }
  if (!validateQr(pixels, size)) return

  const vPad = light !== 0 ? Math.min(16, Math.ceil(margin / 2)) : 0
  const isQuiet = (cells: number[] | undefined) => {
    if (!cells || cells.length < start + width) return false
    for (let c = 0; c < start; c++) if ((cells[c] ?? 0) !== 0) return false
    for (let c = start; c < start + width; c++) if (cells[c] !== light) return false
    for (let c = start + width; c < cells.length; c++) if ((cells[c] ?? 0) !== 0) return false
    return true
  }
  let above = 0,
    below = 0
  while (above < vPad && isQuiet(read(row - above - 1))) above++
  while (below < vPad && isQuiet(read(row + size + below))) below++
  return { start, top: row - above, width, rows: above + size + below, size, pixels }
}

type LogicalLine = {
  startRow: number
  endRow: number
  text: string
  rows: IBufferLine[]
}

function collectLogicalLines(buffer: IBuffer, minRow: number, maxRow: number): LogicalLine[] {
  let start = Math.max(0, minRow)
  while (start > 0 && buffer.getLine(start)?.isWrapped) start--
  const limit = Math.min(buffer.length - 1, maxRow)
  const out: LogicalLine[] = []
  let r = start
  while (r <= limit) {
    const head = buffer.getLine(r)
    if (!head) break
    const rows: IBufferLine[] = [head]
    let end = r
    while (end + 1 < buffer.length && buffer.getLine(end + 1)?.isWrapped) {
      end++
      const next = buffer.getLine(end)
      if (next) rows.push(next)
    }
    // Keep full cell widths on wrapped prefix segments so trailing spaces at the wrap
    // boundary are never dropped and column offsets stay exact across wraps.
    let text = ''
    for (let i = 0; i < rows.length; i++) {
      text += rows[i]!.translateToString(i === rows.length - 1)
    }
    out.push({ startRow: r, endRow: end, text, rows })
    r = end + 1
  }
  return out
}

function colorKey(mode: number, color: number, isDefault: boolean, kind: 0 | 1) {
  if (isDefault) return kind
  // xterm stores color mode in bits 24-25 (CM_MASK = 0x3000000) and color in bits 0-23.
  // Offset by +2 so 0/1 remain dedicated default-bg / default-fg sentinels.
  return 2 + (mode & 0x3000000) + (color & 0xffffff)
}

function extractCellColors(line: LogicalLine, scratch: IBufferCell): number[] | undefined {
  // Fast reject any logical line containing text other than spaces or full blocks.
  if (line.text && !/^[ █]+$/.test(line.text)) return
  const keys: number[] = []
  let hasStyled = false
  let lastNonZero = -1
  for (const row of line.rows) {
    for (let c = 0; c < row.length; c++) {
      const cell = row.getCell(c, scratch)
      if (!cell) {
        keys.push(0)
        continue
      }
      const ch = cell.getChars()
      if (ch !== '' && ch !== ' ' && ch !== '█') return
      const filled = ch === '█'
      const useFg = filled !== Boolean(cell.isInverse())
      const key = useFg
        ? colorKey(cell.getFgColorMode(), cell.getFgColor(), cell.isFgDefault(), 1)
        : colorKey(cell.getBgColorMode(), cell.getBgColor(), cell.isBgDefault(), 0)
      if (key !== 0) {
        hasStyled = true
        lastNonZero = keys.length
      }
      keys.push(key)
    }
  }
  if (!hasStyled || lastNonZero < 27) return
  keys.length = Math.min(keys.length, lastNonZero + 15)
  return keys
}

export function integerQrScale(modules: number, maxCssPx: number, dpr: number) {
  const safeDpr = Math.max(1, Number.isFinite(dpr) ? dpr : 1)
  const availPhys = Math.floor(Math.max(0, maxCssPx) * safeDpr)
  const scale = Math.max(1, Math.floor(availPhys / modules))
  const bitmap = modules * scale
  return { scale, bitmap, cssPx: bitmap / safeDpr }
}

function paintQr(canvas: HTMLCanvasElement, size: number, pixels: Uint8Array, maxCssPx: number) {
  const modules = size + 8
  const dpr = Math.max(1, window.devicePixelRatio || 1)
  const { scale, bitmap, cssPx } = integerQrScale(modules, maxCssPx, dpr)
  if (canvas.width !== bitmap || canvas.height !== bitmap) {
    canvas.width = bitmap
    canvas.height = bitmap
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, bitmap, bitmap)
  ctx.fillStyle = '#000000'
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i]) {
      ctx.fillRect((4 + (i % size)) * scale, (4 + Math.floor(i / size)) * scale, scale, scale)
    }
  }
  const display = Math.min(cssPx, Math.max(40, maxCssPx))
  canvas.style.width = display + 'px'
  canvas.style.height = display + 'px'
}

type Overlay = {
  node: HTMLDivElement
  inner: HTMLDivElement
  canvas: HTMLCanvasElement
  code: QrCode
  lastSize: number
  lastDpr: number
}

export function attachQr(terminal: Terminal) {
  const screen = terminal.element?.querySelector<HTMLElement>('.xterm-screen')
  if (!screen) return
  const layer = document.createElement('div')
  layer.className = 'terminalQrLayer'
  screen.append(layer)

  const overlays = new Map<number, Overlay>()
  let zoomDialog: HTMLDialogElement | null = null
  let frame = 0

  function closeZoom() {
    if (!zoomDialog) return
    const dialog = zoomDialog
    zoomDialog = null
    if (dialog.open) dialog.close()
    dialog.remove()
  }

  function openZoom(code: QrCode) {
    closeZoom()
    const dialog = document.createElement('dialog')
    dialog.className = 'sessionDialog qrDialog'
    dialog.setAttribute('aria-label', '二维码预览')
    const head = document.createElement('div')
    head.className = 'dialogHead'
    const title = document.createElement('h2')
    title.textContent = '二维码预览'
    const grow = document.createElement('div')
    grow.className = 'grow'
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'plain'
    closeBtn.textContent = '关闭'
    closeBtn.addEventListener('click', closeZoom)
    head.append(title, grow, closeBtn)

    const wrap = document.createElement('div')
    wrap.className = 'qrZoomStage'
    const canvas = document.createElement('canvas')
    const target = Math.min(window.innerWidth * 0.72, window.innerHeight * 0.68, 420)
    paintQr(canvas, code.size, code.pixels, Math.max(160, target))
    wrap.append(canvas)

    const hint = document.createElement('p')
    hint.textContent = `本地重绘（${code.size}×${code.size} 模块），未解码内容。按 Esc 关闭。`
    dialog.append(head, wrap, hint)
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault()
      closeZoom()
    })
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) closeZoom()
    })
    document.body.append(dialog)
    zoomDialog = dialog
    dialog.showModal()
  }

  function createOverlay(code: QrCode): Overlay {
    const node = document.createElement('div')
    node.className = 'terminalQr'
    const inner = document.createElement('div')
    inner.className = 'terminalQrInner'
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    const zoom = document.createElement('button')
    zoom.type = 'button'
    zoom.className = 'qrZoomBtn'
    zoom.title = '放大二维码'
    zoom.textContent = '放大'
    zoom.addEventListener('pointerdown', (e) => e.stopPropagation())
    zoom.addEventListener('click', (e) => {
      e.stopPropagation()
      const current = Array.from(overlays.values()).find((o) => o.node === node)
      if (current) openZoom(current.code)
    })
    inner.append(canvas, zoom)
    node.append(inner)
    layer.append(node)
    return { node, inner, canvas, code, lastSize: 0, lastDpr: 0 }
  }

  function clear() {
    for (const { node } of overlays.values()) node.remove()
    overlays.clear()
  }

  function refresh() {
    const buffer = terminal.buffer.active
    if (
      !screen ||
      terminal.hasSelection() ||
      buffer.type === 'alternate' ||
      terminal.cols < 2 ||
      terminal.rows < 1
    ) {
      clear()
      return
    }
    const screenW = screen.clientWidth
    const screenH = screen.clientHeight
    if (screenW < 24 || screenH < 24) {
      clear()
      return
    }

    const first = buffer.viewportY
    const last = first + terminal.rows - 1
    const logical = collectLogicalLines(buffer, first - scanMarginRows, last + scanMarginRows)
    const readText: Read = (i) => logical[i]?.text
    const cellScratch = buffer.getNullCell()
    const cellCache = new Map<number, number[] | undefined>()
    const readCells: ReadCells = (i) => {
      if (i < 0 || i >= logical.length) return
      if (!cellCache.has(i)) cellCache.set(i, extractCellColors(logical[i]!, cellScratch))
      return cellCache.get(i)
    }

    const cellW = screenW / terminal.cols
    const cellH = screenH / terminal.rows
    const dpr = Math.max(1, window.devicePixelRatio || 1)
    const stale = new Set(overlays.keys())

    for (let i = 0; i < logical.length; i++) {
      const line = logical[i]!
      let code: QrCode | undefined
      if (line.text.includes('▄▄▄▄▄') || line.text.includes('▀▀▀▀▀')) {
        code = readQr(readText, i)
      }
      if (!code && (!line.text || /^[ █]+$/.test(line.text))) {
        code = readBlockQr(readCells, i)
      }
      if (!code) continue

      const topLine = logical[code.top]
      const bottomLine = logical[code.top + code.rows - 1]
      if (!topLine || !bottomLine) continue
      const physTop = topLine.startRow
      const physBottom = bottomLine.endRow
      i = code.top + code.rows - 1
      if (physBottom < first || physTop > last) continue

      let wrapped = code.start + code.width > terminal.cols
      if (!wrapped) {
        for (let k = code.top; k < code.top + code.rows; k++) {
          if (logical[k]!.endRow > logical[k]!.startRow) {
            wrapped = true
            break
          }
        }
      }

      const key = topLine.startRow
      let entry = overlays.get(key)
      const prev = entry?.code
      const pixelsChanged =
        !prev ||
        code.size !== prev.size ||
        !code.pixels.every((v, idx) => v === prev.pixels[idx])
      if (!entry) {
        entry = createOverlay(code)
        overlays.set(key, entry)
      } else {
        entry.code = code
      }
      stale.delete(key)

      const maskLeft = wrapped ? 0 : code.start * cellW
      const maskWidth = wrapped ? screenW : Math.min(screenW - maskLeft, code.width * cellW)
      const maskTop = (physTop - first) * cellH
      const maskHeight = (physBottom - physTop + 1) * cellH

      entry.node.style.left = maskLeft + 'px'
      entry.node.style.top = maskTop + 'px'
      entry.node.style.width = maskWidth + 'px'
      entry.node.style.height = maskHeight + 'px'

      // If the QR block is taller than the viewport (short window or split pane),
      // fit and center the square canvas inside the visible vertical band so the whole
      // code stays scannable instead of getting clipped off-screen.
      const visTop = Math.max(0, maskTop)
      const visBottom = Math.min(screenH, maskTop + maskHeight)
      const visH = Math.max(0, visBottom - visTop)
      const clampVertical = maskHeight > screenH - 4 && visH >= Math.min(screenH * 0.55, 96)
      const boxW = maskWidth
      const boxH = clampVertical ? visH : maskHeight
      entry.inner.style.top = clampVertical ? visTop - maskTop + 'px' : '0px'
      entry.inner.style.height = boxH + 'px'

      const maxCss = Math.max(40, Math.min(boxW, boxH) - 8)
      const quantized = Math.floor(maxCss)
      if (pixelsChanged || entry.lastSize !== quantized || entry.lastDpr !== dpr) {
        paintQr(entry.canvas, code.size, code.pixels, maxCss)
        entry.lastSize = quantized
        entry.lastDpr = dpr
      }
      entry.node.dataset.compact = String(quantized < 190 || wrapped)
    }

    for (const key of stale) {
      overlays.get(key)?.node.remove()
      overlays.delete(key)
    }
  }

  function schedule() {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      refresh()
    })
  }

  const render = terminal.onRender(schedule)
  const resize = terminal.onResize(schedule)
  const scroll = terminal.onScroll(schedule)
  const select = terminal.onSelectionChange(schedule)
  const observer = new ResizeObserver(schedule)
  observer.observe(screen)
  window.addEventListener('resize', schedule)

  return () => {
    cancelAnimationFrame(frame)
    render.dispose()
    resize.dispose()
    scroll.dispose()
    select.dispose()
    observer.disconnect()
    window.removeEventListener('resize', schedule)
    closeZoom()
    clear()
    layer.remove()
  }
}
