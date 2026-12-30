import { openLocal } from '../../domain/desktop'
import { sizeOfWorkspace, format } from '../../domain/compatibility'
import { useWorkspace } from '../../store/workspace'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Icon } from '../../components/Icon'
import { Panel } from '../../components/Common'
import {
  cloud,
  api,
  HttpError,
  accessMessage,
  discardAndRefresh,
  flush,
  login,
  logout,
  openCloud,
  useCloud,
} from '../../store/cloud'
import { personalWorkspace, navigate } from '../../store/workspace'
import { DeviceSettings, LocalUnlock, ResolveTasks } from './Offline'
import { exportBackup } from '../../domain/backup'

let invitation = '',
  joinCode = ''
if (cloud) {
  const fragment = new URLSearchParams(location.hash.slice(1))
  invitation = fragment.get('activate') || ''
  joinCode = fragment.get('join') || ''
  if (invitation || joinCode) history.replaceState(null, '', '/')
  if ('serviceWorker' in navigator)
    void navigator.serviceWorker.register('/sw.js').catch(() => {})
}

function exportPending() {
  const backup = exportBackup(personalWorkspace())
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(backup)], { type: 'application/json' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'tickroom-pending.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
function Login() {
  const { setup, phase, name, pending } = useCloud()
  const [account, setAccount] = useState(name)
  const [code, setCode] = useState(invitation)
  const [joining, setJoining] = useState(!!joinCode)
  const [familyCode, setFamilyCode] = useState(joinCode)
  const [alias, setAlias] = useState('')
  const [secret, setSecret] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const failed = phase === 'network',
    expired = phase === 'expired'
  const join = joining && !setup && !expired
  const creating = setup || join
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
        {phase === 'locked' ? (
          <LocalUnlock />
        ) : phase === 'loading' ? (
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
              if (creating && repeat !== secret) {
                setError('两次输入的密码不一致。')
                return
              }
              setBusy(true)
              setError('')
              try {
                if (join) {
                  await api('family/join', 'POST', {
                    name: account.trim(),
                    password: secret,
                    alias: alias.trim(),
                    code: familyCode.trim(),
                  })
                  joinCode = ''
                  setJoining(false)
                }
                await login(
                  account.trim(),
                  secret,
                  setup ? code.trim() : undefined,
                )
                invitation = ''
              } catch (err) {
                setError(
                  err instanceof HttpError
                    ? err.reason === 'origin'
                      ? accessMessage(err)
                      : err.status === 403
                        ? '家庭邀请码已使用、撤回或过期。已有账号请直接登录，新成员请联系管理员重新邀请。'
                        : err.status === 409
                          ? '账号或昵称已用，或家庭已变更。请核对邀请后再试。'
                          : err.status === 429
                            ? '操作过于频繁，请稍后再试。'
                            : '请核对邀请码、账号格式和家庭昵称。邀请码只能使用一次。'
                    : (err as Error).message,
                )
              } finally {
                setBusy(false)
              }
            }}
          >
            <h1>
              {join
                ? '受邀加入家庭'
                : setup
                  ? '启用个人工作区'
                  : expired
                    ? '重新登录'
                    : '欢迎回来'}
            </h1>
            <p>
              {join
                ? '使用独立账号加入。家人能看到你的昵称和共享事项。已有账号请先登录，再从家庭空间加入。'
                : setup
                  ? '仅限服务器所有者首次使用。此后新成员需要邀请。'
                  : expired
                    ? '登录已过期，请使用原账号继续。'
                    : '本人和家人都用各自账号登录。已加入家庭无需再填邀请码。'}
            </p>
            {expired && pending && (
              <>
                <p>
                  本页仍有未上传的内容。可以先另存个人工作区，备份内含私密资料，请妥善保管。
                </p>
                <button type="button" onClick={exportPending}>
                  导出本机副本
                </button>
              </>
            )}
            {join && (
              <>
                <label>
                  家庭邀请码
                  <input
                    name="joinCode"
                    type="password"
                    autoComplete="off"
                    required
                    value={familyCode}
                    onChange={(e) => setFamilyCode(e.target.value)}
                  />
                </label>
                <label>
                  家庭昵称
                  <input
                    name="alias"
                    required
                    maxLength={40}
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                  />
                </label>
              </>
            )}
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
                  creating ? '2–40 位中文、字母、数字或 . _ -' : '输入账号'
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
                autoComplete={creating ? 'new-password' : 'current-password'}
                placeholder={
                  creating ? '至少 12 位，请使用独立密码' : '输入密码'
                }
                required
                minLength={12}
                maxLength={160}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
              />
            </label>
            {creating && (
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
              {busy
                ? '正在连接…'
                : join
                  ? '创建账号并加入家庭'
                  : setup
                    ? '创建账号并进入'
                    : '登录'}{' '}
              <Icon name="arrow" />
            </button>
            {!setup && !expired && (
              <button
                className="link blue"
                type="button"
                disabled={busy}
                onClick={() => {
                  setJoining(!joining)
                  setError('')
                  setSecret('')
                  setRepeat('')
                }}
              >
                {join ? '已有账号，返回登录' : '使用家庭邀请码注册'}
              </button>
            )}
          </form>
        )}
        <footer>
          <Icon name="screen" /> 私有部署 · {location.host}
        </footer>
      </div>
    </main>
  )
}

