import { useState } from 'react'
import type { Project } from '../../domain/model'
import { projectStages } from '../../domain/workflow'
import { ui } from '../../store/workspace'

export function FilesPanel({ p }: { p: Project }) {
  const [error, warn] = useState('')
  const [busy, loading] = useState(false)
  const launch =
    window.tickroom?.projectFiles || window.tickroomInbox?.projectFiles
  const nodes = p.milestones || []
  const open = async () => {
    if (!launch || busy) return
    loading(true)
    warn('')
    const targets = [
      { id: 'project', kind: 'project', title: '项目 · ' + p.name },
      ...projectStages(p).map((s) => ({
        id: 'stage:' + s.id,
        kind: 'stage',
        title: '阶段 · ' + s.name,
      })),
      ...nodes.flatMap((m) => [
        { id: 'node:' + m.id, kind: 'node', title: '节点 · ' + m.title },
        ...(m.versions || []).map((v) => ({
          id: 'version:' + m.id + ':' + v.id,
          kind: 'version',
          title: '版本 · ' + m.title + ' / ' + v.label,
        })),
      ]),
    ]
    try {
      if (
        await launch({
          project: p.id,
          groups: [{ id: p.id, name: p.name, targets }],
        })
      )
        return
    } catch {
    } finally {
      loading(false)
    }
    warn('请使用桌面版的本机工作区或设为启动入口的个人云账号，再打开本机资料。')
  }
  return (
    <>
      <section className="detailSection filesPanel">
        <div className="subhead">
          <h3>本机资料</h3>
          {launch && (
            <button className="primary" onClick={open} disabled={busy}>
              {busy ? '打开中…' : '打开资料中心'}
            </button>
          )}
        </div>
        <p>
          {launch
            ? '选择项目文件夹，预览 PDF、图片和 Office 文字，查看文件被哪些项目、阶段和版本引用。'
            : '安装刻间 Windows 版后，可选择项目文件夹，预览文档并关联交付版本。'}
        </p>
        <small>
          目录和文件留在这台电脑。选择具体交付版本可另存本机副本，普通关联保留原文件位置。
        </small>
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="detailSection">
        <div className="subhead">
          <h3>交付清单</h3>
          <small>{nodes.length} 个节点</small>
        </div>
        {!nodes.length && (
          <p>在「验收」里增加交付节点，可在这里查看材料和版本。</p>
        )}
        {nodes.map((m) => {
          const v = m.versions?.at(-1)
          return (
            <div className="fileRecord" key={m.id}>
              <button
                className="portfolioLink"
                onClick={() =>
                  ui({ dialog: { kind: 'version', project: p.id, node: m.id } })
                }
              >
                {m.title}
              </button>
              <p>{v?.materials || m.deliverable || '尚未列出交付材料'}</p>
              <button
                className="link blue"
                onClick={() =>
                  ui({ dialog: { kind: 'version', project: p.id, node: m.id } })
                }
              >
                {v
                  ? v.label +
                    ' · 共 ' +
                    m.versions?.length +
                    ' 版' +
                    (v.final ? ' · 定稿' : '')
                  : '登记版本'}{' '}
                →
              </button>
            </div>
          )
        })}
      </section>
    </>
  )
}
