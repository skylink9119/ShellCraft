import { Sparkles, SquareTerminal } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { usePreferences } from '../../stores/workspace'
export function Modal({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className="sessionDialog opsDialog"
      ref={ref}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      {children}
    </dialog>
  )
}
export function Resize({
  axis,
  min,
  max,
  size,
}: {
  axis: 'aiWidth' | 'rightWidth' | 'monitorHeight' | 'fileHeight'
  min: number
  max: number
  size: number
}) {
  const vertical = axis === 'rightWidth' || axis === 'aiWidth'
  const start = useRef([0, 0] as [number, number])
  const adjust = (n: number) =>
    usePreferences.getState().set({ [axis]: Math.max(min, Math.min(max, n)) })
  return (
    <div
      role="separator"
      aria-label={
        axis === 'aiWidth'
          ? 'AI 助手宽度'
          : vertical
            ? '快捷命令宽度'
            : axis === 'fileHeight'
              ? '文件面板高度'
              : '监控详情高度'
      }
      tabIndex={0}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={size}
      className={'handle ' + (vertical ? 'width rightResize' : 'height')}
      onPointerDown={(e) => {
        start.current = [size, vertical ? e.clientX : e.clientY]
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          adjust(start.current[0] + start.current[1] - (vertical ? e.clientX : e.clientY))
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') adjust(size + 12)
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') adjust(size - 12)
      }}
    />
  )
}

export function DrawerTabs({ ai, onSwitch }: { ai: boolean; onSwitch: () => void }) {
  return (
    <div className="segments" role="group" aria-label="右栏内容">
      <button type="button" aria-pressed={!ai} onClick={ai ? onSwitch : undefined}>
        <SquareTerminal aria-hidden />
        快捷命令
      </button>
      <button type="button" aria-pressed={ai} onClick={ai ? undefined : onSwitch}>
        <Sparkles aria-hidden />
        AI 助手
      </button>
    </div>
  )
}
