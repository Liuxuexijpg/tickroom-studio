import { Heatmap } from './Heatmap'
import { cloud } from '../../store/cloud'
import { vaultName, noteUrl } from '../../domain/obsidian'
import { downloadReport } from '../ai/ReportDraft'
import { Capture } from '../agenda/Capture'
import {
  useStorage,
  desktop,
  useWorkspace,
  ui,
  navigate,
  openStudyDigest,
  notify,
  update,
  confirmWrite,
} from '../../store/workspace'
import { unwrap } from '../../domain/desktop'
import { Heading, Panel, Empty } from '../../components/Common'
export function ArchivePage() {
  const w = useWorkspace((s) => s.data)
  const preview = useWorkspace((s) => !!s.preview)
  const storage = useStorage((s) => (preview ? undefined : s.info))
  async function copy(name: string, open = false) {
    if (!desktop) return
    try {
      const file = unwrap(await desktop.exportReport(name))
      if (!open || !storage?.vaultRoot) return notify('已另存 · ' + file)
      const root = storage.vaultRoot.replaceAll('\\', '/') + '/'
      const written = file.replaceAll('\\', '/')
      if (!written.startsWith(root) || written.slice(root.length).includes('#'))
        return notify('已另存，无法生成打开链接。可在设置中打开报告目录。')
      const url = noteUrl({
        vault: vaultName(storage.vaultRoot),
        file: written.slice(root.length),
      })
      try {
        unwrap(await desktop.openNote(url))
        notify('已另存并请求 Obsidian 打开副本')
      } catch {
        notify('副本已保存。请确认安装了 Obsidian 并已打开此仓库。')
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : '无法写入副本，请检查目录。')
    }
  }
  return (
    <>
      <Heading
        title="复盘与档案"
        sub="按日期查看保存的复盘和工作报告"
        action={
          <div className="actions">
            {!preview && <button onClick={openStudyDigest}>学习日报</button>}
            <button
              className="primary"
              onClick={() => {
                navigate('studio')
                ui({ mode: 'night' })
              }}
            >
              写今日复盘
            </button>
          </div>
        }
      />
      <Heatmap />
      {!!Object.keys(w.reportDrafts || {}).length && (
        <Panel title="继续写报告">
          {Object.entries(w.reportDrafts || {})
            .sort(([, a], [, b]) => b.at - a.at)
            .map(([id, d]) => (
              <div className="archiveItem" key={id}>
                <b>{d.title}</b>
                <div className="help">
                  {new Date(d.at).toLocaleString()} · {d.body.length} 字符
                </div>
                <div className="actions">
                  <button
                    className="primary"
                    onClick={() =>
                      ui({
                        dialog: { kind: 'report', type: 'daily', resume: id },
                      })
                    }
                  >
                    继续编辑
                  </button>
                  <button onClick={() => downloadReport(d.title, d.body)}>
                    下载草稿
                  </button>
                  <button
                    onClick={async () => {
                      if (!confirm('删除这份草稿？已存档的版本会保留。')) return
                      update((w) => {
                        const reportDrafts = { ...w.reportDrafts }
                        delete reportDrafts[id]
                        return { ...w, reportDrafts }
                      })
                      try {
                        await confirmWrite((w) => !w.reportDrafts?.[id])
                        notify('草稿已删除')
                      } catch (e) {
                        notify((e as Error).message)
                      }
                    }}
                  >
                    删除草稿
                  </button>
                </div>
              </div>
            ))}
        </Panel>
      )}
      <Panel title="每日复盘">
        {Object.entries(w.reviews)
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([day, v]) => (
            <details className="archiveItem" key={day}>
              <summary>{day}</summary>
              {[v.best, v.stuck, v.next].map((s, i) => (
                <p key={i}>
                  <b>{['进展', '卡点', '明天第一步'][i]}</b>　{s || '—'}
                </p>
              ))}
            </details>
          ))}
        {!Object.keys(w.reviews).length && (
          <Empty>在晚间复盘里点「存入笔记」，即可按日期回看。</Empty>
        )}
      </Panel>
      <Panel
        title="报告档案"
        action={
          <div className="actions">
            {desktop && !preview && (
              <button onClick={() => ui({ dialog: { kind: 'workCapture' } })}>
                整理今日工作
              </button>
            )}
            <button
              onClick={() => ui({ dialog: { kind: 'report', type: 'daily' } })}
            >
              写日报
            </button>
            <button
              onClick={() => ui({ dialog: { kind: 'report', type: 'weekly' } })}
            >
              写周报
            </button>
          </div>
        }
      >
        <p className="pad help">
          {preview
            ? '示例报告仅在本次体验有效。'
            : (cloud
                ? '保存在个人云工作区。'
                : desktop
                  ? '保存在本机 SQLite 数据库。'
                  : '保存在当前浏览器。') + '工作区备份包含已归档报告。'}
          {storage && (
            <span className="archiveTarget">
              {storage.vaultRoot
                ? 'Markdown 副本目录 · ' +
                  storage.vaultRoot +
                  ' / ' +
                  storage.reportFolder
                : '可在系统设置选择 Obsidian 报告目录。'}{' '}
              <button className="link" onClick={() => navigate('settings')}>
                归档设置
              </button>
            </span>
          )}
        </p>
        {Object.entries(w.reports)
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([name, text]) => (
            <details className="archiveItem" key={name}>
              <summary>{name}</summary>
              <button onClick={() => downloadReport(name, text)}>
                下载 .md
              </button>
              {storage?.vaultRoot && (
                <div className="actions">
                  <button onClick={() => copy(name)}>另存到报告目录</button>
                  <button onClick={() => copy(name, true)}>
                    另存并在 Obsidian 打开
                  </button>
                </div>
              )}
              <pre>{text}</pre>
            </details>
          ))}
        {!Object.keys(w.reports).length && (
          <Empty>生成报告后，点击「存入档案」即可留存。</Empty>
        )}
      </Panel>
    </>
  )
}
export function AssistantPage() {
  const hasProjects = useWorkspace((s) =>
    s.data.projects.some((p) => !p.archived),
  )
  return (
    <>
      <Heading
        title="AI 助手"
        sub="起草项目、处理任务，或根据工作记录撰写报告"
        action={<button onClick={() => navigate('settings')}>模型设置</button>}
      />
      <Capture />
      <Panel
        title="项目与执行"
        action={
          <button
            className="primary"
            onClick={() => ui({ dialog: { kind: 'planner' } })}
          >
            智能规划
          </button>
        }
      >
        <div className="pad actions">
          <button onClick={() => ui({ dialog: { kind: 'project', ai: true } })}>
            起草项目
          </button>
          <button onClick={() => ui({ dialog: { kind: 'task', ai: true } })}>
            起草任务
          </button>
          <button onClick={() => ui({ dialog: { kind: 'complete' } })}>
            完成任务
          </button>
          <button onClick={() => ui({ dialog: { kind: 'focus', ai: true } })}>
            开始专注
          </button>
        </div>
      </Panel>
      <Panel title="报告草稿">
        <div className="pad">
          <p>
            选择报告类型和受众，核对记录后用 AI 生成，可编辑正文并存入档案。
          </p>
          <div className="actions">
            {(['daily', 'weekly', 'stage'] as const).map((v, i) => (
              <button
                disabled={v === 'stage' && !hasProjects}
                className={i ? '' : 'primary'}
                key={v}
                onClick={() => ui({ dialog: { kind: 'report', type: v } })}
              >
                {['生成日报', '生成周报', '阶段汇报'][i]}
              </button>
            ))}
          </div>
        </div>
      </Panel>
    </>
  )
}
