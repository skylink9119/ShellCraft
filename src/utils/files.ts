export function validPath(path: string) {
  return path.startsWith('/') && !/[\x00-\x1f\x7f-\x9f\\\u202a-\u202e\u2066-\u2069]/.test(path)
}
export function oscPath(value: string) {
  const match = /^file:\/\/[^/]*(\/.*)$/s.exec(value)
  if (!match) return
  try {
    const path = value.startsWith('file://shellcraft-manual/')
      ? match[1]!
      : decodeURIComponent(match[1]!)
    if (validPath(path)) return path
  } catch {
    return
  }
}
export function cdCommand(path: string) {
  if (!validPath(path)) throw Error('无效的远端路径')
  return "cd '" + path.replaceAll("'", "'\\''") + "'"
}
export function crumbs(path: string) {
  const parts = path.split('/').filter(Boolean)
  return [
    { name: '/', path: '/' },
    ...parts.map((name, i) => ({ name, path: '/' + parts.slice(0, i + 1).join('/') })),
  ]
}
export function formatSize(n: number) {
  const i = Math.max(0, Math.min(4, Math.floor(Math.log2(n || 1) / 10)))
  return Number((n / 1024 ** i).toFixed(1)) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB'][i]!
}
export function language(path: string) {
  const name = path.toLowerCase().split('/').at(-1)!
  if (/^dockerfile([.-]|$)/.test(name)) return 'Dockerfile'
  if (path.toLowerCase().includes('/nginx/') || /^nginx/.test(name)) return 'Nginx'
  const ext = name.split('.').at(-1)!
  const table: Record<string, string> = {
    yaml: 'YAML',
    yml: 'YAML',
    json: 'JSON',
    sh: 'Shell',
    bash: 'Shell',
    zsh: 'Shell',
    bashrc: 'Shell',
    zshrc: 'Shell',
    ini: 'INI',
    properties: 'INI',
    conf: 'INI',
    env: 'INI',
    py: 'Python',
    js: 'JavaScript',
    jsx: 'JavaScript',
    mjs: 'JavaScript',
    ts: 'TypeScript',
    tsx: 'TypeScript',
  }
  return Object.hasOwn(table, ext) ? table[ext]! : '纯文本'
}
