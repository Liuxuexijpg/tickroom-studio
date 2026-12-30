import { CompanionSettings } from './CompanionSettings'
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { Panel } from '../../components/Common'
import { Icon } from '../../components/Icon'
import {
  desktop,
  notify,
  ui,
  useUI,
  useStorage,
  useWorkspace,
  navigate,
} from '../../store/workspace'
import { unwrap } from '../../domain/desktop'
import type {
  Preferences,
  RuntimeState,
  RuntimeIntent,
  UpdateCommand,
  UpdateStatus,
} from '../../domain/runtime'

const useRuntime = create<{ state?: RuntimeState; error?: string }>(() => ({}))

import { openPractice } from '../../store/workspace'
function showIntent(intent: RuntimeIntent) {
  const current = useUI.getState()
  if (useWorkspace.getState().preview) return notify('退出示例后查看个人提醒')
  if (current.dialog || document.querySelector('dialog[open]')) return
  if (intent.kind === 'workCapture')
    return ui({ dialog: { kind: 'workCapture', target: intent.target } })
  if (intent.kind === 'learn') return openPractice()
  if (intent.kind === 'focusNow') return ui({ dialog: { kind: 'focus' } })
  if (
    intent.kind === 'insight' ||
    intent.kind === 'capture' ||
    intent.kind === 'extraWork' ||
    intent.kind === 'wrapUp' ||
    intent.kind === 'inbox' ||
    intent.kind === 'assistantInbox'
  )
    return ui({ dialog: { kind: intent.kind } })
  if (intent.kind === 'studio') ui({ mode: 'today' })
  if (intent.kind === 'task') {
    const w = useWorkspace.getState().data
    const task = w.tasks.find((t) => t.id === intent.id)
    if (
      !task ||
      task.done ||
      w.projects.some((p) => p.id === task.source && p.archived)
    )
      return notify('该提醒已处理')
    ui({ dialog: { kind: 'task', id: task.id } })
  } else if (intent.kind === 'focus') notify('本轮专注已完成')
  else navigate(intent.kind)
}
export function useDesktop() {
  useEffect(() => {
    if (!desktop) return
    let active = true,
      received = false
    const stop = desktop.onRuntime((state) => {
      received = true
      useRuntime.setState({ state, error: '' })
    })
    const off = desktop.onIntent(showIntent)
    void desktop
      .runtime()
      .then(unwrap)
      .then((state) => {
        if (active && !received) useRuntime.setState({ state, error: '' })
      })
      .catch(() => {
        if (active)
          useRuntime.setState({ error: '无法读取桌面设置，请重新打开应用。' })
      })
    return () => {
      active = false
      stop()
      off()
    }
  }, [])
}
export function VersionBadge() {
  const u = useRuntime((s) => s.state?.update)
  if (!u || !['ready', 'available', 'downloading'].includes(u.phase))
    return null
  return (
    <em className="versionBadge" title={'v' + u.version}>
      {u.phase === 'ready'
        ? '可安装'
        : u.phase === 'downloading'
          ? (u.percent || 0) + '%'
          : '新版本'}
    </em>
  )
}
function description(u: UpdateStatus) {
  if (u.message) return u.message
  switch (u.phase) {
    case 'unsupported':
      return '开发窗口保留本地功能。安装 Windows 版后可在这里检查更新。'
    case 'idle':
      return '从 GitHub 检查稳定版本，下载和安装均需手动确认。'
    case 'checking':
      return '正在检查 GitHub 上的稳定版本…'
    case 'current':
      return '已是最新可用版本。'
    case 'available':
      return (
        '发现 v' +
        u.version +
        '，完整安装包约 ' +
        Math.ceil((u.bytes || 0) / 1048576) +
        ' MB。'
      )
    case 'downloading':
      return '正在下载 v' + u.version + ' · ' + (u.percent || 0) + '%'
    case 'verifying':
      return '正在核对安装文件…'
    case 'ready':
      return 'v' + u.version + ' 已通过校验。请保存手头工作后重启安装。'
    case 'installing':
      return '正在启动安装程序…'
  }
}
export function DesktopSettings() {
  const { state, error } = useRuntime()
  const unsaved = useStorage((s) => s.unsaved)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const api = desktop
  if (!api) return null
  if (!state) return <p role="status">{error || '正在读取桌面设置…'}</p>
  const p = state.preferences,
    u = state.update
  function run(operation: Promise<unknown>) {
    setMessage('')
    void operation.catch((err: unknown) =>
      setMessage(
        err instanceof Error ? err.message : '本次操作未完成，请重试。',
      ),
    )
  }
  function change(name: keyof Preferences, value: boolean) {
    setSaving(true)
    run(
      api!
        .preference(name, value)
        .then(unwrap)
        .finally(() => setSaving(false)),
    )
  }
  function command(action: UpdateCommand) {
    run(api!.update(action).then(unwrap))
  }
  function toggle(name: keyof Preferences, title: string, enabled = true) {
    return (
      <label className="desktopOption">
        <input
          type="checkbox"
          checked={p[name] && enabled}
          disabled={!enabled || saving}
          onChange={(e) => change(name, e.target.checked)}
        />
        <span>{title}</span>
      </label>
    )
  }
  return (
    <>
      <Panel
        className="desktopSettings"
        title="桌面与更新"
        action={
          <small className="desktopVersion">
            v{state.version} · {state.packaged ? 'Windows' : '开发版'}
          </small>
        }
      >
        <div className="desktopBody">
          <section className="desktopUpdate">
            <div>
              <p role="status" className={u.phase === 'error' ? 'red' : ''}>
                {description(u)}
              </p>
              {u.phase === 'downloading' && (
                <progress
                  aria-label="下载进度"
                  max="100"
                  value={u.percent || 0}
                />
              )}
              {u.phase !== 'unsupported' &&
                toggle('autoCheck', '启动时和运行期间自动检查新版本')}
              {u.phase === 'ready' && unsaved && (
                <small className="red">工作区尚未保存，请先恢复写入。</small>
              )}
            </div>
            <div className="actions">
              {['idle', 'current', 'error'].includes(u.phase) && (
                <button className="primary" onClick={() => command('check')}>
                  检查更新
                </button>
              )}
              {u.phase === 'available' && (
                <button className="primary" onClick={() => command('download')}>
                  下载更新
                </button>
              )}
              {u.phase === 'downloading' && (
                <button onClick={() => command('cancel')}>取消下载</button>
              )}
              {u.phase === 'ready' && (
                <button
                  disabled={!!unsaved}
                  className="primary"
                  onClick={() => command('install')}
                >
                  重启并安装
                </button>
              )}
              <button onClick={() => run(api.releases().then(unwrap))}>
                发布页 <Icon name="external" />
              </button>
            </div>
          </section>
          <section className="startupChoice">
            <div>
              <b>启动工作区</b>
              <p>
                {state.home
                  ? '个人云 · ' + state.home
                  : '本机工作区 · 使用 SQLite'}
              </p>
              <small>
                登录个人云后，在云端设置里选择「设为启动工作区」。两边的任务各自保存。
              </small>
            </div>
            {state.home && (
              <div className="actions">
                <button
                  onClick={() => run(api.openCloud(state.home!).then(unwrap))}
                >
                  打开常用个人云
                </button>
                <button onClick={() => run(api.useLocal().then(unwrap))}>
                  改为启动本机
                </button>
              </div>
            )}
          </section>
          <section className="desktopOptions">
            <div>
              <b>窗口与启动</b>
              {toggle('closeToTray', '关闭窗口时最小化到系统托盘', state.tray)}
              {toggle(
                'startOnLogin',
                '登录 Windows 时启动',
                state.startupAvailable,
              )}
              <small>
                {state.tray
                  ? '从托盘右键菜单可彻底退出，退出后暂停提醒。'
                  : '当前环境未启用系统托盘，关闭窗口后退出。'}
              </small>
            </div>
            <div>
              <b>专注用时</b>
              {toggle('reviewIdle', '离开电脑满 5 分钟，回来时核对用时')}
              <small>
                仅在此设备检测系统空闲时长。常用工作区有重叠的专注记录时才询问，确认后再扣除。
              </small>
              <b>系统通知</b>
              {toggle(
                'notifications',
                '在后台提醒定时任务和专注结束',
                state.canNotify,
              )}
              {toggle(
                'hideDetails',
                '隐藏通知中的任务标题',
                state.canNotify && p.notifications,
              )}
              {state.canNotify && p.notifications ? (
                <button
                  className="link blue"
                  onClick={() =>
                    run(
                      api
                        .testNotification()
                        .then(unwrap)
                        .then(() => notify('已请求 Windows 发送测试通知')),
                    )
                  }
                >
                  发送测试通知
                </button>
              ) : (
                <small>工作台内的到期提示仍会显示。</small>
              )}
            </div>
          </section>
          <DayPreferences key={JSON.stringify(state.routine)} state={state} />
          {(message || state.warning) && (
            <p role="alert" className="red">
              {message || state.warning}
            </p>
          )}
        </div>
      </Panel>
      <CompanionSettings home={state.home} />
    </>
  )
}
function DayPreferences({ state }: { state: RuntimeState }) {
  const [plan, setPlan] = useState(state.routine)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const enabled = state.preferences.notifications && state.canNotify
  return (
    <form
      className="dayPreferences"
      onSubmit={async (e) => {
        e.preventDefault()
        if (saving || !desktop) return
        setSaving(true)
        try {
          const saved = unwrap(await desktop.routine(plan))
          setError(saved.warning)
          notify(saved.warning || '已保存提醒与快捷键设置')
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setSaving(false)
        }
      }}
    >
      <b>开工与收工提醒</b>
      <p>
        按这台电脑的时间提醒。开工回到常用工作区，收工打开本机工作记录。不会在后台读取对话或调用模型。
      </p>
      <div className="daySlots">
        {(['morning', 'evening'] as const).map((slot) => (
          <div key={slot}>
            <label className="desktopOption">
              <input
                type="checkbox"
                checked={!!plan[slot]}
                onChange={(e) =>
                  setPlan({
                    ...plan,
                    [slot]: !e.target.checked
                      ? ''
                      : slot === 'morning'
                        ? '09:00'
                        : '18:00',
                  })
                }
              />
              {slot === 'morning' ? '开工 · 看今日安排' : '收工 · 整理工作'}
            </label>
            <input
              type="time"
              aria-label={slot === 'morning' ? '开工时间' : '收工时间'}
              value={plan[slot]}
              disabled={!plan[slot]}
              onChange={(e) => setPlan({ ...plan, [slot]: e.target.value })}
            />
          </div>
        ))}
      </div>
      <label className="desktopOption">
        <input
          type="checkbox"
          checked={plan.weekdaysOnly}
          onChange={(e) => setPlan({ ...plan, weekdaysOnly: e.target.checked })}
        />
        仅周一至周五
      </label>
      <b>全局快捷键</b>
      <p>
        在其他应用里也能直接打开常用工作区，关闭刻间后失效。不会读取剪贴板或其他按键。
      </p>
      <label className="desktopOption">
        <input
          type="checkbox"
          checked={!!plan.ideaKey}
          onChange={(e) => setPlan({ ...plan, ideaKey: e.target.checked })}
        />
        随手记 · Ctrl + Alt + N
      </label>
      <label className="desktopOption">
        <input
          type="checkbox"
          checked={!!plan.planKey}
          onChange={(e) => setPlan({ ...plan, planKey: e.target.checked })}
        />
        一句话安排 · Ctrl + Alt + 空格
      </label>
      <div className="actions">
        <button type="submit" className="primary" disabled={saving}>
          保存提醒与快捷键
        </button>
      </div>
      <small>
        {!enabled
          ? '系统通知未启用，当前无法收到提醒。'
          : '程序运行或在托盘时生效。建议按需开启登录后启动。错过 45 分钟不再补发。'}
      </small>
      {error && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
    </form>
  )
}
