import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../../components/Icon'
import { Panel } from '../../components/Common'
import {
  cloud,
  discardAndRefresh,
  flush,
  login,
  logout,
  openCloud,
  useCloud,
} from '../../store/cloud'
import { personalWorkspace, navigate } from '../../store/workspace'
import { exportBackup } from '../../domain/backup'

let invitation = ''
if (cloud) {
  const fragment = new URLSearchParams(location.hash.slice(1))
  invitation = fragment.get('activate') || ''
  if (invitation) history.replaceState(null, '', '/')
  if ('serviceWorker' in navigator)
    void navigator.serviceWorker.register('/sw.js').catch(() => {})
}

function Login() {
  const { setup, phase, name } = useCloud()
  const [account, setAccount] = useState(name)
  const [code, setCode] = useState(invitation)
  const [secret, setSecret] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const failed = phase === 'network',
    expired = phase === 'expired'
  return (
    <main className="cloudLogin">
      <div className="cloudSheet">
        <header>
          <img src="/icon-192.png" width="52" height="52" alt="" />
          <div>
            <b>刻间工作室</b>
            <small>TICKROOM STUDIO</small>
          </div>
        </header>
        {phase === 'loading' ? (
          <p role="status">正在连接个人工作区…</p>
        ) : failed ? (
          <>
            <h1>连接未成功</h1>
            <p>请检查网络和服务器地址。</p>
            <button className="primary" onClick={() => void openCloud()}>
              重新连接
            </button>
          </>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (busy) return
              if (setup && repeat !== secret) {
                setError('两次输入的密码不一致。')
                return
              }
              setBusy(true)
              setError('')
              try {
                await login(
                  account.trim(),
                  secret,
                  setup ? code.trim() : undefined,
                )
                invitation = ''
              } catch (err) {
                setError((err as Error).message)
              } finally {
                setBusy(false)
              }
            }}
          >
            <h1>
              {setup ? '启用个人工作区' : expired ? '重新登录' : '欢迎回来'}
            </h1>
            <p>
              {setup
                ? '仅限服务器所有者首次使用。启用后将关闭账号创建。'
                : expired
                  ? '登录已过期，请使用原账号继续。'
                  : '登录后接续你的日程、任务和项目。'}
            </p>
            {setup && (
              <label>
                一次性启用码
                <input
                  required
                  type="password"
                  name="activation"
                  autoComplete="off"
                  value={code}
                  placeholder="来自部署时的启用文件"
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
            )}
            <label>
              账号
              <input
                name="username"
                minLength={2}
                maxLength={40}
                required
                placeholder={
                  setup ? '2–40 位中文、字母、数字或 . _ -' : '输入账号'
                }
                autoCapitalize="none"
                readOnly={expired}
                autoComplete="username"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
              />
            </label>
            <label>
              密码
              <input
                name="password"
                type="password"
                autoComplete={setup ? 'new-password' : 'current-password'}
                placeholder={setup ? '至少 12 位，请使用独立密码' : '输入密码'}
                required
                minLength={12}
                maxLength={160}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </label>
            {setup && (
              <label>
                确认密码
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={160}
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value)}
                />
              </label>
            )}
            {error && (
              <p className="red" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? '正在连接…' : setup ? '创建账号并进入' : '登录'}{' '}
              <Icon name="arrow" />
            </button>
          </form>
        )}
        <footer>
          <Icon name="screen" /> 私有部署 · {location.host}
        </footer>
      </div>
    </main>
  )
}

export function CloudGate({ children }: { children: ReactNode }) {
  const { phase, problem, pending, name } = useCloud()
  const [alert, setAlert] = useState('')
  useEffect(() => {
    if (cloud) document.body.classList.add('cloudMode')
  }, [])
  if (!cloud) return children
  if (!name || phase === 'expired' || phase === 'login' || phase === 'loading')
    return <Login />
  const conflict = phase === 'conflict'
  return (
    <>
      {children}
      {(problem || alert) && (
        <aside className="cloudWarning" role="alert">
          <strong>{pending ? '更改尚未同步，请保留此页面' : '离线查看'}</strong>
          <span>{alert || problem}</span>
          {pending && (
            <button
              onClick={() => {
                const backup = exportBackup(personalWorkspace())
                const u = URL.createObjectURL(
                  new Blob([JSON.stringify(backup)], {
                    type: 'application/json',
                  }),
                )
                const a = document.createElement('a')
                a.href = u
                a.download = 'tickroom-pending.json'
                a.click()
                setTimeout(() => URL.revokeObjectURL(u), 1500)
              }}
            >
              导出本机副本
            </button>
          )}
          {conflict || phase === 'failed' ? (
            <button
              onClick={async () => {
                if (
                  !confirm(
                    '将舍弃本页尚未提交的内容，保留服务器版本。建议先导出本机副本。确认继续？',
                  )
                )
                  return
                try {
                  await discardAndRefresh()
                  setAlert('')
                  navigate('agenda')
                } catch {
                  setAlert('暂时无法读取，请稍后重试。')
                }
              }}
            >
              读取服务器版本
            </button>
          ) : (
            <button
              onClick={() => {
                setAlert('')
                void flush()
              }}
            >
              重新连接
            </button>
          )}
        </aside>
      )}
    </>
  )
}
export function CloudBadge() {
  const { phase } = useCloud()
  if (!cloud) return <button className="localBadge" onClick={()=>navigate('settings')} title="查看数据位置">{window.tickroom?'本机 SQLite':'本地浏览器'}</button>
  return (
    <button
      type="button"
      className={'cloudBadge ' + phase}
      onClick={() => navigate('settings')}
      aria-label="云端工作区设置"
    >
      <i />
      <span className="cloudWhere">个人云 · </span>
      {phase === 'ready' ? '已同步' : phase === 'saving' ? '同步中' : '待同步'}
    </button>
  )
}

export function CloudSettings() {
  const { name, pending, revision, phase } = useCloud()
  const [info, setInfo] = useState('')
  async function signOut(others = false) {
    if (
      !confirm(
        others
          ? '其他已登录设备将需要重新登录。确定继续？'
          : '退出当前设备的账号？',
      )
    )
      return
    try {
      await logout(others)
      if (others) setInfo('其他设备已退出。')
    } catch (e) {
      setInfo((e as Error).message)
    }
  }
  if (!cloud) return null
  return (
    <Panel title="个人云工作区">
      <div className="pad settings cloudProfile">
        <h3>
          {name} ·{' '}
          {phase === 'ready'
            ? '版本 ' + revision
            : phase === 'saving'
              ? '正在同步'
              : '同步暂停'}
        </h3>
        <p>{location.origin}</p>
        <p>
          本工作区保存在当前服务器。项目、个人复盘、任务、随手记、内置笔记、归档报告和笔记相对路径随账号同步。反馈单独保存。模型密钥、本机目录授权和外部笔记正文不会随工作区同步。
        </p>
        <p>
          手机安装可用 Safari 的「分享 → 添加到主屏幕」，或 Chrome
          的「安装应用」。离线时请不要关闭有未同步更改的页面。
        </p>
        <div className="actions">
          <button onClick={() => void flush()}>立即同步</button>
          <button disabled={pending} onClick={() => void signOut(true)}>
            退出其他设备
          </button>
          <button disabled={pending} onClick={() => void signOut()}>
            退出登录
          </button>
        </div>
        {info && <p role="status">{info}</p>}
      </div>
    </Panel>
  )
}
