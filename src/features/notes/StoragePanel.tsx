import { cloud } from '../../store/cloud'
import { CloudLauncher } from '../cloud/CloudLauncher'
import { setVaultIndex } from '../../store/vault'
import { useEffect, useState, type ReactNode } from 'react'
import { Panel } from '../../components/Common'
import { Icon } from '../../components/Icon'
import { unwrap, type DesktopAction } from '../../domain/desktop'
import { blankWorkspace, initialWorkspace } from '../../domain/seed'
import {
  desktop,
  notify,
  refreshStorage,
  restoreWorkspace,
  retrySave,
  useStorage,
} from '../../store/workspace'
import { BackupPanel } from './BackupPanel'

export function StorageGate({ children }: { children: ReactNode }) {
  const { fatal, unsaved, firstRun } = useStorage()
  const [message, setMessage] = useState('')
  useEffect(() => {
    void refreshStorage().catch(() =>
      setMessage('未能读取存储位置，请重启应用。'),
    )
    function protect(event: BeforeUnloadEvent) {
      if (!useStorage.getState().unsaved) return
      event.preventDefault()
      event.returnValue = true
    }
    function open(e: MouseEvent) {
      const anchor = (e.target as Element)?.closest('a')
      if (!desktop || !anchor || !anchor.href.startsWith('obsidian:')) return
      e.preventDefault()
      void desktop
        .openNote(anchor.href)
        .then(unwrap)
        .catch(() => notify('打开失败，请确认已安装 Obsidian 并注册仓库。'))
    }
    window.addEventListener('beforeunload', protect)
    document.addEventListener('click', open)
    return () => {
      window.removeEventListener('beforeunload', protect)
      document.removeEventListener('click', open)
    }
  }, [])
  if (fatal)
    return (
      <div className="localWelcome">
        <div className="card" role="alert">
          {fatal}
        </div>
      </div>
    )
  if (firstRun) {
    const launch = (sample: boolean) =>
      restoreWorkspace(sample ? initialWorkspace() : blankWorkspace()).catch(
        () => setMessage('无法创建工作区，请检查所选目录。'),
      )
    return (
      <main className="localWelcome">
        <div className="welcomeInner">
          <header>
            <i>
              <Icon name="glass" />
            </i>
            <div>
              <h1>欢迎使用刻间工作室</h1>
              <p>在这台电脑上开始，或接续浏览器里的工作。</p>
            </div>
          </header>
          <StoragePanel welcome />
          <div className="actions welcomeChoices">
            <button className="primary" onClick={() => launch(false)}>
              <Icon name="plus" />
              创建空白工作区
            </button>
            <button onClick={() => launch(true)}>使用示例数据</button>
          </div>
          <CloudLauncher />
          <BackupPanel welcome />
          {message && (
            <p className="red" role="alert">
              {message}
            </p>
          )}
        </div>
      </main>
    )
  }
  return (
    <>
      {children}
      {unsaved && (
        <aside role="alert" className="saveWarning">
          <strong>更改暂存于内存，请勿关闭</strong>
          <span>{unsaved}</span>
          <button onClick={retrySave}>重试保存</button>
        </aside>
      )}
    </>
  )
}

