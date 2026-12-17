import { useState } from 'react'
import {
  itemTypes,
  priorityLabels,
  statusLabels,
  type Task,
} from '../../domain/model'
import type { TaskCollision } from '../../domain/conflicts'
import {
  chooseConflicts,
  enableOffline,
  removeOffline,
  unlockOffline,
  useCloud,
} from '../../store/cloud'

export function LocalUnlock() {
  const [password, change] = useState('')
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  function login() {
    useCloud.setState({ phase: 'login', name: '', problem: '', setup: false })
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        wait(true)
        try {
          await unlockOffline(password)
        } catch (e) {
          warn((e as Error).message)
        } finally {
          wait(false)
        }
      }}
    >
      <h1>解锁个人离线副本</h1>
      <p>输入这台设备的离线口令。联网后会核对账号，再同步改动。</p>
      <label>
        离线口令
        <input
          name="unlock"
          required
          type="password"
          autoComplete="off"
          minLength={12}
          maxLength={160}
          value={password}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? '正在解锁…' : '解锁并继续'}
      </button>
      <button type="button" onClick={login} disabled={busy}>
        仅在线登录，保留离线副本
      </button>
      <details>
        <summary>忘记离线口令</summary>
        <p>
          口令只在设备上使用，无法找回。可以先在线登录，核对已经同步的内容。删除后，副本中尚未同步的修改将丢失。
        </p>
        <button
          type="button"
          disabled={busy}
          className="red"
          onClick={async () => {
            if (
              !confirm(
                '确实要删除本设备上的加密副本？所有未同步的改动都将丢失。',
              )
            )
              return
            try {
              await removeOffline()
              login()
            } catch (e) {
              warn((e as Error).message)
            }
          }}
        >
          删除本机副本并重新登录
        </button>
      </details>
    </form>
  )
}
export function DeviceSettings() {
  const { device, pending, phase } = useCloud()
  const [password, change] = useState('')
  const [repeat, retell] = useState('')
  const [message, warn] = useState('')
  const [busy, wait] = useState(false)
  return (
    <details className="deviceSettings">
      <summary>
        离线编辑{' '}
        <span>
          {
            {
              none: '未开启',
              locked: '未解锁',
              saving: '加密保存中',
              saved: '本设备已开启',
              error: '保存未成功',
            }[device]
          }
        </span>
      </summary>
      <p>
        仅建议在个人设备开启。此浏览器会加密保留一份个人工作区和待同步修改。家庭空间与反馈需联网。浏览器清理站点数据会移除副本。
      </p>
      {device === 'none' ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            if (password !== repeat) {
              warn('两次输入的口令不同。')
              return
            }
            wait(true)
            try {
              await enableOffline(password)
              change('')
              retell('')
              warn('已加密保存。再次打开时输入离线口令。')
            } catch (e) {
              warn((e as Error).message)
            } finally {
              wait(false)
            }
          }}
        >
          <label>
            独立离线口令
            <input
              autoComplete="off"
              type="password"
              name="deviceSecret"
              placeholder="至少 12 位，勿复用账号密码"
              value={password}
              minLength={12}
              maxLength={160}
              required
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <label>
            再输入一次
            <input
              autoComplete="off"
              type="password"
              name="deviceRepeat"
              placeholder="口令无法找回"
              value={repeat}
              minLength={12}
              maxLength={160}
              required
              onChange={(e) => retell(e.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || pending || phase !== 'ready'}>
            {busy ? '正在准备…' : '开启离线编辑'}
          </button>
        </form>
      ) : device === 'locked' ? (
        <p>
          这台设备有尚未解锁的副本。本次只使用在线版，重新打开后可以输入离线口令。
        </p>
      ) : (
        <>
          <p>
            离线口令仅保护本机副本。退出本设备账号时会移除已解锁的副本。请在设备解锁和账号登录之外妥善保存口令。
          </p>
          <button
            disabled={pending || device === 'saving' || phase !== 'ready'}
            onClick={async () => {
              if (
                !confirm(
                  '关闭离线编辑并移除此浏览器的加密副本？服务器记录会保留。',
                )
              )
                return
              try {
                await removeOffline()
                warn('已关闭离线编辑。')
              } catch (e) {
                warn((e as Error).message)
              }
            }}
          >
            关闭离线编辑
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
function summary(task: Task) {
  const wait = task.waiting
  return (
    <>
      <b>{task.title}</b>
      <span>
        {itemTypes[task.itemType || 'task']} ·{' '}
        {task.done ? '已完成' : statusLabels[task.status]} ·{' '}
        {priorityLabels[task.priority]}优先 · {task.due || '未排期'} {task.time}{' '}
        {task.estimateMinutes ? task.estimateMinutes + ' 分钟' : ''}
      </span>
      {task.description && <span>{task.description}</span>}
      {wait && (
        <span>
          {[
            wait.contact,
            wait.material,
            wait.followUp ? '跟进 ' + wait.followUp : '不提醒',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      )}
    </>
  )
}
export function ResolveTasks({ items }: { items: TaskCollision[] }) {
  const [selected, set] = useState(new Map<string, 'mine' | 'theirs'>())
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  return (
    <details className="resolveTasks">
      <summary>对比并选择版本 · {items.length} 条任务</summary>
      <p>每条保留一个完整版本。没有冲突的修改会一并合并。</p>
      {items.map(({ id, mine, theirs }, n) => (
        <fieldset key={id}>
          <legend>任务 {n + 1}</legend>
          {(['mine', 'theirs'] as const).map((k) => (
            <label key={k}>
              <input
                type="radio"
                name={'resolve-' + n}
                checked={selected.get(id) === k}
                onChange={() => set(new Map(selected).set(id, k))}
              />
              <span>
                {k === 'mine' ? '保留本机' : '保留云端'}
                {summary(k === 'mine' ? mine : theirs)}
              </span>
            </label>
          ))}
        </fieldset>
      ))}
      <button
        className="primary"
        disabled={busy || !items.every((i) => selected.has(i.id))}
        onClick={async () => {
          wait(true)
          try {
            await chooseConflicts(
              new Set(
                items
                  .filter((i) => selected.get(i.id) === 'mine')
                  .map((i) => i.id),
              ),
              items,
            )
          } catch (e) {
            warn((e as Error).message)
          } finally {
            wait(false)
          }
        }}
      >
        合并并同步
      </button>
      {error && <p className="red">{error}</p>}
    </details>
  )
}
