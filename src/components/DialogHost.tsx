import { useRef, useEffect, useState, useMemo } from 'react'
import { useWorkspace, useUI, ui, update, notify } from '../store/workspace'
import { active } from '../domain/selectors'
import { Icon } from './Icon'
import { ProjectEditor } from '../features/work/ProjectEditor'
import {
  CreateMenu,
  DeleteProjectDialog,
  MilestoneEditor,
} from '../features/work/ProjectActions'
import { TaskEditor, NoteEditor } from './Editors'
import { FocusControls } from '../features/studio/FloorPlan'
import { reportText } from '../features/reports/reports'
import type { Dialog } from '../domain/model'
function ReportEditor({
  initial,
}: {
  initial: Extract<Dialog, { kind: 'report' }>
}) {
  const w = useWorkspace((s) => s.data),
    [type, setType] = useState(initial.type),
    [privateView, setPrivate] = useState(false),
    [project, setProject] = useState(initial.project || active(w)[0]?.id || ''),
    [size, setSize] = useState(48),
    r = useMemo(
      () => reportText(w, type, privateView, project),
      [w, type, privateView, project],
    )
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setSize(r.body.length)
      return
    }
    setSize(48)
    let n = 48
    const id = setInterval(() => {
      n += 48
      setSize(n)
      if (n >= r.body.length) clearInterval(id)
    }, 16)
    return () => clearInterval(id)
  }, [r.body])
  async function copy(prompt: boolean) {
    try {
      await navigator.clipboard.writeText(
        (prompt
          ? '请保留如下记录中的项目进度、风险和下一步，整理为' +
            (privateView ? '个人复盘' : '工作报告') +
            '，使用 Markdown。\n\n'
          : '') + r.body,
      )
      notify('已复制')
    } catch {
      notify('浏览器未允许剪贴板，可选中预览文字复制')
    }
  }
  return (
    <>
      <div className="seg">
        {(['daily', 'weekly', 'stage'] as const).map((k, i) => (
          <button
            disabled={k === 'stage' && !active(w).length}
            key={k}
            className={type === k ? 'selected' : ''}
            onClick={() => setType(k)}
          >
            {['日报', '周报', '阶段汇报'][i]}
          </button>
        ))}
      </div>
      {type === 'stage' && (
        <label>
          报告项目
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            {active(w).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="seg audiences">
        {[false, true].map((k) => (
          <button
            className={privateView === k ? 'selected' : ''}
            key={String(k)}
            onClick={() => setPrivate(k)}
          >
            {k ? '个人 · 含学习生活' : '发领导 · 纯工作'}
          </button>
        ))}
      </div>
      <pre className="report">{r.body.slice(0, size)}</pre>
      <p className="help">本地模板预览，可复制提示词给 AI 助手润色。</p>
      <div className="actions">
        <button onClick={() => copy(true)}>复制提示词</button>
        <button onClick={() => copy(false)}>复制 Markdown</button>
        <button
          className="primary"
          onClick={() => {
            update((w) => ({
              ...w,
              reports: { ...w.reports, [r.title]: r.body },
            }))
            ui({ dialog: null })
            notify('报告已存入档案')
          }}
        >
          存入档案
        </button>
      </div>
    </>
  )
}
export function DialogHost() {
  const modal = useUI((s) => s.dialog),
    ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!modal || !el) return
    el.showModal()
    return () => el.close()
  }, [modal])
  if (!modal) return null
  const title =
    modal.kind === 'project'
      ? modal.id
        ? '编辑项目'
        : '新建项目'
      : modal.kind === 'task'
        ? modal.id
          ? '编辑任务'
          : modal.itemType === 'bug'
            ? '登记缺陷'
            : modal.itemType === 'requirement'
              ? '新建需求'
              : '新建任务'
        : {
            report: 'AI 报告',
            note: '新笔记',
            focus: '专注计时',
            create: '新建',
            deleteProject: '删除项目',
            milestone:
              modal.kind === 'milestone' && modal.id
                ? '编辑验收节点'
                : '新建验收节点',
          }[modal.kind]
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="dialogTitle"
      onCancel={(e) => {
        e.preventDefault()
        ui({ dialog: null })
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const r = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          ui({ dialog: null })
      }}
    >
      <div className="dialogHead">
        <h2 id="dialogTitle">{title}</h2>
        <button aria-label="关闭弹窗" onClick={() => ui({ dialog: null })}>
          <Icon name="close" />
        </button>
      </div>
      <div className="dialogBody">
        {modal.kind === 'create' ? (
          <CreateMenu />
        ) : modal.kind === 'milestone' ? (
          <MilestoneEditor {...modal} />
        ) : modal.kind === 'deleteProject' ? (
          <DeleteProjectDialog id={modal.id} />
        ) : modal.kind === 'task' ? (
          <TaskEditor {...modal} />
        ) : modal.kind === 'project' ? (
          <ProjectEditor {...modal} />
        ) : modal.kind === 'note' ? (
          <NoteEditor topic={modal.topic} />
        ) : modal.kind === 'report' ? (
          <ReportEditor initial={modal} />
        ) : (
          <FocusControls />
        )}
      </div>
      <DialogToast />
    </dialog>
  )
}
function DialogToast() {
  const msg = useUI((s) => s.toast)
  return msg ? (
    <div className="dialogToast" role="status">
      {msg}
    </div>
  ) : null
}
