import { Pocket, CloseDay } from '../features/worklog/DayDesk'
import { AssistantInbox } from '../features/worklog/AssistantInbox'
import { ExtraWork, HandoffEditor } from '../features/worklog/Continuity'
import { WorkCapture } from '../features/worklog/WorkCapture'
import { Feedback } from '../features/feedback/Feedback'
import { InsightEditor } from '../features/notes/Insights'
import { ExperienceEditor } from '../features/work/Experience'
import { WaitingList } from '../features/work/Waiting'
import { Planner } from '../features/agenda/Planner'
import { Capture } from '../features/agenda/Capture'
import { GoalEditor } from '../features/agenda/GoalEditor'
import { CloseStage } from '../features/work/ProjectTree'
import { Versions } from '../features/work/Versions'
import { ScheduleTask } from '../features/agenda/ScheduleTask'
import { StageSchedule } from '../features/work/StageSchedule'
import { useRef, useEffect, useState, useMemo } from 'react'
import { useWorkspace, useUI, ui } from '../store/workspace'
import { ReportDraft, type ReportGuard } from '../features/ai/ReportDraft'
import { WorkAction } from '../features/ai/WorkAction'
import { active } from '../domain/selectors'
import { Icon } from './Icon'
import { QuickSearch } from './QuickSearch'
import { TopicEditor, StudyDialog } from '../features/study/StudyEditors'
import { VaultEditor } from '../features/study/Vault'
import { ProjectEditor } from '../features/work/ProjectEditor'
import {
  CreateMenu,
  DeleteProjectDialog,
  MilestoneEditor,
} from '../features/work/ProjectActions'
import { TaskEditor, NoteEditor } from './Editors'
import { DeleteTaskButton } from './TaskActions'
import { FocusControls } from '../features/studio/FloorPlan'
import { dateKey } from '../domain/dates'
import { reportText } from '../features/reports/reports'
import type { Dialog } from '../domain/model'
function ReportEditor({
  initial,
  guard,
}: {
  guard: ReportGuard
  initial: Extract<Dialog, { kind: 'report' }>
}) {
  const [forDay] = useState(() => dateKey())
  const w = useWorkspace((s) => s.data),
    [type, setType] = useState(initial.type),
    [privateView, setPrivate] = useState(false),
    [project, setProject] = useState(initial.project || active(w)[0]?.id || ''),
    r = useMemo(
      () => reportText(w, type, privateView, project, false, forDay),
      [w, type, privateView, project, forDay],
    )
  function change(go: () => void) {
    if (guard.current) guard.current(go)
    else go()
  }
  const [earlier] = useState(() =>
    initial.resume ? w.reportDrafts?.[initial.resume] : undefined,
  )
  if (initial.resume) {
    if (earlier)
      return <HistoricalDraft guard={guard} id={initial.resume} {...earlier} />
    return <p>这份草稿已归档或已移除。</p>
  }
  const draftId = type === 'stage' ? r.title + ' / ' + project : r.title
  return (
    <>
      <div className="seg">
        {(['daily', 'weekly', 'stage'] as const).map((k, i) => (
          <button
            disabled={k === 'stage' && !active(w).length}
            key={k}
            className={type === k ? 'selected' : ''}
            onClick={() => k !== type && change(() => setType(k))}
          >
            {['日报', '周报', '阶段汇报'][i]}
          </button>
        ))}
      </div>
      {type === 'stage' && (
        <label>
          报告项目
          <select
            value={project}
            onChange={(e) => {
              const value = e.target.value
              change(() => setProject(value))
            }}
          >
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
            onClick={() => k !== privateView && change(() => setPrivate(k))}
          >
            {k ? '个人 · 含学习生活' : '发领导 · 纯工作'}
          </button>
        ))}
      </div>
      <ReportDraft
        key={draftId}
        guard={guard}
        draftId={draftId}
        project={type === 'stage' ? project : undefined}
        {...r}
      />
      {type !== 'stage' && (
        <details className="planAppendix">
          <summary>查看完整计划 · 不写入正文，不发送给模型</summary>
          <pre>
            {reportText(w, type, privateView, project, true, forDay).body}
          </pre>
        </details>
      )}
    </>
  )
}
function HistoricalDraft({
  id,
  guard,
  title,
  body,
}: {
  id: string
  guard: ReportGuard
  title: string
  body: string
}) {
  return (
    <ReportDraft
      key={id}
      guard={guard}
      draftId={id}
      history
      title={title}
      body={body}
    />
  )
}
function SavedReport({ name }: { name: string }) {
  const text = useWorkspace((s) => s.data.reports[name])
  return (
    <section className="archiveItem">
      <h3>{name}</h3>
      <pre>{text || '报告已移除'}</pre>
    </section>
  )
}
export function DialogHost() {
  const reportGuard = useRef<((go: () => void) => void) | null>(null)
  const modal = useUI((s) => s.dialog),
    ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!modal || !el) return
    el.showModal()
    if (modal.kind === 'task') {
      // Keep keyboard focus off the destructive button when opening existing tasks.
      if (modal.enterWaiting)
        el.querySelector<HTMLElement>('.waitFields')?.scrollIntoView({
          block: 'center',
        })
      const isPhone = window.matchMedia('(max-width:760px)').matches
      const field = isPhone
        ? '#dialogTitle'
        : modal.enterWaiting
          ? '[name=waitContact]'
          : '[name=title]'
      el.querySelector<HTMLElement>(field)?.focus({ preventScroll: true })
    }
    if (modal.kind === 'search')
      el.querySelector<HTMLInputElement>('[role=combobox]')?.focus()
    const protect = (event: BeforeUnloadEvent) => {
      if (!el.querySelector('[data-unsaved="true"]')) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => {
      window.removeEventListener('beforeunload', protect)
      el.close()
    }
  }, [modal])
  if (!modal) return null
  function dismiss() {
    if (reportGuard.current) {
      reportGuard.current(() => ui({ dialog: null }))
      return
    }
    if (
      ref.current?.querySelector('form[data-unsaved="true"]') &&
      !confirm('还有尚未保存的内容。确定放弃这些修改吗？')
    )
      return
    ui({ dialog: null })
  }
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
            goal: modal.kind === 'goal' && modal.id ? '编辑目标' : '新建目标',
            workCapture: '今日工作记录',
            extraWork: '补记工作',
            inbox: '临时收件箱',
            wrapUp: '今天收工',
            returnPoint: '记下工作现场',
            assistantInbox: '助手建议',
            capture: 'AI 安排',
            planner: '智能规划',
            waiting: '等待跟进',
            feedback: '反馈与进度',
            experience: '项目复盘与简历素材',
            insight:
              modal.kind === 'insight' && modal.review
                ? '回想与复习'
                : '随手记',
            search: '快速查找',
            topic: modal.kind === 'topic' && modal.id ? '编辑课题' : '新建课题',
            studyPlan: '学习计划',
            binding: '绑定 Obsidian 笔记',
            vault: 'Obsidian 仓库',
            stagePlan: '阶段排期',
            version: '交付版本',
            scheduleTask: '安排时间',
            handover: '阶段收尾',
            savedReport: '归档报告',
            report: 'AI 报告',
            note: '新笔记',
            focus: '专注计时',
            create: '新建',
            complete: '完成任务',
            deleteProject: '删除项目',
            milestone:
              modal.kind === 'milestone' && modal.id
                ? '编辑验收节点'
                : '新建验收节点',
          }[modal.kind]
  return (
    <dialog
      ref={ref}
      className={
        'modal ' +
        (modal.kind === 'wrapUp'
          ? 'wrapModal'
          : modal.kind === 'workCapture'
            ? 'workCaptureModal'
            : modal.kind === 'feedback'
              ? 'feedbackModal'
              : modal.kind === 'search'
                ? 'searchModal'
                : modal.kind === 'planner'
                  ? 'plannerModal'
                  : modal.kind === 'capture'
                    ? 'captureModal'
                    : '')
      }
      aria-labelledby="dialogTitle"
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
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
          dismiss()
      }}
    >
      <div className="dialogHead">
        <h2 id="dialogTitle" tabIndex={-1}>
          {title}
        </h2>
        {modal.kind === 'task' && modal.id && (
          <DeleteTaskButton id={modal.id} />
        )}
        <button aria-label="关闭弹窗" onClick={dismiss}>
          <Icon name="close" />
        </button>
      </div>
      <div className="dialogBody">
        {modal.kind === 'inbox' ? (
          <Pocket />
        ) : modal.kind === 'wrapUp' ? (
          <CloseDay />
        ) : modal.kind === 'extraWork' ? (
          <ExtraWork {...modal} />
        ) : modal.kind === 'returnPoint' ? (
          <HandoffEditor {...modal} />
        ) : modal.kind === 'assistantInbox' ? (
          <AssistantInbox />
        ) : modal.kind === 'workCapture' ? (
          <WorkCapture incoming={modal.incoming} target={modal.target} />
        ) : modal.kind === 'feedback' ? (
          <Feedback />
        ) : modal.kind === 'insight' ? (
          <InsightEditor key={modal.id || 'create'} {...modal} />
        ) : modal.kind === 'experience' ? (
          <ExperienceEditor id={modal.id} />
        ) : modal.kind === 'waiting' ? (
          <WaitingList project={modal.project} />
        ) : modal.kind === 'planner' ? (
          <Planner {...modal} />
        ) : modal.kind === 'goal' ? (
          <GoalEditor {...modal} />
        ) : modal.kind === 'capture' ? (
          <Capture modal />
        ) : modal.kind === 'search' ? (
          <QuickSearch />
        ) : modal.kind === 'topic' ? (
          <TopicEditor id={modal.id} />
        ) : modal.kind === 'studyPlan' || modal.kind === 'binding' ? (
          <StudyDialog {...modal} />
        ) : modal.kind === 'vault' ? (
          <VaultEditor />
        ) : modal.kind === 'create' ? (
          <CreateMenu />
        ) : modal.kind === 'scheduleTask' ? (
          <ScheduleTask task={modal.task} day={modal.day} />
        ) : modal.kind === 'version' ? (
          <Versions
            project={modal.project}
            node={modal.node}
            version={modal.version}
          />
        ) : modal.kind === 'handover' ? (
          <CloseStage project={modal.project} />
        ) : modal.kind === 'stagePlan' ? (
          <StageSchedule key={modal.projectId + modal.stageId} {...modal} />
        ) : modal.kind === 'milestone' ? (
          <MilestoneEditor {...modal} />
        ) : modal.kind === 'deleteProject' ? (
          <DeleteProjectDialog id={modal.id} />
        ) : modal.kind === 'task' ? (
          <TaskEditor key={modal.id || 'create'} {...modal} />
        ) : modal.kind === 'project' ? (
          <ProjectEditor {...modal} />
        ) : modal.kind === 'note' ? (
          <NoteEditor topic={modal.topic} />
        ) : modal.kind === 'savedReport' ? (
          <SavedReport name={modal.id} />
        ) : modal.kind === 'report' ? (
          <ReportEditor guard={reportGuard} initial={modal} />
        ) : modal.kind === 'complete' ? (
          <WorkAction {...modal} initialOpen />
        ) : (
          <>
            <FocusControls />
            <WorkAction focus initialOpen={modal.ai} prompt={modal.prompt} />
          </>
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
