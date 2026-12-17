import { literalInput } from '../../utils/literalInput'
import {
  base,
  companionTerminalTheme,
  lightTerminalThemes,
  resolveTerminalTheme,
  themes,
  useLook,
  type Appearance,
  type TerminalTheme,
} from '../../themes/terminal'
import { useColorMode } from '../../themes/appearance'
import { Check, Sparkles } from 'lucide-react'

export function TerminalSettings() {
  const look = useLook()
  const mode = useColorMode()
  const theme = resolveTerminalTheme(look.theme)
  const suggested = companionTerminalTheme[mode]
  const names = Object.keys(themes) as TerminalTheme[]
  const darkNames = names.filter((n) => !lightTerminalThemes.has(n))
  const lightNames = names.filter((n) => lightTerminalThemes.has(n))

  function renderGrid(list: TerminalTheme[]) {
    return (
      <div className="themeList">
        {list.map((name) => {
          const t = themes[name]
          return (
            <button
              key={name}
              onClick={() => look.update({ theme: name })}
              aria-pressed={look.theme === name}
              style={{ background: t.background!, color: t.foreground! }}
            >
              <div className="miniShell" aria-hidden="true">
                <i style={{ color: t.green! }}>❯</i> ls <em style={{ color: t.blue! }}>~/src</em>
              </div>
              <span>
                {[t.red, t.green, t.yellow, t.blue, t.magenta].map((c, i) => (
                  <i key={i} style={{ background: c! }} />
                ))}
                {name === look.theme && <Check />}
              </span>
              {name}
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <>
      <div className="terminalSectionHead">
        <h2>终端外观</h2>
        <button
          type="button"
          className="plain"
          disabled={look.theme === suggested}
          title={'切换到与当前外观搭配的 ' + suggested}
          onClick={() => look.update({ theme: suggested })}
        >
          <Sparkles />
          匹配当前外观（{suggested}）
        </button>
      </div>
      <div className="themeGroupLabel">深色配色（{darkNames.length}）</div>
      {renderGrid(darkNames)}
      <div className="themeGroupLabel">浅色配色（{lightNames.length}）</div>
      {renderGrid(lightNames)}
      <div
        className="previewText"
        style={{
          background: theme.background!,
          color: theme.foreground!,
          fontSize: look.fontSize,
          lineHeight: look.lineHeight,
          fontFamily: (look.font ? JSON.stringify(look.font) + ',' : '') + 'var(--mono)',
          fontVariantLigatures: look.ligatures ? 'normal' : 'none',
        }}
      >
        <div className="previewTitle">
          <b>终端预览</b>
          <span>{look.theme}</span>
        </div>
        <span style={{ color: theme.green! }}>dev</span> <span style={{ color: theme.blue! }}>~</span> $
        echo <span style={{ color: theme.yellow! }}>"ShellCraft"</span>{' '}
        <span style={{ color: theme.cursor! }}>
          {look.cursorStyle === 'bar' ? '│' : look.cursorStyle === 'underline' ? '_' : '█'}
        </span>
      </div>
      <div className="box look">
        <label>
          首选等宽字体
          <input
            {...literalInput}
            value={look.font}
            placeholder="系统默认回退栈"
            onChange={(e) => look.update({ font: e.target.value })}
          />
        </label>
        {(
          [
            ['fontSize', '字号', 10, 30, 1],
            ['lineHeight', '行高', 1, 2, 0.02],
            ['scrollback', '回滚行数', 1000, 100000, 1000],
          ] as const
        ).map(([key, title, min, max, step]) => (
          <label key={key}>
            {title}
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={look[key]}
              onChange={(e) => look.update({ [key]: Number(e.target.value) })}
            />
            <code>{look[key]}</code>
          </label>
        ))}
        <label>
          光标样式
          <select
            value={look.cursorStyle}
            onChange={(e) => look.update({ cursorStyle: e.target.value as Appearance['cursorStyle'] })}
          >
            <option value="block">方块</option>
            <option value="bar">竖线</option>
            <option value="underline">下划线</option>
          </select>
        </label>
        <div className="checks">
          {(['ligatures', 'cursorBlink', 'webgl'] as const).map((key, i) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={look[key]}
                onChange={() => look.update({ [key]: !look[key] })}
              />
              {['字体连字', '光标闪烁', 'WebGL 加速'][i]}
            </label>
          ))}
        </div>
      </div>
      <button className="plain" onClick={() => look.update(base)}>
        重置终端外观
      </button>
    </>
  )
}
