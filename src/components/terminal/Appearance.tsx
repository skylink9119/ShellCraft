import { base, themes, useLook, type Appearance } from '../../themes/terminal'
import { Check } from 'lucide-react'
export function TerminalSettings() {
  const look = useLook()
  const theme = themes[look.theme]
  return (
    <>
      <h2>终端外观</h2>
      <div className="themeList">
        {(Object.keys(themes) as Appearance['theme'][]).map((name) => {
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
                {[t.red, t.green, t.yellow, t.blue, t.magenta].map((c) => (
                  <i key={c} style={{ background: c! }} />
                ))}
                {name === look.theme && <Check />}
              </span>
              {name}
            </button>
          )
        })}
      </div>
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
