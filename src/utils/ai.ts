import type { Answer, Events, Envelope, Provider, Kind } from '../types/ai'
export const kinds: Record<Kind, string> = {
  ollama: 'Ollama',
  openai: 'OpenAI 兼容',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
}
export const presets = {
  ollama: ['http://localhost:11434', 'qwen2.5:0.5b'],
  openai: ['https://api.openai.com/v1', ''],
  anthropic: ['https://api.anthropic.com/v1', ''],
  gemini: ['https://generativelanguage.googleapis.com/v1beta', ''],
} as const
export function provider(kind: Kind = 'ollama'): Provider {
  const [baseUrl, model] = presets[kind]
  return {
    id: '',
    name: kinds[kind],
    kind,
    baseUrl,
    model,
    temperature: 0.2,
    system: '',
    systemProxy: false,
    hasKey: false,
  }
}
export type EventBody = Envelope & Events[keyof Events]
export function applyEvent(a: Answer, e: EventBody, error: string): Answer {
  if (a.id !== e.requestId || e.seq <= a.seq || a.state !== 'busy') return a
  const next = { ...a, seq: e.seq }
  if ('text' in e) return { ...next, text: a.text + e.text }
  if ('advice' in e) return { ...next, cards: [...a.cards, e.advice] }
  if ('code' in e) return { ...next, state: 'failed', error, cards: [] }
  if (e.reason === 'stop') return { ...next, state: 'done' }
  return {
    ...next,
    cards: [],
    state: e.reason === 'limit' ? 'failed' : 'cancelled',
    error: e.reason === 'limit' ? '输出超出限制，已停用未完成的命令' : '已停止',
  }
}
export function safeLine(s: string) {
  return (
    !!s.trim() &&
    s.length <= 4096 &&
    !/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/.test(s) &&
    !s.includes('[REDACTED]')
  )
}

// Deliberately match a whole invocation. Extra arguments or operators can
// change a command's meaning, so never describe a prefix as the whole script.
const commandHelp = new Map([
  ['pwd', '显示当前工作目录的路径。'],
  ['df -h', '列出已挂载文件系统的容量、已用和可用空间。-h 用 K、M、G 等单位显示大小。'],
  ['df -i', '查看每个文件系统的 inode 使用情况，帮助排查有剩余空间却无法新建文件的问题。'],
  ['du -sh .', '汇总当前目录占用的磁盘空间。-s 只显示总计，-h 自动选择大小单位。'],
  ['free -h', '查看内存和交换空间。-h 自动选择大小单位，available 是可供新程序使用的估算值。'],
  ['ls -la', '以长格式列出当前目录内容。-l 显示权限等详情，-a 包含隐藏项。'],
  ['ls -al', '以长格式列出当前目录内容。-a 包含隐藏项，-l 显示权限等详情。'],
  ['uname -a', '显示内核、主机名和硬件架构等系统信息。-a 请求所有可用字段。'],
  ['uptime', '查看运行时长、登录用户数以及最近 1、5、15 分钟的平均负载。'],
  ['whoami', '显示当前进程有效用户 ID 对应的用户名。'],
])
export function explainLocally(code: string) {
  return safeLine(code) ? commandHelp.get(code.trim().replace(/ +/g, ' ')) : undefined
}
