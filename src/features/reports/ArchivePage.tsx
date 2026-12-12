import { downloadReport } from '../ai/ReportDraft'
import { Capture } from '../agenda/Capture'
import { useWorkspace, ui, navigate } from '../../store/workspace'
import { Heading, Panel, Empty } from '../../components/Common'
export function ArchivePage() {
  const w = useWorkspace((s) => s.data)
  return (
    <>
      <Heading
        title="复盘与档案"
        sub="按日期查看保存的复盘和工作报告"
        action={
          <button
            className="primary"
            onClick={() => {
              navigate('studio')
              ui({ mode: 'night' })
            }}
          >
            写今日复盘
          </button>
        }
      />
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
          保存在当前浏览器。下载 Markdown 文件后可放入 Obsidian
          仓库，工作区备份也包含已归档报告。
        </p>
        {Object.entries(w.reports)
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([name, text]) => (
            <details className="archiveItem" key={name}>
              <summary>{name}</summary>
              <button onClick={() => downloadReport(name, text)}>
                下载 .md
              </button>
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
      <Panel title="项目与执行">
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
