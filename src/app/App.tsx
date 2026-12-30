import {
  SuggestionButton,
  useCompanion,
} from '../features/worklog/AssistantInbox'
import { useVaultSync } from '../features/notes/vaultSync'
import { useObsidianConnection } from '../features/notes/useObsidian'
import { lazy, Suspense } from 'react'
import { cloud, useCloud } from '../store/cloud'
import { openLocal } from '../domain/desktop'
import { workBatch } from '../domain/workCapture'
import { CloudBadge, OfflineNotice } from '../features/cloud/CloudGate'
import { IdleReview } from '../features/worklog/IdleReview'
import { NowDesk } from '../features/worklog/DayDesk'
import { MobileToday, MobileTabs } from '../features/cloud/MobileToday'
import { useDesktop, VersionBadge } from '../features/notes/DesktopSettings'
import { AgendaPage, Reminder } from '../features/agenda/AgendaPage'
import { StudyPage } from '../features/study/StudyPage'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  openPractice,
  useStorage,
  useWorkspace,
  useUI,
  navigate,
  ui,
  update,
  settleFocus,
  toggleFocus,
  notify,
  endFocus,
  storageKey,
  reloadBrowserWorkspace,
  exitExample,
} from '../store/workspace'
import { active, sourceName, projectOrder } from '../domain/selectors'
import { remaining } from '../domain/focus'
import { clock, dateKey } from '../domain/dates'
import { pages } from '../domain/model'
import { Icon } from '../components/Icon'
import { DetailDrawer } from '../components/DetailDrawer'
import { useConnection, useModelSetup } from '../features/ai/connection'
import { DialogHost } from '../components/DialogHost'
import { StudioPage } from '../features/studio/StudioPage'
import { RightPanel } from '../features/studio/RightPanel'
import { Timeline } from '../features/work/Timeline'
import { TaskPage } from '../features/work/TaskPage'
import { ProjectPortfolio } from '../features/work/ProjectPortfolio'
import { openInsights } from '../features/notes/Insights'
import { NotesPage, Settings } from '../features/notes/NotesPage'
import { ArchivePage, AssistantPage } from '../features/reports/ArchivePage'
const FamilyPage = lazy(() =>
  import('../features/family/Family').then((m) => ({ default: m.FamilyPage })),
)
const Sidebar = memo(function Sidebar() {
  const connection = useConnection()
  const inLibrary = useUI((s) => s.page === 'notes' && s.library === 'insights')
  const development = useStorage((s) => s.info?.development)
  const sample = useWorkspace((s) => !!s.preview)
  const w = useWorkspace((s) => s.data),
    page = useUI((s) => s.page),
    ps = active(w).sort(projectOrder),
    archived = new Set(w.projects.filter((p) => p.archived).map((p) => p.id))
  return (
    <aside className="sidebar" aria-label="主导航">
      <div className="brand">
        <i>
          <Icon name="glass" />
        </i>
        <div>
          <b>刻间工作室</b>
          <small className={development ? 'devProfileLabel' : undefined}>
            {development ? '开发测试 · 独立数据' : 'TICKROOM STUDIO'}
          </small>
        </div>
      </div>
      <nav>
        <div className="navTitle">工作空间</div>
        {pages
          .filter(([id]) => id !== 'family' || (cloud && !sample))
          .map(([id, icon, name]) => (
            <div key={id}>
              {id === 'ai' && <div className="navTitle">工具</div>}
              <button
                title={name}
                aria-label={name}
                aria-current={page === id && !inLibrary ? 'page' : undefined}
                className={'nav ' + (page === id && !inLibrary ? 'on' : '')}
                onClick={() => {
                  navigate(id)
                  if (id === 'notes' && useUI.getState().library === 'insights')
                    ui({ library: 'internal' })
                }}
              >
                <Icon name={icon} />
                <span>{name}</span>
                {id === 'settings' && <VersionBadge />}
                {(id === 'projects' || id === 'today') && (
                  <em>
                    {id === 'projects'
                      ? ps.length
                      : w.tasks.filter(
                          (t) => !t.done && !archived.has(t.source),
                        ).length}
                  </em>
                )}
              </button>
              {id === 'notes' && (
                <button
                  className={'nav navIdeas ' + (inLibrary ? 'on' : '')}
                  title="灵感库"
                  aria-label="灵感库"
                  aria-current={inLibrary ? 'page' : undefined}
                  onClick={openInsights}
                >
                  <Icon name="bulb" />
                  <span>灵感库</span>
                  <em>{w.insights?.length || 0}</em>
                </button>
              )}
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
            <span title={p.name}>{p.name}</span>
          </button>
        ))}
      </section>
      {!sample && (
        <button
          className="nav feedbackNav"
          onClick={() => ui({ dialog: { kind: 'feedback' } })}
        >
          <Icon name="note" />
          <span>反馈与进度</span>
        </button>
      )}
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
})
function MobileMenu() {
  const ref = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        className="mobileMenu iconBtn"
        aria-label="打开导航"
        onClick={() => {
          setOpen(true)
          ref.current?.showModal()
        }}
      >
        <Icon name="menu" />
      </button>
      <dialog
        ref={ref}
        className="mobileNav"
        onClose={() => setOpen(false)}
        aria-label="导航"
        onClick={(event) => {
          if (
            event.target === event.currentTarget ||
            (event.target as Element).closest('button')
          )
            ref.current?.close()
        }}
      >
        <button
          className="closeNav"
          aria-label="关闭导航"
          onClick={() => ref.current?.close()}
        >
          <Icon name="close" />
        </button>
        {open && <Sidebar />}
      </dialog>
    </>
  )
}
function Topbar({ now }: { now: number }) {
  const preview = useWorkspace((s) => !!s.preview)
  const w = useWorkspace((s) => s.data),
    timer = w.timer,
    busy = ['running', 'paused'].includes(timer.phase)
  return (
    <header className={'top ' + (busy ? 'busy' : '')}>
      <MobileMenu />
      <button
        className="searchTrigger"
        aria-label="快速查找"
        aria-keyshortcuts="Control+k Meta+k"
        onClick={() => ui({ dialog: { kind: 'search' } })}
      >
        <Icon name="search" />
        <span>搜索项目、任务、笔记</span>
        <kbd>Ctrl K</kbd>
      </button>
      {preview ? (
        <div className="demoBar">
          <b>联调示例</b>
          <span>修改仅本次有效</span>
          <button onClick={exitExample}>退出示例</button>
        </div>
      ) : (
        <CloudBadge />
      )}
      <div className="push" />
      {busy && (
        <div className="focuspill">
          <span>
            {w.tasks.find((t) => t.id === timer.taskId)?.title ||
              sourceName(w, timer.source)}
          </span>
          <b>{clock(remaining(timer, now))}</b>
          <button onClick={() => toggleFocus()}>
            {timer.phase === 'paused' ? '继续' : '暂停'}
          </button>
          <button onClick={endFocus}>结束</button>
        </div>
      )}
      {!preview && (
        <>
          <SuggestionButton />
          {(window.tickroom || window.tickroomInbox?.open) && (
            <button
              className="topWork"
              title="整理今日工作 · Alt + J"
              aria-label="整理今日工作"
              aria-keyshortcuts="Alt+j"
              onClick={() =>
                window.tickroom
                  ? ui({ dialog: { kind: 'workCapture' } })
                  : void openLocal('workCapture')
              }
            >
              <Icon name="list" />
              <span>工作记录</span>
            </button>
          )}
          <button
            className="topIdea"
            title="随手记 · Alt + N"
            aria-keyshortcuts="Alt+n"
            aria-label="记一条灵感"
            onClick={() => ui({ dialog: { kind: 'insight' } })}
          >
            <Icon name="bulb" />
            <span>随手记</span>
          </button>
          <button
            className="reportBtn"
            aria-label="AI 安排"
            title="AI 安排"
            onClick={() => ui({ dialog: { kind: 'capture' } })}
          >
            <Icon name="spark" />
            AI 安排
          </button>
          <button
            className="primary"
            onClick={() => ui({ dialog: { kind: 'create' } })}
          >
            <Icon name="plus" />
            新建
          </button>
        </>
      )}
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
// Refresh date-based filters at midnight without rendering every list on each clock tick.
const WorkspaceView = memo(function WorkspaceView({
  page,
}: {
  page: Exclude<(typeof pages)[number][0], 'studio'>
  day: string
}) {
  const View = {
    agenda: AgendaPage,
    projects: ProjectPortfolio,
    today: TaskPage,
    timeline: Timeline,
    study: StudyPage,
    notes: NotesPage,
    archive: ArchivePage,
    family: FamilyPage,
    ai: AssistantPage,
    settings: Settings,
  }[page]
  return (
    <Suspense fallback={<p className="help">正在打开…</p>}>
      <View />
    </Suspense>
  )
})
export default function App() {
  useObsidianConnection()
  useVaultSync()
  // Only handle a fixed, local command after CloudGate has allowed access.
  // Never take note text, target accounts or submission instructions from a URL.
  useEffect(() => {
    if (!cloud || window.tickroomInbox) return
    const shortcut = () => {
      const hash = location.hash
      if (!['#note', '#task', '#plan', '#learn'].includes(hash)) return
      history.replaceState(null, '', '/')
      if (
        useWorkspace.getState().preview ||
        useUI.getState().dialog ||
        document.querySelector('dialog[open]')
      )
        return notify('请先退出示例或处理当前弹窗。')
      if (hash === '#learn') return openPractice()
      ui({
        dialog:
          hash === '#note'
            ? { kind: 'insight' }
            : hash === '#plan'
              ? { kind: 'capture' }
              : { kind: 'task', due: dateKey(), quick: true },
      })
    }
    shortcut()
    window.addEventListener('hashchange', shortcut)
    return () => window.removeEventListener('hashchange', shortcut)
  }, [])
  useDesktop()
  useCompanion()
  useModelSetup()
  const [phone, setPhone] = useState(() => cloud && window.innerWidth <= 760)
  useEffect(() => {
    if (!cloud) return
    const q = window.matchMedia('(max-width:760px)')
    const changed = () => setPhone(q.matches)
    changed()
    q.addEventListener('change', changed)
    return () => q.removeEventListener('change', changed)
  }, [])
  const { page, large, dialog, toast, undo, mode } = useUI(),
    preview = useWorkspace((s) => !!s.preview),
    nowOnly = useWorkspace((s) => !!s.data.nowOnly && !s.preview),
    dark = useWorkspace((s) => s.data.dark),
    running = useWorkspace((s) => s.data.timer.phase === 'running'),
    [now, setNow] = useState(Date.now)
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [page, preview])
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
    if (!cloud) return
    return window.tickroomInbox?.onToday?.(async (action) => {
      if (useUI.getState().dialog || document.querySelector('dialog[open]'))
        return notify('先处理当前弹窗，再使用快捷入口。')
      if (useWorkspace.getState().preview)
        return notify('退出示例后再使用快捷入口。')
      const who = useCloud.getState().identity
      if (!who) return
      try {
        const state = await window.tickroomInbox?.status?.(who)
        if (state?.state !== 'current' || who !== useCloud.getState().identity)
          return notify('请切回常用账号后重试。')
      } catch {
        return notify('无法确认当前账号，请在工作区内操作。')
      }
      if (useUI.getState().dialog || document.querySelector('dialog[open]'))
        return
      if (action === 'learn') openPractice()
      else if (action === 'focusNow') ui({ dialog: { kind: 'focus' } })
      else if (
        action === 'capture' ||
        action === 'insight' ||
        action === 'extraWork' ||
        action === 'wrapUp' ||
        action === 'inbox' ||
        action === 'assistantInbox'
      )
        ui({ dialog: { kind: action } })
      else if (action === 'agenda') navigate('agenda')
      else {
        navigate('studio')
        ui({ mode: 'today' })
      }
    })
  }, [])
  useEffect(() => {
    if (!cloud || !window.tickroomInbox) return
    return window.tickroomInbox.listen(
      (raw) => {
        const incoming = workBatch.safeParse(raw)
        const state = useCloud.getState()
        if (
          !incoming.success ||
          incoming.data.day !== dateKey() ||
          state.phase !== 'ready' ||
          !state.identity ||
          useUI.getState().dialog ||
          document.querySelector('dialog[open]') ||
          useWorkspace.getState().preview
        )
          return false
        ui({ dialog: { kind: 'workCapture', incoming: incoming.data } })
        return true
      },
      () => {
        const s = useCloud.getState()
        return s.phase === 'ready' && !useWorkspace.getState().preview
          ? s.identity || ''
          : ''
      },
    )
  }, [])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const state = useUI.getState()
      if (e.isComposing) return
      const modalOpen = state.dialog || document.querySelector('dialog[open]')
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!modalOpen) ui({ dialog: { kind: 'search' } })
        return
      }
      if (
        !modalOpen &&
        !useWorkspace.getState().preview &&
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        (e.code === 'KeyN' ||
          (e.code === 'KeyJ' &&
            !!(window.tickroom || window.tickroomInbox?.open)))
      ) {
        e.preventDefault()
        if (e.code === 'KeyJ' && !window.tickroom)
          return void openLocal('workCapture')
        ui({
          dialog:
            e.code === 'KeyJ' ? { kind: 'workCapture' } : { kind: 'insight' },
        })
        return
      }
      if (modalOpen || e.key !== 'Escape') return
      if (state.drawer) ui({ drawer: null })
      else if (state.large) ui({ large: false })
    }
    function sync(e: StorageEvent) {
      if (e.key === storageKey) reloadBrowserWorkspace()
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
        'app ' +
        (page === 'studio'
          ? nowOnly
            ? 'simpleDesk'
            : 'studio mode-' + mode
          : '') +
        (large ? ' large' : '')
      }
    >
      <Sidebar />
      <Topbar now={now} />
      <main className="main">
        <div className="scroll" key={page + String(preview)}>
          {cloud && <OfflineNotice />}
          {!preview && <IdleReview />}
          {preview && (page === 'settings' || page === 'family') ? (
            <section className="surface pad">
              <h2>联调示例</h2>
              <p>
                当前为临时工作区，退出后清除示例改动。请回到个人工作区管理设置和备份。
              </p>
              <button onClick={exitExample}>退出示例并返回</button>
            </section>
          ) : page === 'studio' ? (
            nowOnly ? (
              <NowDesk now={now} />
            ) : phone ? (
              <MobileToday now={now} />
            ) : (
              <StudioPage now={now} />
            )
          ) : (
            <WorkspaceView page={page} day={dateKey(new Date(now))} />
          )}
        </div>
        <DetailDrawer />
      </main>
      {!phone && !nowOnly && page === 'studio' && (
        <aside className="right" key={mode}>
          <RightPanel now={now} />
        </aside>
      )}
      <Reminder now={now} />
      {phone && <MobileTabs />}
      <DialogHost />
      {toast && !dialog && (
        <div className="toast" role="status">
          <span>{toast}</span>
          {undo && <button onClick={undo}>撤销</button>}
        </div>
      )}
    </div>
  )
}
