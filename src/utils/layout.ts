import type { Layout, Split } from '../types/session'
export type Rect = { left: number; top: number; width: number; height: number }
export function geometry(root: Layout) {
  const panes: { id: string; rect: Rect }[] = [],
    bars: { split: Split; rect: Rect }[] = []
  function visit(node: Layout, r: Rect) {
    if (typeof node === 'string') {
      panes.push({ id: node, rect: r })
      return
    }
    bars.push({ split: node, rect: r })
    const size = node.axis === 'x' ? 'width' : 'height',
      pos = node.axis === 'x' ? 'left' : 'top'
    const first = r[size] * node.ratio
    visit(node.a, { ...r, [size]: first })
    visit(node.b, { ...r, [pos]: r[pos] + first, [size]: r[size] - first })
  }
  visit(root, { left: 0, top: 0, width: 100, height: 100 })
  return { panes, bars }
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
