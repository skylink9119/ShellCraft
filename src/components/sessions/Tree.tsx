import { literalInput } from '../../utils/literalInput'
import { useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  Folder,
  Plus,
  Search,
  Star,
  SquarePen,
  Trash2,
  FileInput,
  Server,
  Clock3,
  Layers,
  RefreshCw,
} from 'lucide-react'
import { blank, type Profile } from '../../types/session'
import { useSessions, runEdit, start } from '../../stores/sessions'
import { fuzzy } from '../../utils/layout'
import { Tool } from '../Chrome'

export function Tree() {
  const { book, show, error, sessions } = useSessions()
  const [query, setQuery] = useState(''),
    [recent, setRecent] = useState(false),
    [fold, setFold] = useState<Record<string, boolean>>({})
  const list = book.profiles.filter((p) => fuzzy([p.name, p.host, p.user, p.group].join(' '), query))
  const sorted = list.sort(
    (a, b) =>
      Number(b.favorite) - Number(a.favorite) || b.lastUsed - a.lastUsed || a.name.localeCompare(b.name),
  )
  function leaf(p: Profile) {
    const live = Object.values(sessions).some(
      (s) => s.profile.id === p.id && Object.values(s.states).includes('ready'),
    )
    return (
      <div key={p.id} className="treeLine">
        <button
          className="treeName"
          title={p.user + '@' + p.host + ':' + p.port + ' · ' + p.group}
          onClick={() => start(p)}
        >
          <span className={'hostIcon ' + (live ? 'online' : '')} style={{ color: p.color }}>
            <Server />
          </span>
          <span>{p.name}</span>
          {p.favorite && <Star className="star" />}
        </button>
        <div className="treeActions">
          <Tool
            name={p.favorite ? '取消收藏' : '收藏'}
            onClick={() => runEdit({ op: 'favorite', id: p.id })}
          >
            <Star />
          </Tool>
          <Tool name="编辑会话" onClick={() => show({ kind: 'form', profile: p })}>
            <SquarePen />
          </Tool>
          <Tool name="删除会话" onClick={() => show({ kind: 'delete', profile: p })}>
            <Trash2 />
          </Tool>
        </div>
      </div>
    )
  }
  function tree(path: string): React.ReactNode {
    const prefix = path ? path + '/' : ''
    return (
      <>
        {sorted.filter((p) => p.group === path).map(leaf)}
        {book.groups
          .filter((g) => g.startsWith(prefix) && !g.slice(prefix.length).includes('/'))
          .map((g) => {
            const collapsed = fold[g]
            return (
              <div key={g}>
                <div className="treeLine">
                  <button
                    className="treeName folder"
                    onClick={() => setFold({ ...fold, [g]: !collapsed })}
                  >
                    {collapsed ? <ChevronRight /> : <ChevronDown />}
                    <Folder />
                    <span>{g.slice(prefix.length)}</span>
                  </button>
                  <div className="treeActions">
                    <Tool name="添加会话" onClick={() => show({ kind: 'form', profile: blank(g) })}>
                      <Plus />
                    </Tool>
                    <Tool
                      name="新建子分组"
                      onClick={() => show({ kind: 'group', old: '', path: g + '/' })}
                    >
                      <FolderPlus />
                    </Tool>
                    <Tool name="管理分组" onClick={() => show({ kind: 'group', old: g, path: g })}>
                      <SquarePen />
                    </Tool>
                  </div>
                </div>
                {!collapsed && <div className="treeIndent">{tree(g)}</div>}
              </div>
            )
          })}
      </>
    )
  }
  return (
    <div className="tree flex flex-col">
      <div className="treeTitle flex items-center">
        <b>会话管理</b>
        <div className="grow" />
        <Tool name="新建分组" onClick={() => show({ kind: 'group', old: '', path: '' })}>
          <FolderPlus />
        </Tool>
        <Tool name="新建会话" onClick={() => show({ kind: 'form', profile: blank() })}>
          <Plus />
        </Tool>
      </div>
      <label className="treeSearch">
        <Search />
        <input
          {...literalInput}
          aria-label="搜索会话"
          type="search"
          placeholder="搜索会话…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="treeFilters">
        <button className={!recent ? 'good' : ''} onClick={() => setRecent(false)}>
          <Layers />
          全部
        </button>
        <button className={recent ? 'good' : ''} onClick={() => setRecent(true)}>
          <Clock3 />
          最近
        </button>
        <div className="grow" />
        <Tool name="刷新会话" onClick={() => runEdit({ op: 'list' })}>
          <RefreshCw />
        </Tool>
      </div>
      {error && <small className="bad">{error}</small>}
      <div className="treeScroll">
        {recent
          ? sorted
              .filter((p) => p.lastUsed)
              .sort((a, b) => b.lastUsed - a.lastUsed)
              .map(leaf)
          : query
            ? sorted.map(leaf)
            : tree('')}
        {recent && !list.some((p) => p.lastUsed) ? (
          <small>暂无最近连接</small>
        ) : query && !list.length ? (
          <small>未找到匹配的会话</small>
        ) : (
          !recent &&
          !book.profiles.length &&
          !book.groups.length && (
            <button className="createEmpty" onClick={() => show({ kind: 'form', profile: blank() })}>
              <Plus />
              添加 SSH 会话
            </button>
          )
        )}
      </div>
      <button className="nav minor" onClick={() => show({ kind: 'import' })}>
        <FileInput />
        导入 SSH 配置
      </button>
    </div>
  )
}