function AccountNotice() {
  const identity = useCloud((s) => s.identity)
  const [text, setText] = useState('')
  useEffect(() => {
    if (!identity || !window.tickroomInbox?.status) return
    let active = true
    function check() {
      if (!identity) return
      void window.tickroomInbox
        ?.status?.(identity)
        .then(({ state, switched }) => {
          if (active)
            setText(
              switched
                ? '这个窗口换过账号。请关闭并重新打开个人云，再整理本机工作记录。'
                : state === 'different'
                  ? '当前账号与常用账号不同。已暂停接收本机工作记录，请切回原账号或重新设置启动工作区。'
                  : '',
            )
        })
        .catch(() => {})
    }
    check()
    window.addEventListener('focus', check)
    window.addEventListener('tickroom-home', check)
    return () => {
      active = false
      window.removeEventListener('focus', check)
      window.removeEventListener('tickroom-home', check)
    }
  }, [identity])
  return text ? (
    <div role="status" className="offlineNotice">
      <span>{text}</span>
      <button onClick={() => navigate('settings')}>查看设置</button>
    </div>
  ) : null
}
export function CloudGate({ children }: { children: ReactNode }) {
  const { phase, problem, pending, name, device, deviceProblem, collisions } =
    useCloud()
  const [alert, setAlert] = useState('')
  useEffect(() => {
    if (cloud) document.body.classList.add('cloudMode')
  }, [])
  if (!cloud) return children
  if (!name || phase === 'expired' || phase === 'login' || phase === 'loading')
    return <Login />
  const conflict = phase === 'conflict'
  const offline = phase === 'network' && device === 'saved'
  return (
    <>
      {children}
      <AccountNotice />
      {(!offline || alert) && (problem || alert || deviceProblem) && (
        <aside className="cloudWarning" role="alert">
          <strong>
            {conflict
              ? '同步冲突'
              : deviceProblem
                ? '本机副本未更新'
                : pending
                  ? '更改尚未同步，请保留此页面'
                  : '暂时离线'}
          </strong>
          {(!offline || alert) && (
            <span>{alert || deviceProblem || problem}</span>
          )}
          {conflict && collisions?.length ? (
            <ResolveTasks items={collisions} />
          ) : null}
          {pending && <button onClick={exportPending}>导出本机副本</button>}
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
export function OfflineNotice() {
  const { phase, device, pending } = useCloud()
  if (!cloud || phase !== 'network' || device !== 'saved') return null
  return (
    <div className="offlineNotice" role="status">
      <span>{pending ? '已离线保存，联网后同步' : '正在使用离线副本'}</span>
      <button className="link blue" onClick={() => void flush()}>
        重新连接
      </button>
    </div>
  )
}
function CloudDesktop() {
  const inbox = window.tickroomInbox
  const { identity, phase } = useCloud()
  const [info, setInfo] = useState<{ state: string; version: string }>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!identity || !inbox?.status) return
    let active = true
    function refresh() {
      if (inbox?.status && identity)
        void inbox
          .status(identity)
          .then((v) => {
            if (active) setInfo(v)
          })
          .catch(() => {})
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [identity, inbox])
  if (!inbox) return null
  if (!inbox.remember || !identity)
    return <small>升级桌面程序后可设置常用工作区。</small>
  return (
    <div className="cloudDock">
      <b>Windows 桌面版 {info?.version ? 'v' + info.version : ''}</b>
      <p>
        {info?.state === 'current'
          ? '这里是启动工作区。登录失效时请使用原账号登录。'
          : info?.state === 'different'
            ? '当前账号与启动时记住的账号不同。请核对账号，确认无误再操作。'
            : '可以让桌面版下次直接打开这里。本机数据和文件权限仍独立。'}
      </p>
      <div className="actions">
        {info?.state !== 'current' && (
          <button
            className="primary"
            disabled={phase !== 'ready'}
            onClick={async () => {
              setError('')
              try {
                if (await inbox.remember!(identity)) {
                  setInfo(await inbox.status!(identity))
                  window.dispatchEvent(new Event('tickroom-home'))
                }
              } catch {
                setError('未能保存启动偏好，请在桌面版重试。')
              }
            }}
          >
            设为启动工作区
          </button>
        )}
        <button onClick={() => void openLocal('studio')}>打开本机工作区</button>
        <button onClick={() => void openLocal('settings')}>
          桌面提醒与助手设置
        </button>
      </div>
      {error && <span className="red">{error}</span>}
    </div>
  )
}
export function CloudBadge() {
  const { phase, device, name, syncedAt } = useCloud()
  if (!cloud)
    return (
      <button
        className="localBadge"
        onClick={() => navigate('settings')}
        title="查看数据位置"
      >
        {window.tickroom ? '本机 SQLite' : '本地浏览器'}
      </button>
    )
  return (
    <button
      type="button"
      className={'cloudBadge ' + phase}
      onClick={() => navigate('settings')}
      title={
        location.host +
        ' · ' +
        name +
        (syncedAt
          ? ' · 上次同步 ' + new Date(syncedAt).toLocaleTimeString()
          : '')
      }
      aria-label="云端工作区设置"
    >
      <i />
      <span className="cloudWhere">
        个人云 · <b>{name}</b> ·{' '}
      </span>
      {phase === 'ready'
        ? '已同步'
        : phase === 'saving'
          ? '同步中'
          : phase === 'network' && device === 'saved'
            ? '离线副本'
            : '待同步'}
    </button>
  )
}

function Capacity() {
  const { serviceVersion, serviceFormat, syncedAt } = useCloud()
  const data = useWorkspace((s) => s.preview?.personal ?? s.data)
  const { images, bytes, percent } = useMemo(
    () => sizeOfWorkspace(data),
    [data],
  )
  const mb = (value: number) => (value / 1048576).toFixed(2) + ' MiB'
  return (
    <section className="workspaceSize">
      <b>工作区容量 · {mb(bytes)} / 8 MiB</b>
      <progress
        value={Math.min(percent, 100)}
        max={100}
        aria-label="工作区用量"
      />
      <small>图片约 {mb(images)} · 另存的 Obsidian 文件不占此额度</small>
      {percent >= 75 && (
        <div role="status">
          <p>
            已使用约 {percent}
            %。请先导出副本，可编辑随手记移除图片或删除不用的报告草稿。
          </p>
          <button onClick={exportPending}>导出本机副本</button>
        </div>
      )}
      <small>
        云服务{' '}
        {serviceVersion && serviceVersion !== 'unknown'
          ? serviceVersion
          : '未报告版本'}{' '}
        ·{' '}
        {syncedAt
          ? '最近同步 ' + new Date(syncedAt).toLocaleString()
          : '尚未确认同步'}
      </small>
      {serviceFormat && serviceFormat !== format && (
        <p className="red">
          云服务与网页版本不一致，请升级后再使用草稿、验收和会话整理。
        </p>
      )}
    </section>
  )
}
export function CloudSettings() {
  const { name, pending, revision, phase, device } = useCloud()
  const [info, setInfo] = useState('')
  async function signOut(others = false) {
    if (
      !confirm(
        others
          ? '其他已登录设备将需要重新登录。确定继续？'
          : device === 'saved' || device === 'error' || device === 'saving'
            ? '退出当前设备并移除已解锁的离线副本？'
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
            ? '数据版本 ' + revision
            : phase === 'saving'
              ? '正在同步'
              : '同步暂停'}
        </h3>
        <p>{location.origin}</p>
        <Capacity />
        <CloudDesktop />
        <p>
          项目、个人复盘、任务、随手记、内置笔记、归档报告和笔记相对路径随账号同步。反馈单独保存。本机目录授权和外部笔记正文保留在原设备。选择「保存到个人云并启用」后，同一账号的设备可以使用已保存的
          DeepSeek 连接。
        </p>
        <p>
          手机安装可用 Safari 的「分享 → 添加到主屏幕」，或 Chrome
          的「安装应用」。只有显示「已同步」或「已离线保存」后才适合关闭页面。
        </p>
        {!window.tickroomInbox && (
          <details className="cloudShortcuts">
            <summary>手机快捷入口</summary>
            <p>
              复制链接保存为浏览器书签，打开后可直接填写。支持快捷操作的设备也可以长按已安装的刻间图标。
            </p>
            <div className="actions">
              {[
                ['随手记', 'note'],
                ['新建任务', 'task'],
                ['一句话安排', 'plan'],
              ].map(([label, hash]) => (
                <button
                  key={hash}
                  onClick={async () => {
                    const url = location.origin + '/#' + hash
                    try {
                      await navigator.clipboard.writeText(url)
                      setInfo(
                        '已复制「' + label + '」入口。链接不包含登录信息。',
                      )
                    } catch {
                      setInfo('请手动复制 ' + url)
                    }
                  }}
                >
                  复制{label}链接
                </button>
              ))}
            </div>
          </details>
        )}
        <div className="actions">
          <button onClick={() => void flush()}>立即同步</button>
          <button onClick={() => navigate('family')}>家庭空间</button>
          <button disabled={pending} onClick={() => void signOut(true)}>
            退出其他设备
          </button>
          <button disabled={pending} onClick={() => void signOut()}>
            退出登录
          </button>
        </div>
        {info && <p role="status">{info}</p>}
        <DeviceSettings />
      </div>
    </Panel>
  )
}
