import { cloud } from '../../store/cloud'
import { CloudLauncher } from '../cloud/CloudLauncher'
import { setVaultIndex } from '../../store/vault'
import { useEffect, useState, type ReactNode } from 'react'
import { Panel } from '../../components/Common'
import { Icon } from '../../components/Icon'
import { unwrap, type DesktopAction } from '../../domain/desktop'
import {
  desktop,
  notify,
  refreshStorage,
  enterExample,
  useWorkspace,
  retrySave,
  useStorage,
} from '../../store/workspace'
import { BackupPanel } from './BackupPanel'

export function StorageGate({ children }: { children: ReactNode }) {
  const { fatal, unsaved } = useStorage()
  useEffect(() => {
    void refreshStorage().catch(() => notify('未能读取存储位置，请重启应用。'))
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

// The empty workspace is usable immediately. These shortcuts never create data.
export function DesktopStart() {
  const { firstRun, info } = useStorage()
  const preview = useWorkspace((s) => !!s.preview)
  const [view, setView] = useState<'cloud' | 'backup' | ''>('')
  if (!desktop || !firstRun || preview) return null
  return (
    <aside className="desktopStart" aria-label="工作区快捷操作">
      <div className="startRow">
        <span className="readyLocal">
          <Icon name="check" />
          {info?.development ? '开发测试工作区' : '本机工作区已就绪'}
          <small>已有云端数据？连接个人云即可查看</small>
        </span>
        <div className="startTools">
          <button
            className="primary"
            aria-expanded={view === 'cloud'}
            onClick={() => setView(view === 'cloud' ? '' : 'cloud')}
          >
            连接个人云
          </button>
          <button
            aria-expanded={view === 'backup'}
            onClick={() => setView(view === 'backup' ? '' : 'backup')}
          >
            导入备份
          </button>
          <button onClick={enterExample}>体验示例</button>
          <button
            aria-label="关闭快捷操作"
            onClick={() => useStorage.setState({ firstRun: false })}
          >
            <Icon name="close" />
          </button>
        </div>
      </div>
      {view === 'cloud' && <CloudLauncher />}
      {view === 'backup' && <BackupPanel welcome />}
    </aside>
  )
}

export function StoragePanel() {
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
          <h3>{info.development ? '开发测试工作区' : '日常工作区'}</h3>
          <p>
            {info.development
              ? '此窗口使用独立的测试数据和设置。运行 npm run local 或打开安装版可回到日常工作区。'
              : '安装版与 npm run local 共用这里的本机数据和设置。程序可以安装在其他位置，升级和卸载时会保留工作区。'}
          </p>
          <p>
            配置目录保存数据库位置、Obsidian 授权目录、桌面偏好和本机连接设置。
          </p>
          <code>{info.profileDirectory}</code>
          <div className="actions">
            <button onClick={() => apply('openProfileFolder')}>
              <Icon name="folder" />
              打开配置目录
            </button>
          </div>
        </section>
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
            <button onClick={() => apply('openDatabaseFolder')}>
              打开数据库目录
            </button>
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
          <small>
            切换到空目录时复制当前库，原库保留。选择已有库时，确认后切换，不合并。
          </small>
        </section>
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
        {error && (
          <p role="alert" className="red pad">
            {error}
          </p>
        )}
      </div>
    </Panel>
  )
}
