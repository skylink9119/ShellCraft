import type { Layout, Split } from '../types/session'
export type Rect = { left: number; top: number; width: number; height: number }
type Size = Pick<Rect, 'width' | 'height'>
// Room for the controls and at least one full row at the largest font setting.
const paneSize = { width: 224, height: 136 }
export function geometry(root: Layout, viewport?: Size) {
  const minimums = new Map<Layout, Size>()
  function measure(node: Layout): Size {
    let min = paneSize
    if (typeof node !== 'string') {
      const a = measure(node.a),
        b = measure(node.b)
      min =
        node.axis === 'x'
          ? { width: a.width + b.width, height: Math.max(a.height, b.height) }
          : { width: Math.max(a.width, b.width), height: a.height + b.height }
    }
    minimums.set(node, min)
    return min
  }
  const minimum = measure(root)
  const panes: { id: string; rect: Rect }[] = [],
    bars: { split: Split; rect: Rect }[] = []
  function visit(node: Layout, r: Rect) {
    if (typeof node === 'string') {
      panes.push({ id: node, rect: r })
      return
    }
    const size = node.axis === 'x' ? 'width' : 'height',
      pos = node.axis === 'x' ? 'left' : 'top'
    // Preserve the preferred ratio in the session, even when space is tight.
    let ratio = node.ratio
    if (viewport) {
      const available = (Math.max(viewport[size], minimum[size]) * r[size]) / 100
      const low = minimums.get(node.a)![size] / available
      const high = 1 - minimums.get(node.b)![size] / available
      ratio = Math.max(low, Math.min(high, ratio))
    }
    bars.push({ split: { ...node, ratio }, rect: r })
    const first = r[size] * ratio
    visit(node.a, { ...r, [size]: first })
    visit(node.b, { ...r, [pos]: r[pos] + first, [size]: r[size] - first })
  }
  visit(root, { left: 0, top: 0, width: 100, height: 100 })
  return { panes, bars, minimum }
}
export function change(
  root: Layout,
  id: string,
  replace: (old: Layout) => Layout | null,
): Layout | null {
  if (typeof root === 'string') return root === id ? replace(root) : root
  if (root.id === id) return replace(root)
  const a = change(root.a, id, replace),
    b = change(root.b, id, replace)
  return !a ? b : !b ? a : { ...root, a, b }
}
export function fuzzy(value: string, query: string) {
  let at = 0
  const source = value.toLowerCase()
  for (const c of query.toLowerCase().trim()) {
    const i = source.indexOf(c, at)
    if (i < 0) return false
    at = i + 1
  }
  return true
}

// Reuse only geometry. A new transport must not inherit old PTY queues or IDs.
export function renew(root: Layout, focused: string, generate: () => string) {
  const states: Record<string, 'opening'> = {}
  let focus = ''
  function visit(node: Layout): Layout {
    const id = generate()
    if (typeof node !== 'string') return { ...node, id, a: visit(node.a), b: visit(node.b) }
    if (node === focused) focus = id
    states[id] = 'opening'
    return id
  }
  const next = visit(root)
  return { root: next, focus: focus || Object.keys(states)[0]!, states }
}
