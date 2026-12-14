import { ArrowUp, ArrowDown, RotateCw, X } from 'lucide-react'
import { activeTask, cancel, enqueue, patchFile } from '../../stores/files'
import type { Task } from '../../types/files'
import { formatSize } from '../../utils/files'
import { Tool } from '../Chrome'
const label = {
  queued: '排队中',
  running: '传输中',
  cancelling: '取消中',
  done: '已完成',
  cancelled: '已取消',
  failed: '失败',
}
export function Queue({ id, tasks }: { id: string; tasks: Task[] }) {
  return (
    <div className="fileScroll">
      <div className="queueSummary">
        最多同时传输两个文件
        <div className="grow" />
        <button onClick={() => patchFile(id, { tasks: tasks.filter(activeTask) })}>清除已结束</button>
      </div>
      {tasks.map((t) => {
        const name = t.upload ? t.local.split(/[\\/]/).at(-1) : t.remote.split('/').at(-1)
        return (
          <div className="taskRow" key={t.transferId}>
            {t.upload ? <ArrowUp /> : <ArrowDown />}
            <div className="grow min-w-0">
              <div className="truncate" title={t.local + ' · ' + t.remote}>
                {name}
              </div>
              <progress max={t.total || 1} value={t.state === 'done' ? t.total || 1 : t.bytes} />
              {t.error && <div className="attention">{t.error}</div>}
            </div>
            <span>
              {t.state === 'running' ? formatSize(t.bytesPerSec) + '/s' : label[t.state]}
              <small>
                {formatSize(t.state === 'done' ? t.total : t.bytes)} / {formatSize(t.total)}
              </small>
            </span>
            {activeTask(t) ? (
              <Tool name="取消传输" disabled={t.state === 'cancelling'} onClick={() => void cancel(t)}>
                <X />
              </Tool>
            ) : t.state !== 'done' ? (
              <Tool name="重新传输" onClick={() => void enqueue(t)}>
                <RotateCw />
              </Tool>
            ) : null}
          </div>
        )
      })}
      {!tasks.length && <div className="fileEmpty">暂无传输任务</div>}
    </div>
  )
}
