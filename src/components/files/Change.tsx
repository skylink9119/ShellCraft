import { literalInput } from '../../utils/literalInput'
import { useState } from 'react'
import type { Entry, Change } from '../../types/files'
import { Modal } from '../ops/Shared'
import { call, failure } from '../../utils/ipc'
import { refreshDirectory } from '../../stores/files'

export type Action = { op: 'mkdir' | 'touch' } | { op: 'delete' | 'chmod' | 'rename'; entry: Entry }
const names = {
  mkdir: '新建目录',
  touch: '新建文件',
  delete: '确认删除',
  chmod: '更改权限',
  rename: '重命名',
}
export function ChangeDialog({
  id,
  path,
  action,
  close,
}: {
  id: string
  path: string
  action: Action
  close: () => void
}) {
  const row = 'entry' in action ? action.entry : null
  const [name, set] = useState(row?.name ?? ''),
    [mode, change] = useState((row?.mode ?? 0) & 511),
    [busy, lock] = useState(false),
    [error, fail] = useState('')
  const op = action.op
  async function submit() {
    let changeRequest: Change
    if (op === 'chmod') changeRequest = { op, mode, name: row!.name }
    else if (op === 'delete') changeRequest = { op, name: row!.name, confirmed: row!.path }
    else {
      if (!name || /[/\\\x00-\x1f]/.test(name) || ['.', '..'].includes(name))
        return fail('请输入有效的单个名称')
      changeRequest = op === 'rename' ? { op, name: row!.name, to: name } : { op, name }
    }
    lock(true)
    try {
      await call('sftp_modify', { sessionId: id, path, changeRequest })
      close()
      refreshDirectory(id, path)
    } catch (e) {
      fail(failure(e))
    } finally {
      lock(false)
    }
  }
  return (
    <Modal
      close={() => {
        if (!busy) close()
      }}
    >
      <h2>{names[op]}</h2>
      <p>{row?.path ?? path}</p>
      {op === 'delete' ? (
        <p className="attention">此操作无法撤销。目录必须为空，符号链接仅删除链接本身。</p>
      ) : op === 'chmod' ? (
        <>
          <div className="modeGrid">
            {['所有者', '用户组', '其他人'].map((owner, i) => (
              <div key={i} className="checks">
                <b>{owner}</b>
                {['读取', '写入', '执行'].map((label, j) => {
                  const bit = 1 << (8 - i * 3 - j)
                  return (
                    <label key={j}>
                      <input
                        type="checkbox"
                        checked={!!(mode & bit)}
                        onChange={() => change(mode ^ bit)}
                      />
                      {label}
                    </label>
                  )
                })}
              </div>
            ))}
          </div>
          <pre>chmod {mode.toString(8).padStart(3, '0')} · 保留已有特殊权限位</pre>
        </>
      ) : (
        <label>
          名称
          <input
            {...literalInput}
            autoFocus
            value={name}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy && !e.nativeEvent.isComposing) void submit()
            }}
          />
        </label>
      )}
      {error && <p className="attention">{error}</p>}
      <div className="actions">
        <button className="plain" autoFocus={op === 'delete'} disabled={busy} onClick={close}>
          取消
        </button>
        <button
          className={op === 'delete' ? 'danger' : 'primary'}
          disabled={busy}
          onClick={() => void submit()}
        >
          {op === 'delete' ? '永久删除' : '确定'}
        </button>
      </div>
    </Modal>
  )
}
