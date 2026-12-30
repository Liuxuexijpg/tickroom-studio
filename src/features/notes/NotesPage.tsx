import { NoteBody } from './NoteBody'
import { Trash } from './NoteHistory'
import { noteBody, type Template } from '../../domain/knowledge'
import { useNoteAccess } from './useObsidian'
import { Insights } from './Insights'
import { CloudLauncher } from '../cloud/CloudLauncher'
import { CloudSettings } from '../cloud/CloudGate'
import { cloud } from '../../store/cloud'
import { DesktopSettings } from './DesktopSettings'
import { StoragePanel } from './StoragePanel'
import { VaultSettings } from '../study/Vault'
import { BackupPanel } from './BackupPanel'
import { useState } from 'react'
import { ModelSettings } from '../ai/ModelSettings'
import {
  openPractice,
  notify,
  useWorkspace,
  useUI,
  ui,
  update,
  navigate,
} from '../../store/workspace'
import { Panel, Heading } from '../../components/Common'
export function openNote(name: string, choice: Template = 'blank') {
  if (!name.trim() || name in Object.prototype || name.length > 110) return
  const data = useWorkspace.getState().data
  if (!Object.hasOwn(data.notes, name) && data.knowledge?.[name]?.deleted) {
    navigate('notes')
    ui({ library: 'internal' })
    notify('这篇笔记在回收站中，可在笔记列表恢复。')
    return
  }
  update((w) =>
    Object.hasOwn(w.notes, name)
      ? w
      : { ...w, notes: { ...w.notes, [name]: noteBody(name, choice) } },
  )
  navigate('notes')
  ui({ note: name, library: 'internal' })
}
export function NotesPage() {
  const access = useNoteAccess()
  const w = useWorkspace((s) => s.data),
    notes = w.notes,
    library = useUI((s) => s.library),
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
  const link = w.noteLinks?.[name]
  const project = w.projects.find((p) => p.id === link?.projectId)
  const task = w.tasks.find(
    (t) => t.id === link?.taskId && t.source === project?.id,
  )
  function bind(projectId: string, taskId?: string) {
    update((w) => {
      const noteLinks = { ...w.noteLinks }
      if (projectId) noteLinks[name] = { projectId, taskId }
      else delete noteLinks[name]
      return { ...w, noteLinks }
    })
  }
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
        title={library === 'insights' ? '灵感库' : '知识库'}
        sub={
          library === 'internal'
            ? '内置双链笔记 · ' + Object.keys(notes).length + ' 篇'
            : library === 'insights'
              ? '共 ' +
                (w.insights?.length || 0) +
                ' 条随手记 · 回顾启发、安排复习或转成任务'
              : access?.canBrowse
                ? '阅读服务器笔记，或在本机 Obsidian 继续编辑'
                : '通过 Obsidian 打开本地笔记'
        }
        action={
          library === 'insights' ? (
            <button
              className="primary"
              onClick={() => ui({ dialog: { kind: 'insight' } })}
            >
              ＋ 随手记
            </button>
          ) : library === 'obsidian' ? (
            <button onClick={() => navigate('study')}>学习中心</button>
          ) : (
            <button
              className="primary"
              onClick={() => ui({ dialog: { kind: 'note' } })}
            >
              ＋ 新笔记
            </button>
          )
        }
      />
      <div className="seg libraryTabs">
        <button
          aria-pressed={library === 'internal'}
          className={library === 'internal' ? 'selected' : ''}
          onClick={() => ui({ library: 'internal' })}
        >
          内置笔记
        </button>
        <button
          aria-pressed={library === 'insights'}
          className={library === 'insights' ? 'selected' : ''}
          onClick={() => ui({ library: 'insights' })}
        >
          灵感库
        </button>
        <button
          aria-pressed={library === 'obsidian'}
          className={library === 'obsidian' ? 'selected' : ''}
          onClick={() => ui({ library: 'obsidian' })}
        >
          Obsidian
        </button>
      </div>
      {library === 'insights' ? (
        <Insights />
      ) : library === 'obsidian' ? (
        <VaultSettings browse />
      ) : (
        <div className="noteLayout">
          <Panel title="工作室笔记" className="noteFiles">
            <div className="pad">
              <input
                aria-label="搜索笔记"
                placeholder="搜索标题或正文"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="noteList">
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
              <Trash />
            </div>
          </Panel>
          <Panel
            title={name ? '工作室笔记 / ' + name + '.md' : '暂无笔记'}
            action={
              <>
                <button
                  disabled={!text.trim()}
                  onClick={() => openPractice(name, text)}
                >
                  提炼练习
                </button>
                <button disabled={!name} onClick={download}>
                  导出 .md
                </button>
              </>
            }
          >
            <div className="pad">
              {name && (
                <>
                  <details className="notePrimary noteBlock">
                    <summary>
                      {project
                        ? '主要归属 · ' +
                          project.name +
                          (task ? ' / ' + task.title : '')
                        : '设置主要归属'}
                    </summary>
                    <div className="two">
                      <label>
                        关联项目
                        <select
                          value={project?.id || ''}
                          onChange={(e) => bind(e.target.value)}
                        >
                          <option value="">无</option>
                          {w.projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {project && (
                        <label>
                          关联任务
                          <select
                            value={task?.id || ''}
                            onChange={(e) =>
                              bind(project.id, e.target.value || undefined)
                            }
                          >
                            <option value="">项目资料</option>
                            {w.tasks
                              .filter((t) => t.source === project.id)
                              .map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.title}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                    </div>
                    <div className="actions">
                      {project && (
                        <button
                          onClick={() =>
                            ui({ drawer: { kind: 'project', id: project.id } })
                          }
                        >
                          打开项目
                        </button>
                      )}
                      {task && (
                        <button
                          onClick={() =>
                            ui({ dialog: { kind: 'task', id: task.id } })
                          }
                        >
                          打开任务
                        </button>
                      )}
                    </div>
                  </details>
                  <NoteBody name={name} key={name} />
                </>
              )}
              {!name && (
                <div className="empty">
                  新建一篇会议纪要、工作记录或学习笔记。也可以从回收站恢复。
                </div>
              )}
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
      )}
    </>
  )
}
export function Settings() {
  const w = useWorkspace((s) => s.data)
  return (
    <>
      <Heading
        title="系统设置"
        action={
          <button onClick={() => ui({ dialog: { kind: 'feedback' } })}>
            反馈与进度
          </button>
        }
        sub={cloud ? '个人云工作区与偏好' : '工作室外观与本地工作台'}
      />
      <CloudSettings />
      <CloudLauncher />
      <DesktopSettings />
      <StoragePanel />
      <VaultSettings />
      <ModelSettings />
      <BackupPanel />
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
    </>
  )
}
