import { useState } from 'react'
import {
  useWorkspace,
  useUI,
  ui,
  update,
  navigate,
} from '../../store/workspace'
import { Panel, Heading } from '../../components/Common'
export function openNote(name: string) {
  if (!name.trim() || name in Object.prototype || name.length > 110) return
  update((w) =>
    Object.hasOwn(w.notes, name)
      ? w
      : { ...w, notes: { ...w.notes, [name]: '# ' + name + '\n' } },
  )
  navigate('notes')
  ui({ note: name })
}
export function NotesPage() {
  const notes = useWorkspace((s) => s.data.notes),
    chosen = useUI((s) => s.note),
    name = Object.hasOwn(notes, chosen) ? chosen : Object.keys(notes)[0],
    [search, setSearch] = useState(''),
    text = notes[name] || '',
    links = [
      ...new Set([...text.matchAll(/\[\[([^\[\]]+)\]\]/g)].map((m) => m[1])),
    ],
    back = Object.keys(notes).filter((k) =>
      notes[k].includes('[[' + name + ']]'),
    )
  function download() {
    const url = URL.createObjectURL(
        new Blob([text], { type: 'text/markdown;charset=utf-8' }),
      ),
      a = document.createElement('a')
    a.href = url
    a.download = name.replace(/[\\/:*?"<>|]/g, '-') + '.md'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <>
      <Heading
        title="双链笔记库"
        sub={'本地笔记 · ' + Object.keys(notes).length + ' 篇'}
        action={
          <button
            className="primary"
            onClick={() => ui({ dialog: { kind: 'note' } })}
          >
            ＋ 新笔记
          </button>
        }
      />
      <div className="noteLayout">
        <Panel title="工作室笔记">
          <div className="pad">
            <input
              aria-label="搜索笔记"
              placeholder="搜索标题或正文"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {Object.entries(notes)
              .filter(([n, v]) =>
                (n + v).toLowerCase().includes(search.toLowerCase()),
              )
              .map(([n]) => (
                <button
                  key={n}
                  className={'file ' + (name === n ? 'on' : '')}
                  onClick={() => ui({ note: n })}
                >
                  {n}.md
                </button>
              ))}
          </div>
        </Panel>
        <Panel
          title={'工作室笔记 / ' + name + '.md'}
          action={<button onClick={download}>导出 .md</button>}
        >
          <div className="pad">
            <textarea
              className="editor"
              aria-label="Markdown 正文"
              value={text}
              onChange={(e) =>
                update((w) => ({
                  ...w,
                  notes: { ...w.notes, [name]: e.target.value },
                }))
              }
            />
            {[
              ['双链', links],
              ['反向链接', back],
            ].map(([label, values]) => (
              <p key={String(label)}>
                {label}　
                {(values as string[]).length
                  ? (values as string[]).map((n) => (
                      <button
                        className="link blue"
                        key={n}
                        onClick={() => openNote(n)}
                      >
                        [[{n}]]
                      </button>
                    ))
                  : '暂无'}
              </p>
            ))}
          </div>
        </Panel>
      </div>
    </>
  )
}
export function Settings() {
  const w = useWorkspace((s) => s.data)
  return (
    <>
      <Heading title="系统设置" sub="工作室外观与本地工作台" />
      <Panel title="工作室外观">
        <div className="pad settings">
          <label>
            界面主题
            <select
              value={w.dark ? 'dark' : 'light'}
              onChange={(e) =>
                update((w) => ({ ...w, dark: e.target.value === 'dark' }))
              }
            >
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
          </label>
          <label>
            角色上衣
            <select
              value={w.shirt}
              onChange={(e) => update((w) => ({ ...w, shirt: e.target.value }))}
            >
              <option value="#334155">深空灰</option>
              <option value="#2f6fe4">电光蓝</option>
              <option value="#7c5cff">极光紫</option>
            </select>
          </label>
        </div>
      </Panel>
      <Panel title="本地工作台">
        <div className="pad">
          <label className="inline">
            <input
              type="checkbox"
              checked={w.mcp}
              onChange={(e) => update((w) => ({ ...w, mcp: e.target.checked }))}
            />
            模拟 MCP 连接
          </label>
          <p>
            连接状态用于界面演示。工作数据保存在当前浏览器；笔记可以导出为
            Markdown。
          </p>
          <small>刻间工作室 · v0.2.0</small>
        </div>
      </Panel>
    </>
  )
}
