import { unwrap } from '../../domain/desktop'
import { workspaceSchema } from '../../domain/backup'
import { api, cloud, downloadPrevious, useCloud } from '../../store/cloud'
import { useRef, useState } from 'react'
import { Panel } from '../../components/Common'
import { dateKey } from '../../domain/dates'
import { exportBackup, readBackup } from '../../domain/backup'
import type { Workspace } from '../../domain/model'
import { desktop, restoreWorkspace, useWorkspace } from '../../store/workspace'

export function BackupPanel({ welcome = false }: { welcome?: boolean } = {}) {
  const [pending, setPending] = useState<Workspace | null>(null)
  const [message, setMessage] = useState('')
  const selection = useRef(0)
  const owner = useCloud((s) => s.account === 1)
  const [archives, showArchive] = useState('')
  const [snapshots, list] = useState<{ day: string; revision: number }[]>()
  const [point, choose] = useState('')
  const [previewOf, setPreviewOf] = useState('')
  async function findPoints() {
    if (cloud && owner)
      void api<{ state: string; day?: string }>('archives')
        .then(({ state, day }) => {
          showArchive(
            state === 'disabled'
              ? '服务器未开启整库文件备份。'
              : state === 'running'
                ? '服务器正在校验整库备份。'
                : state === 'error'
                  ? '整库备份失败，请检查服务器可用空间、目录权限和备份工具。'
                  : day
                    ? '整库备份已校验 · ' + day + '，包含个人、家庭与反馈数据。'
                    : '尚未生成首份整库备份。',
          )
        })
        .catch(() => showArchive('暂时无法核对整库备份。'))
    try {
      const rows = desktop
        ? unwrap(await desktop.snapshots())
        : await api<{ day: string; revision: number }[]>('snapshots')
      list(rows)
      choose(rows[0]?.day || '')
      setMessage('')
    } catch {
      setMessage('无法读取恢复点。请确认存储位置和网络后重试。')
    }
  }
  async function readPoint() {
    const token = ++selection.current
    setPending(null)
    setMessage('')
    try {
      const result = desktop
        ? unwrap(await desktop.snapshot(point))
        : await api<{ data: Workspace; savedAt: string }>('snapshots/' + point)
      if (token !== selection.current) return
      const time = Date.parse(result.savedAt)
      if (!Number.isFinite(time)) throw Error()
      preview(
        exportBackup(workspaceSchema.parse(result.data), time).workspace,
        point + ' 自动恢复点',
      )
    } catch {
      if (token === selection.current)
        setMessage('恢复点已变更或损坏，请重新读取。')
    }
  }
  const [previewRevision, setPreviewRevision] = useState(-1)
  const revision = useCloud((s) => s.revision)
  function preview(data: Workspace, from = '') {
    setPreviewOf(from)
    setPending(data)
    setPreviewRevision(useCloud.getState().revision)
  }
  function download() {
    const backup = exportBackup(useWorkspace.getState().data)
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'tickroom-' + dateKey() + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function load(file?: File) {
    const token = ++selection.current
    setPending(null)
    setMessage('')
    if (!file) return
    try {
      const data = readBackup(await file.text())
      if (token === selection.current) preview(data)
    } catch (err) {
      if (token === selection.current)
        setMessage(err instanceof Error ? err.message : '读取失败')
    }
  }
  return (
    <Panel title={welcome ? '从备份导入' : '工作区备份'}>
      <div className="pad">
        {welcome ? (
          <p>
            在原浏览器地址的「系统设置 → 工作区备份」导出
            JSON，再在这里选择文件。导入不会删除浏览器里的数据。
          </p>
        ) : (
          <>
            <p>
              导出项目（含私密金额和个人复盘）、任务、目标、内置笔记、随手记及参考图、报告、外观及专注记录。请妥善保管备份。包含
              Obsidian
              库名和绑定路径，不包含外部正文、目录权限或模型配置。运行中的计时在备份内以暂停或已完成状态保存。
            </p>
            <button onClick={download}>导出工作区 JSON</button>
            {cloud && (
              <button
                onClick={async () => {
                  const token = ++selection.current
                  setMessage('')
                  setPending(null)
                  try {
                    const data = await downloadPrevious()
                    if (token === selection.current) preview(data)
                  } catch (e) {
                    setMessage((e as Error).message)
                  }
                }}
              >
                预览上次导入前的工作区
              </button>
            )}
          </>
        )}
        {(cloud || desktop) && !welcome && (
          <details
            className="careerIntro"
            onToggle={(e) => {
              if (e.currentTarget.open) void findPoints()
            }}
          >
            <summary>自动恢复点 · 近 14 天</summary>
            <p>
              每天首次修改前保留一份已有的个人工作区。与数据存放在同一台机器，不含家庭空间、反馈或外部笔记。请定期另存
              JSON。
            </p>
            {archives && <p role="status">{archives}</p>}
            {snapshots?.length ? (
              <div className="actions">
                <select
                  aria-label="选择自动恢复点"
                  value={point}
                  onChange={(e) => {
                    selection.current++
                    setPending(null)
                    choose(e.target.value)
                  }}
                >
                  {snapshots.map((row) => (
                    <option key={row.day} value={row.day}>
                      {row.day} · 版本 {row.revision}
                    </option>
                  ))}
                </select>
                <button onClick={() => void readPoint()}>预览恢复点</button>
              </div>
            ) : (
              <small>{snapshots ? '还没有自动恢复点。' : '正在读取…'}</small>
            )}
          </details>
        )}
        <label>
          选择备份文件
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              void load(file)
            }}
          />
        </label>
        {pending && (
          <section className="card">
            <h3>恢复预览 {previewOf}</h3>
            <p>
              将替换
              {cloud
                ? '个人云 · ' + useCloud.getState().name
                : desktop
                  ? '本机 SQLite'
                  : '当前浏览器'}
              ，不会合并同名内容。
            </p>
            <p>
              {pending.projects.length} 个项目 · {pending.tasks.length} 项任务 ·{' '}
              {Object.keys(pending.notes).length} 篇笔记 ·{' '}
              {pending.insights?.length || 0} 条随手记 ·{' '}
              {Object.keys(pending.reports).length} 份报告
            </p>
            <p>
              {cloud
                ? '确认后会上传此备份并替换云端工作区，所有关联设备都将更新。会保留上一次导入前的恢复点。'
                : '确认后将用此备份替换当前工作区。'}
              {cloud &&
                revision !== previewRevision &&
                '云端已有新内容，请重新选择文件。'}
              {desktop && !welcome && '数据库会保留上一次导入前的恢复点。'}
            </p>
            <div className="actions">
              <button
                className="primary"
                disabled={cloud && revision !== previewRevision}
                onClick={async () => {
                  try {
                    await restoreWorkspace(pending, previewRevision)
                    setPending(null)
                    setMessage('工作区已恢复。')
                  } catch (e) {
                    setMessage(
                      cloud
                        ? (e as Error).message
                        : '恢复失败，请检查可用存储空间和权限。',
                    )
                  }
                }}
              >
                确认恢复
              </button>
              <button onClick={() => setPending(null)}>取消恢复</button>
            </div>
          </section>
        )}
        <p role="status">{message}</p>
      </div>
    </Panel>
  )
}
