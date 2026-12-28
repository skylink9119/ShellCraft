import type { IBufferRange } from '@xterm/xterm'

type Size = { width: number; height: number }
type Box = Size & { left: number; top: number }

// xterm returns zero-based buffer cells, with an exclusive end column.
// Measure its screen, not the outer pane (which includes padding and the header).
export function selectionPosition(
  range: IBufferRange,
  viewportY: number,
  cols: number,
  rows: number,
  screen: Box,
  bar: Size,
  cursorRow?: number,
) {
  if (!cols || !rows || !screen.width || !screen.height) return null
  const first = range.start.y - viewportY
  const nextLine = range.end.x === 0 && range.end.y > range.start.y
  const last = range.end.y - viewportY - (nextLine ? 1 : 0)
  if (first >= rows || last < 0) return null
  const gap = 6
  const cell = screen.height / rows
  const x = ((nextLine || last >= rows ? cols : range.end.x) * screen.width) / cols
  const y = Math.min(last, rows - 1) * cell
  const above = first * cell - gap - bar.height
  const below = y + cell + gap
  const side = x + gap + bar.width <= screen.width
  const top = side
    ? y + (cell - bar.height) / 2
    : below + bar.height <= screen.height
      ? below
      : above >= 0
        ? above
        : y - bar.height - gap
  const left = side ? x + gap : x - bar.width
  let offset = Math.max(0, Math.min(top, screen.height - bar.height))
  // Never cover a live prompt, even if the selection ends on the cursor row.
  if (cursorRow !== undefined && cursorRow >= 0 && cursorRow < rows) {
    const start = cursorRow * cell
    const end = start + cell
    if (offset < end && offset + bar.height > start) {
      if (start >= bar.height + gap) offset = start - bar.height - gap
      else if (end + bar.height + gap <= screen.height) offset = end + gap
      else return null
    }
  }
  return {
    left: screen.left + Math.max(0, Math.min(left, screen.width - bar.width)),
    top: screen.top + offset,
  }
}
