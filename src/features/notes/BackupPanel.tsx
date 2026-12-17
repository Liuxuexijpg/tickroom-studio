import { cloud, downloadPrevious, useCloud } from '../../store/cloud'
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
  const [previewRevision, setPreviewRevision] = useState(-1)
  const revision = useCloud((s) => s.revision)
  function preview(data: Workspace) {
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
            <h3>恢复预览</h3>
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
