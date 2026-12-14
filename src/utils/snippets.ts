export type Snippet = { id: string; group: string; name: string; command: string }
export const defaults: Snippet[] = [
  ['Docker', '运行中的容器', 'docker ps'],
  ['Docker', '容器日志', 'docker logs --tail {{lines}} -- {{container}}'],
  ['Systemd', '服务状态', 'systemctl status -- {{service}}'],
  ['Systemd', '最近的服务日志', 'journalctl -u {{service}} -n {{lines}}'],
  ['网络排查', '网络接口', 'ip -brief address'],
  ['网络排查', '本机监听端口', 'ss -lntup'],
  ['网络排查', '域名解析', 'getent hosts {{host}}'],
].map(([group, name, command], i) => ({
  group: group!,
  name: name!,
  command: command!,
  id: 'builtin-' + i,
}))
const placeholder = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g
const control = /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/
export function fields(template: string) {
  if (!template.trim() || template.length > 4096 || control.test(template))
    throw Error('请输入单行命令，最多 4096 个字符')
  const matches = Array.from(template.matchAll(placeholder))
  if (/[{}]{2}/.test(template.replace(placeholder, ''))) throw Error('变量格式应为 {{name}}')
  // Restrict templates to unquoted, whole-word parameters. Plain commands can still contain quotes.
  if (
    matches.length &&
    (/['"`\\$]/.test(template) ||
      matches.some((m) => {
        const i = m.index!,
          end = i + m[0].length
        return (i > 0 && template[i - 1] !== ' ') || (end < template.length && template[end] !== ' ')
      }))
  )
    throw Error('请将变量作为独立参数，以空格分隔。含变量的模板不支持引号、转义或 $')
  return [...new Set(matches.map((m) => m[1]!))]
}
export function expand(template: string, values: Record<string, string>) {
  fields(template)
  return template.replace(placeholder, (_, key: string) => {
    const v = Object.hasOwn(values, key) ? values[key] : undefined
    if (!v || v.length > 1024 || control.test(v)) throw Error('请填写有效的单行参数 ' + key)
    return "'" + v.replaceAll("'", "'\\''") + "'"
  })
}
