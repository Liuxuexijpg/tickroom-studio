import { useEffect, useLayoutEffect, useState } from 'react'
import {
  useWorkspace,
  useUI,
  navigate,
  ui,
  update,
  settleFocus,
  toggleFocus,
  endFocus,
  storageKey,
} from '../store/workspace'
import { active, sourceName } from '../domain/selectors'
import { remaining } from '../domain/focus'
import { clock } from '../domain/dates'
import { pages } from '../domain/model'
import { Icon } from '../components/Icon'
import { DetailDrawer } from '../components/DetailDrawer'
import { useConnection } from '../features/ai/connection'
import { DialogHost } from '../components/DialogHost'
import { StudioPage } from '../features/studio/StudioPage'
import { RightPanel } from '../features/studio/RightPanel'
import { TaskPage, Timeline } from '../features/work/WorkPages'
import { ProjectPortfolio } from '../features/work/ProjectPortfolio'
import { NotesPage, Settings } from '../features/notes/NotesPage'
import { ArchivePage, AssistantPage } from '../features/reports/ArchivePage'
function Sidebar() {
  const connection = useConnection()
  const w = useWorkspace((s) => s.data),
    page = useUI((s) => s.page),
    ps = active(w)
  return (
    <aside className="sidebar">
      <div className="brand">
        <i>
          <Icon name="glass" />
        </i>
        <div>
          <b>刻间工作室</b>
          <small>TICKROOM STUDIO</small>
        </div>
      </div>
      <nav>
        <div className="navTitle">工作空间</div>
        {pages.map(([id, icon, name], i) => (
          <div key={id}>
            {i === 6 && <div className="navTitle">工具</div>}
            <button
              title={name}
              aria-current={page === id ? 'page' : undefined}
              className={'nav ' + (page === id ? 'on' : '')}
              onClick={() => navigate(id)}
            >
              <Icon name={icon} />
              <span>{name}</span>
              {(id === 'projects' || id === 'today') && (
                <em>
                  {id === 'projects'
                    ? ps.length
                    : w.tasks.filter(
                        (t) =>
                          !t.done &&
                          !w.projects.find((p) => p.id === t.source)?.archived,
                      ).length}
                </em>
              )}
            </button>
          </div>
        ))}
      </nav>
      <section className="railProjects">
        <div className="navTitle">我的项目</div>
        {ps.slice(0, 5).map((p) => (
          <button
            key={p.id}
            onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
          >
            <i style={{ background: p.color }} />
            {p.name}
          </button>
        ))}
      </section>
      <div className="local">
        <b>
          <i className={connection.ready ? 'connected' : ''} />
          {connection.ready ? 'AI 已配置' : 'AI 待配置'}
        </b>
        <button className="link" onClick={() => navigate('settings')}>
          {connection.config ? connection.label : '设置模型连接'}
        </button>
      </div>
    </aside>
  )
}
function Topbar({ now }: { now: number }) {
  const w = useWorkspace((s) => s.data),
    page = useUI((s) => s.page),
    timer = w.timer,
    busy = ['running', 'paused'].includes(timer.phase)
  return (
    <header className={'top ' + (busy ? 'busy' : '')}>
      <div className="crumb">
        <span>个人工作台</span>
        <b>{pages.find(([id]) => id === page)?.[2]}</b>
      </div>
      <strong className="brandTitle">刻间工作室</strong>
      <div className="push" />
      {busy && (
        <div className="focuspill">
          <span>{sourceName(w, timer.source)}</span>
          <b>{clock(remaining(timer, now))}</b>
          <button onClick={() => toggleFocus()}>
            {timer.phase === 'paused' ? '继续' : '暂停'}
          </button>
          <button onClick={endFocus}>结束</button>
        </div>
      )}
      <button onClick={() => ui({ dialog: { kind: 'create' } })}>
        <Icon name="plus" />
        新建
      </button>
      <button
        className="primary"
        onClick={() => ui({ dialog: { kind: 'report', type: 'daily' } })}
      >
        <Icon name="spark" />
        AI 日报
      </button>
      <button
        className="iconBtn"
        aria-label="切换主题"
        onClick={() => update((w) => ({ ...w, dark: !w.dark }))}
      >
        <Icon name={w.dark ? 'sun' : 'moon'} />
      </button>
    </header>
  )
}
export default function App() {
  const { page, large, dialog, toast } = useUI(),
    dark = useWorkspace((s) => s.data.dark),
    running = useWorkspace((s) => s.data.timer.phase === 'running'),
    [now, setNow] = useState(Date.now)
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  useEffect(() => {
    function tick() {
      const t = Date.now()
      settleFocus(t)
      setNow(t)
    }
    tick()
    const id = setInterval(tick, running ? 500 : 30000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [running])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const state = useUI.getState()
      if (e.key !== 'Escape' || state.dialog) return
      if (state.drawer) ui({ drawer: null })
      else if (state.large) ui({ large: false })
    }
    function sync(e: StorageEvent) {
      if (e.key === storageKey) void useWorkspace.persist.rehydrate()
    }
    document.addEventListener('keydown', key)
    window.addEventListener('storage', sync)
    return () => {
      document.removeEventListener('keydown', key)
      window.removeEventListener('storage', sync)
    }
  }, [])
  return (
    <div
      className={
        'app ' + (page === 'studio' ? 'studio' : '') + (large ? ' large' : '')
      }
    >
      <Sidebar />
      <Topbar now={now} />
      <main className="main">
        <div className="scroll" key={page}>
          {page === 'studio' ? (
            <StudioPage now={now} />
          ) : page === 'projects' ? (
            <ProjectPortfolio />
          ) : page === 'today' ? (
            <TaskPage />
          ) : page === 'timeline' ? (
            <Timeline />
          ) : page === 'notes' ? (
            <NotesPage />
          ) : page === 'archive' ? (
            <ArchivePage />
          ) : page === 'ai' ? (
            <AssistantPage />
          ) : (
            <Settings />
          )}
        </div>
        <DetailDrawer />
      </main>
      {page === 'studio' && (
        <aside className="right">
          <RightPanel now={now} />
        </aside>
      )}
      <DialogHost />
      {toast && !dialog && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
