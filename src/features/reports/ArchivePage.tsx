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
      <Panel title="报告档案">
        {Object.entries(w.reports)
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([name, text]) => (
            <details className="archiveItem" key={name}>
              <summary>{name}</summary>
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
      <Heading title="AI 助手" sub="从工作台数据整理可编辑的报告草稿" />
      <Panel title="报告草稿">
        <div className="pad">
          <p>
            V0.1 使用本地模板生成 Markdown。复制提示词后，可在自己的 AI
            助手中润色。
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