export function StoragePanel({ welcome = false }: { welcome?: boolean }) {
  const { info, unsaved } = useStorage()
  const [folder, setFolder] = useState<string | null>(null)
  const [auto, setAuto] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function apply(action: DesktopAction | 'save') {
    if (!desktop || !info || busy) return
    setError('')
    setBusy(true)
    try {
      const result =
        action === 'save'
          ? await desktop.configureArchive(
              folder ?? info.reportFolder,
              auto ?? info.autoArchive,
            )
          : await desktop.action(action)
      const next = unwrap(result)
      if (next.vaultRoot !== info.vaultRoot) setVaultIndex(null)
      useStorage.setState({ info: next })
      setFolder(null)
      setAuto(null)
      if (action === 'save') notify('报告归档设置已保存')
    } catch (err) {
      setError(err instanceof Error ? err.message : '设置未能保存。')
    } finally {
      setBusy(false)
    }
  }
  if (cloud) return null
  if (!desktop)
    return (
      <Panel title="数据位置">
        <div className="pad storageHelp">
          <b>当前浏览器 · {location.origin}</b>
          <p>
            项目、任务、目标、专注、内置笔记和报告保存在此地址的浏览器存储中。更换浏览器、地址或端口会打开另一份工作区。
          </p>
          <p>
            迁移到桌面版时，先在下方导出 JSON。桌面版可自选 SQLite
            目录，把报告另存到 Obsidian。
          </p>
        </div>
      </Panel>
    )
  if (!info)
    return (
      <Panel title="本机存储">
        <p className="pad">正在读取本机数据位置…</p>
      </Panel>
    )
  return (
    <Panel title="本机存储" action={<small>SQLite · v{info.version}</small>}>
      <div className="storageHelp">
        <section>
          <h3>工作区数据库</h3>
          <code>{info.database}</code>
          <p>
            保存项目、任务、目标、专注、课题、随手记、内置笔记、复盘和报告正文，包含已绑定的库名及笔记路径。数据库未加密，请选自己的本地目录。选择在本机保存的
            DeepSeek 密钥由 Windows 单独加密保管，不随数据库移动。
          </p>
          <div className="actions">
            <button
              disabled={busy || !!unsaved}
              onClick={() => apply('chooseDatabase')}
            >
              <Icon name="folder" />
              更改数据库目录
            </button>
            {!welcome && (
              <button onClick={() => apply('openDatabaseFolder')}>
                打开目录
              </button>
            )}
            {info.database !== info.defaultDatabase && (
              <button
                disabled={busy || !!unsaved}
                onClick={() => apply('defaultDatabase')}
              >
                使用默认目录
              </button>
            )}
            {info.hasRecovery && (
              <button
                disabled={busy || !!unsaved}
                onClick={() => apply('restorePrevious')}
              >
                恢复至上次导入前
              </button>
            )}
          </div>
          {!welcome && (
            <small>
              切换到空目录时复制当前库，原库保留。选择已有库时，确认后切换，不合并。
            </small>
          )}
        </section>
        {!welcome && (
          <section>
            <h3>随手记和报告 · Obsidian</h3>
            <p>
              选择仓库后，本机新建和修改的随手记默认写入「刻间/随手记」，每条可单独关闭，也可选择已有笔记并确认追加到末尾。学习中心可列出笔记，报告副本按下方设置保存。切换或解绑仓库会保留已有文件。
            </p>
            {info.vaultRoot && <code>{info.vaultRoot}</code>}
            <div className="actions">
              <button onClick={() => apply('chooseVault')} disabled={busy}>
                <Icon name="folder" />
                {info.vaultRoot ? '更换仓库目录' : '选择仓库根目录'}
              </button>
              {info.vaultRoot && (
                <>
                  <button onClick={() => apply('forgetVault')} disabled={busy}>
                    解除授权
                  </button>
                </>
              )}
            </div>
            {info.vaultRoot && (
              <>
                <label>
                  仓库中的报告子目录
                  <input
                    maxLength={160}
                    value={folder ?? info.reportFolder}
                    onChange={(e) => setFolder(e.target.value)}
                  />
                </label>
                <label className="storageToggle">
                  <input
                    type="checkbox"
                    checked={auto ?? info.autoArchive}
                    onChange={(e) => setAuto(e.target.checked)}
                  />
                  点击「存入档案」时同时写入 Markdown 副本
                </label>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={busy || (folder === null && auto === null)}
                    onClick={() => apply('save')}
                  >
                    保存归档设置
                  </button>
                  <button onClick={() => apply('openReportFolder')}>
                    打开报告目录
                  </button>
                </div>
                <small>
                  首次写入时创建子目录。内容有改动时另存新稿，不覆盖同名文件。
                </small>
              </>
            )}
          </section>
        )}
        {error && (
          <p role="alert" className="red pad">
            {error}
          </p>
        )}
      </div>
    </Panel>
  )
}
