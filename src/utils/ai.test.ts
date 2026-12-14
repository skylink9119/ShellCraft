import { expect, it } from 'vitest'
import { applyEvent, safeLine, provider, explainLocally } from './ai'
import type { Answer } from '../types/ai'
const start: Answer = {
  id: 'r',
  leaf: 'a',
  mode: 'inline',
  prompt: 'hi',
  text: '',
  cards: [],
  seq: 0,
  state: 'busy',
  error: '',
  scope: '',
  model: 'local',
}
const e = { requestId: 'r', sessionId: 's', seq: 1 }
it('never fills a control character or a multiline string', () => {
  for (const s of ['', 'ls\npwd', 'pwd\r', 'a\u001b[3m', '\t', '\u202eabc', 'token=[REDACTED]'])
    expect(safeLine(s)).toBe(false)
  expect(safeLine('echo 你好')).toBe(true)
})
it('rejects late or mismatched packets and discards partial suggestions on cancellation', () => {
  const first = applyEvent(start, { ...e, text: '你好' }, '')
  expect(first.text).toBe('你好')
  expect(applyEvent(first, { ...e, text: 'echo' }, '')).toBe(first)
  expect(applyEvent(first, { ...e, requestId: 'other', seq: 2, text: 'hi' }, '')).toBe(first)
  const second = applyEvent(
    first,
    { ...e, seq: 2, blockId: 0, advice: { code: 'pwd', blocked: false, reasons: [] } },
    '',
  )
  const stopped = applyEvent(second, { ...e, seq: 3, reason: 'cancelled' }, '')
  expect(stopped.cards).toHaveLength(0)
  expect(applyEvent(stopped, { ...e, seq: 4, text: 'late' }, '')).toBe(stopped)
})
it('defaults to a local service, with no credential', () => {
  expect(provider().baseUrl).toBe('http://localhost:11434')
  expect(provider().hasKey).toBe(false)
})
it('only annotates a complete, recognized invocation', () => {
  expect(explainLocally('df   -h')).toContain('可用空间')
  for (const s of ['pwd && ls', 'df -h /var', 'pwd\nls', 'pwd\r', 'df -h; echo ok', 'unknown'])
    expect(explainLocally(s)).toBeUndefined()
})
