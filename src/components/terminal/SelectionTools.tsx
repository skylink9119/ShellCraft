import { useLayoutEffect, useRef, useState } from 'react'
import { Check, Copy, Sparkles, Wrench, X } from 'lucide-react'
import type { Terminal } from '@xterm/xterm'
import { selectionPosition } from './selection'

type Props = {
  terminal: Terminal
  copy: () => Promise<boolean>
  explain: (mode: 'explain' | 'fix') => void
  close: () => void
}

export function SelectionTools({ terminal, copy, explain, close }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const revision = useRef(0)
  useLayoutEffect(() => {
    const bar = ref.current!
    const pane = bar.parentElement!
    const screen = terminal.element?.querySelector<HTMLElement>('.xterm-screen')
    if (!screen) return
    function place() {
      const range = terminal.getSelectionPosition()
      const box = screen!.getBoundingClientRect()
      const origin = pane.getBoundingClientRect()
      const pos = range && selectionPosition(
        range, terminal.buffer.active.viewportY, terminal.cols, terminal.rows,
        { left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height },
        bar.getBoundingClientRect(),
      )
      bar.style.visibility = pos ? 'visible' : 'hidden'
      if (pos) {
        bar.style.left = pos.left + 'px'
        bar.style.top = pos.top + 'px'
      }
    }
    const observer = new ResizeObserver(place)
    observer.observe(screen)
    observer.observe(bar)
    const listeners = [
      terminal.onScroll(place),
      terminal.onResize(place),
      terminal.onSelectionChange(() => {
        revision.current++
        setCopied(false)
        place()
      }),
    ]
    place()
    return () => {
      revision.current++
      observer.disconnect()
      listeners.forEach((listener) => listener.dispose())
    }
  }, [terminal])

  async function copySelected() {
    const id = revision.current
    if (await copy() && id === revision.current) setCopied(true)
  }

  return (
    <div ref={ref} className="aiSelection" role="toolbar" aria-label="选区操作"
      onPointerDown={(event) => event.preventDefault()}>
      <button className="selectionCopy" onClick={copySelected} aria-live="polite">
        {copied ? <Check /> : <Copy />}{copied ? '已复制' : '复制'}
      </button>
      <button title="AI 解释输出" aria-label="AI 解释输出" onClick={() => explain('explain')}>
        <Sparkles />
      </button>
      <button title="AI 排查修复" aria-label="AI 排查修复" onClick={() => explain('fix')}>
        <Wrench />
      </button>
      <button title="隐藏选区工具" aria-label="隐藏选区工具" onClick={close}>
        <X />
      </button>
    </div>
  )
}
