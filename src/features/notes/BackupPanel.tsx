import { useRef, useState } from 'react'
import { Panel } from '../../components/Common'
import { dateKey } from '../../domain/dates'
import { exportBackup, readBackup } from '../../domain/backup'
import type { Workspace } from '../../domain/model'
import { restoreWorkspace, useWorkspace } from '../../store/workspace'

export function BackupPanel() {
  const [pending, setPending] = useState<Workspace | null>(null)
  const [message, setMessage] = useState('')
  const selection = useRef(0)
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
      if (token === selection.current) setPending(data)
    } catch (err) {
      if (token === selection.current)
        setMessage(err instanceof Error ? err.message : '读取失败')
    }
  }
  return (
    <Panel title="工作区备份">
      <div className="pad">
        <p>
          导出项目、任务、内置笔记、档案、设置及专注记录。含 Obsidian
          库名和已绑定笔记路径，不含外部笔记正文和临时目录列表。模型连接单独保存在当前浏览器。运行中的计时在备份内以暂停或已完成状态保存。
        </p>
        <button onClick={download}>导出工作区 JSON</button>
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
              {Object.keys(pending.reports).length} 份报告
            </p>
            <p>确认后将用此备份替换当前工作区。</p>
            <div className="actions">
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await restoreWorkspace(pending)
                    setPending(null)
                    setMessage('工作区已恢复。')
                  } catch {
                    setMessage('恢复失败，请检查浏览器存储空间。')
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
