import { DependencyChoice } from '../features/work/Dependencies'
import { dependencyIssue, reconcile, canComplete } from '../domain/dependencies'
import {
  SplitDraft,
  StepLinks,
  type StepChoice,
} from '../features/worklog/WorkModel'
import { splitSteps } from '../domain/steps'
import { withOperation } from '../domain/operations'
import { newRef } from '../domain/continuity'
import { amend } from '../domain/day'
import { skipOccurrence } from '../domain/taskList'
import { nextOccurrence } from '../domain/recurrence'
import { confirmWrite } from '../store/workspace'
import { workMarks } from '../domain/workCapture'
import { TitleInput } from './TitleInput'
import { splitHeading } from '../domain/heading'
import { WaitingFields } from '../features/work/Waiting'
import { referringNotes, templates, type Template } from '../domain/knowledge'
import { waitingFor } from '../domain/waiting'
import { same } from '../domain/cloud'
import type { Waiting } from '../domain/model'
import { taskClashes } from '../domain/planner'
import { repeats, type Repeat } from '../domain/model'
import { replaceTask } from '../domain/taskList'
import { minutesFor } from '../domain/focus'
import { duration } from '../domain/dates'
import { useMemo, useState, type FormEvent } from 'react'
import { useWorkspace, ui, update, notify } from '../store/workspace'
import { projectStages } from '../domain/workflow'
import { active } from '../domain/selectors'
import {
  itemTypes,
  type ItemType,
  statusLabels,
  priorityLabels,
  type Status,
  type Priority,
  type Area,
  type Task,
} from '../domain/model'
import { dateKey } from '../domain/dates'
import { openNote } from '../features/notes/NotesPage'
import { Prompt } from '../features/ai/Prompt'
import { taskDraft } from '../features/ai/drafts'
const value = (f: FormData, key: string) => String(f.get(key) || '').trim()
function Actions() {
  return (
    <div className="actions">
      <button className="primary" type="submit">
        保存
      </button>
      <button type="button" onClick={() => ui({ dialog: null })}>
        取消
      </button>
    </div>
  )
}
export function TaskEditor({
  quick,
  practice: initialPractice,
  ai,
  enterWaiting,
  split,
  insightId,
  fromInbox,
  id,
  source,
  due: initialDue,
  title: suggestedTitle,
  description: suggestedDescription,
  milestoneId,
  stageId,
  itemType,
}: {
  quick?: boolean
  practice?: Task['practice']
  ai?: boolean
  split?: boolean
  enterWaiting?: boolean
  insightId?: string
  fromInbox?: { id: string; expected: import('../domain/inbox').Thought }
  id?: string
  source?: string
  milestoneId?: string
  due?: string
  title?: string
  description?: string
  stageId?: string
  itemType?: ItemType
}) {
  const w = useWorkspace((s) => s.data),
    t = w.tasks.find((t) => t.id === id),
    ps = active(w)
  const archived = w.projects.find((p) => p.id === t?.source && p.archived)
  const [details, setDetails] = useState(!quick || !!id)
  const [original] = useState(t)
  const practice = t?.practice || initialPractice
  const [onlyThis, changeScope] = useState(true)
  const following =
    t?.followingId && w.tasks.find((x) => x.id === t.followingId)
  const future = t && !t.done && t.repeat ? nextOccurrence(t, dateKey()) : ''
  const [insight] = useState(() => w.insights?.find((i) => i.id === insightId))
  const [deps, reviseDeps] = useState<string[]>(t?.dependsOn || [])
  const [state, setState] = useState<Status | 'done'>(
    enterWaiting
      ? 'waiting'
      : t?.done
        ? 'done'
        : t?.dependencyHold || t?.status || 'todo',
  )
  const [waiting, setWaiting] = useState<Waiting>({
    contact: t?.waiting?.contact || '',
    material: t?.waiting?.material || '',
    followUp:
      t && !t.done && t.status === 'waiting' ? t.waiting?.followUp : undefined,
  })
  const [selectedSource, setSource] = useState(t?.source || source || 'work')
  const [kind, setKind] = useState<ItemType>(t?.itemType || itemType || 'task')
  const [title, setTitle] = useState(t?.title || suggestedTitle || '')
  const titleLimit = Math.max(100, original?.title.length || 0)
  const overLimit = title.trim().length > titleLimit
  const [description, setDescription] = useState(
    t?.description || suggestedDescription || '',
  )
  const [priority, setPriority] = useState<Priority>(t?.priority || 'medium')
  const [estimate, setEstimate] = useState(t?.estimateMinutes?.toString() || '')
  const [reminder, setReminder] = useState(t?.time || '')
  const [frequency, setFrequency] = useState(t?.repeat || '')
  const [steps, pickSteps] = useState<StepChoice[]>([])
  const [plan, planFor] = useState(t?.plannedFor || '')
  const [due, setDue] = useState(t ? t.due : initialDue || dateKey())
  const conflicts = useMemo(
    () => taskClashes(w, due, reminder, Number(estimate) || 30, id),
    [w, due, reminder, estimate, id],
  )
  const project = w.projects.find((p) => p.id === selectedSource)
  const stages = project ? projectStages(project) : []
  if (id && !t) return <p>这项任务已被删除，请关闭窗口后刷新列表。</p>
  if (archived) return <p>项目已归档，请先在项目管理中恢复项目再修改任务。</p>
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (
      id &&
      !same(
        original,
        useWorkspace.getState().data.tasks.find((item) => item.id === id),
      )
    )
      return notify('任务已在其他窗口更改，请关闭后核对最新版')
    const f = new FormData(e.currentTarget),
      title = value(f, 'title'),
      src = value(f, 'source'),
      st = value(f, 'status')
    if (!title || overLimit) return
    const area: Area =
      src === 'life'
        ? 'life'
        : src === 'study' || w.topics.some((p) => p.id === src)
          ? 'study'
          : 'work'
    const repeat = t?.followingId ? '' : (value(f, 'repeat') as Repeat | '')
    if (
      repeat &&
      t &&
      (t.vaultCheck ||
        Object.values(w.knowledge || {}).some((n) =>
          n.checks?.some((x) => x.task === t.id),
        ))
    )
      return notify('请先解除笔记待办联动，再设为重复。')
    const keepSchedule = t?.repeat && repeat === t.repeat && onlyThis
    if (t?.repeat && !repeat && !confirm('停止后续重复？已完成的记录会保留。'))
      return
    const time = value(f, 'time')
    if ((repeat || time) && !due) return notify('请先选择到期日期')
    if (repeat && st === 'done' && (!t || t.done))
      return notify('重复任务需要从未完成状态开始')
    if (
      repeat === 'weekdays' &&
      [0, 6].includes(new Date(due + 'T12:00:00').getDay())
    )
      return notify('工作日重复请从周一到周五开始')
    if (
      fromInbox &&
      !same(
        useWorkspace.getState().data.inbox?.[fromInbox.id],
        fromInbox.expected,
      )
    )
      return notify('收件已在别处修改或移除，请关闭后核对。')
    const task: Task = {
      vaultCheck: t?.vaultCheck,
      dependsOn: deps.length ? deps : undefined,
      plannedEnd:
        plan && value(f, 'plannedTime')
          ? value(f, 'plannedEnd') || undefined
          : undefined,
      parentId: t?.source === src ? t.parentId : undefined,
      plannedFor: plan || undefined,
      plannedTime: plan ? value(f, 'plannedTime') || undefined : undefined,
      scheduleHistory: t?.scheduleHistory,
      practice: practice
        ? { ...practice, result: value(f, 'practiceResult') || undefined }
        : undefined,
      mutedInFamily:
        (t?.mutedInFamily && area === 'life' && !f.has('personalSchedule')) ||
        undefined,
      followingId: t?.followingId,
      skippedDates: t?.skippedDates,
      scheduledDue: keepSchedule
        ? (t.scheduledDue || t.due) !== due
          ? t.scheduledDue || t.due
          : undefined
        : undefined,
      waiting:
        st === 'waiting'
          ? {
              contact: waiting.contact.trim(),
              material: waiting.material.trim(),
              followUp: waiting.followUp,
            }
          : t?.waiting,
      goalId: value(f, 'goal') || undefined,
      estimateMinutes: estimate ? Number(estimate) : undefined,
      repeat: repeat || undefined,
      time: time || undefined,
      anchorDay:
        repeat === 'monthly' &&
        (keepSchedule || (t?.due === due && !t.scheduledDue))
          ? t?.anchorDay
          : undefined,
      id: t?.id || crypto.randomUUID(),
      title,
      milestoneId: project?.milestones?.find(
        (m) => m.id === value(f, 'milestone'),
      )?.id,
      itemType: kind,
      description: value(f, 'description'),
      workLog: t?.workLog,
      workStamps: t?.workStamps,
      source: src,
      stageId: project ? value(f, 'stage') || undefined : undefined,
      area,
      done: st === 'done',
      completedOn: st === 'done' ? t?.completedOn || dateKey() : undefined,
      status: st === 'done' ? t?.status || 'todo' : (st as Status),
      priority: value(f, 'priority') as Priority,
      due: value(f, 'due'),
    }
    if (
      task.plannedEnd &&
      task.plannedTime &&
      task.plannedEnd <= task.plannedTime
    )
      return notify('计划结束时间应晚于开始时间')
    if (deps.length && task.done && !canComplete(w, task))
      return notify('还有前置工作未完成。')
    if (!canComplete(w, task) && task.status === 'doing' && !t?.dependencyHold)
      return notify('请先将状态改为待处理，前置完成后再开始。')
    const problem = dependencyIssue([
      ...w.tasks.filter((x) => x.id !== task.id),
      task,
    ])
    if (problem) return notify(problem)
    const ending =
      w.timer.taskId === id &&
      id &&
      (task.done || st === 'waiting' || t?.source !== src) &&
      ['running', 'paused'].includes(w.timer.phase)
    if (
      insightId &&
      (!insight ||
        !same(
          insight,
          useWorkspace
            .getState()
            .data.insights?.find((i) => i.id === insightId),
        ))
    )
      return notify('随手记已变化，请重新打开')
    if (insight?.projectId && insight.projectId !== task.source)
      return notify('请保留原项目，或先修改随手记的项目关联')
    const added = steps
      .filter((x) => x.selected)
      .map(({ title, minutes }) => ({ title, minutes }))
    const ref = newRef()
    if (
      added.length &&
      (!t ||
        t.source !== task.source ||
        task.repeat ||
        task.done ||
        task.status === 'waiting')
    )
      return notify('添加步骤时请保留原项目、单次任务和可执行状态。')
    try {
      update((w) => {
        const draft = id
          ? replaceTask(w, task, Date.now())
          : {
              ...(fromInbox ? amend(w, fromInbox.id, fromInbox.expected) : w),
              tasks: [...w.tasks, task],
              insights: insight
                ? w.insights?.map((i) =>
                    i.id === insightId
                      ? { ...i, projectId: project?.id, taskId: task.id }
                      : i,
                  )
                : w.insights,
            }
        const original = reconcile(draft)
        if (!added.length) return original
        const current = original.tasks.find((x) => x.id === task.id)!
        const children = splitSteps(original, current, added, ref)
        return withOperation(
          original,
          { ...original, tasks: [...original.tasks, ...children] },
          'model',
          ref,
          '拆分工作 · ' + task.title,
          Date.now(),
        )
      })
    } catch (err) {
      return notify(err instanceof Error ? err.message : '请核对步骤。')
    }
    ui({ dialog: null })
    void confirmWrite(
      (w) =>
        (!added.length || !!w.operations?.[ref]) &&
        (!fromInbox || !w.inbox?.[fromInbox.id]) &&
        w.tasks.some(
          (x) =>
            x.id === task.id &&
            x.title === task.title &&
            x.due === task.due &&
            x.done === task.done,
        ),
    ).then(
      () => notify(ending ? '任务已保存，本轮专注已结束' : '任务已保存'),
      (e: Error) => notify(e.message),
    )
  }
  return (
    <form
      onSubmit={submit}
      className={quick ? 'quickTask' : ''}
      data-unsaved={!!(quick && title.trim()) || steps.some((x) => x.selected)}
    >
      {quick && (
        <div className="quickDue">
          <label>
            日期
            <input
              name="due"
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
            />
          </label>
        </div>
      )}
      {t && <StepLinks task={t} />}
      {t &&
        t.area === 'work' &&
        !t.done &&
        !t.repeat &&
        t.status !== 'waiting' && (
          <SplitDraft
            task={t}
            choices={steps}
            edit={pickSteps}
            expanded={split}
          />
        )}
      {!!t?.workLog?.length && (
        <details className="workHistory">
          <summary>工作记录 · {t.workLog.length} 条</summary>
          {t.workLog
            .slice()
            .reverse()
            .map((log) => (
              <p key={log.refs.join('-')}>
                <small>
                  {log.day} · {workMarks[log.mark]}
                  {t.workStamps?.[log.refs[0]]?.origin === 'manual' &&
                    ' · 补记'}
                  {t.workStamps?.[log.refs[0]]?.minutes
                    ? ' · ' + t.workStamps[log.refs[0]].minutes + ' 分钟'
                    : ''}
                </small>
                {log.text}
              </p>
            ))}
        </details>
      )}
      {insight && <p className="help">保存时会关联原随手记，保留复习安排。</p>}
      {t &&
        w.insights
          ?.filter((i) => i.taskId === t.id)
          .map((i) => (
            <button
              type="button"
              className="link"
              key={i.id}
              onClick={() => ui({ dialog: { kind: 'insight', id: i.id } })}
            >
              随手记 · {i.text.slice(0, 30)}
            </button>
          ))}
      {t && (
        <p className="help">
          本周任务专注{' '}
          {duration(minutesFor(w, t.source, true, Date.now(), t.id))}
        </p>
      )}
      {t && (
        <div className="linkedItems">
          {referringNotes(w, t.source, t.id).map((name) => (
            <button type="button" key={name} onClick={() => openNote(name)}>
              {name}
            </button>
          ))}
        </div>
      )}
      {!id && details && (
        <Prompt
          key={selectedSource}
          label="AI 起草任务"
          initialOpen={ai}
          scope="指令、日期、所选来源及事项类型"
          placeholder="例如：周五前完成登录模块的回归测试，列出检查步骤"
          instruction="把指令整理成一个可执行任务，只返回 JSON，字段 title、description、itemType（task/bid/requirement/test/bug/fix）、priority（high/medium/low）、due（YYYY-MM-DD 或空字符串）、time（HH:mm 或空字符串）和 repeat（daily/weekly/monthly/weekdays 或空字符串）。重复任务填写首次日期。明确等待他人时额外返回 waiting=true、contact（对象）、material（材料）、followUp（YYYY-MM-DD 或空字符串），跟进日期和截止日期独立，未知留空。不要编造已完成的工作。"
          context={{
            today: dateKey(),
            source:
              project?.name ||
              w.topics.find((topic) => topic.id === selectedSource)?.name ||
              selectedSource,
            itemType: kind,
          }}
          accept={(text) => {
            const draft = taskDraft(text)
            setTitle(draft.title)
            setDescription(draft.description)
            setKind(draft.itemType)
            setPriority(draft.priority)
            setDue(draft.due)
            setReminder(draft.time)
            setFrequency(draft.repeat)
            if (draft.waiting) {
              setWaiting(draft.waiting)
              setState('waiting')
            }
            notify('任务草稿已填入，可调整后保存')
          }}
        />
      )}
      <label>
        <span className="titleCaption">
          {itemTypes[kind]}名称
          <small aria-hidden="true" className={overLimit ? 'red' : ''}>
            {title.trim().length} / {titleLimit}
          </small>
        </span>
        <TitleInput
          name="title"
          required
          value={title}
          limit={titleLimit}
          change={setTitle}
          autoFocus={!enterWaiting}
          placeholder="用一句话写下要完成的事"
        />
      </label>
      {overLimit && (
        <div className="titleOverflow" role="alert">
          <span>
            名称超过 {titleLimit} 字。可以保留开头，把后面的内容放进事项说明。
          </span>
          <button
            type="button"
            onClick={() => {
              const { title: short, extra } = splitHeading(title, titleLimit)
              const detail = [extra, description].filter(Boolean).join('\n')
              if (detail.length > 2500)
                return notify('事项说明超过 2500 字，请先精简内容')
              setTitle(short)
              setDescription(detail)
              notify('已移到事项说明，请核对后保存')
            }}
          >
            将后文移到说明
          </button>
        </div>
      )}
      <label>
        所属项目 / 来源
        <select
          name="source"
          value={selectedSource}
          onChange={(e) => setSource(e.target.value)}
        >
          {[
            { id: 'work', name: '工作杂活' },
            { id: 'study', name: '其他学习' },
            { id: 'life', name: '生活' },
            ...ps,
            ...(archived ? [archived] : []),
            ...w.topics,
          ].map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {quick && (
        <button
          type="button"
          className="quickOptions"
          aria-expanded={details || overLimit}
          onClick={() => setDetails(!details)}
        >
          {details ? '收起选项' : '时间、优先级与更多选项'}{' '}
          <span>{details ? '−' : '＋'}</span>
        </button>
      )}
      <div className="taskExtras" hidden={!details && !overLimit}>
        <label>
          事项类型
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ItemType)}
          >
            {Object.entries(itemTypes).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {project && (
          <label>
            所属阶段
            <select
              key={project.id}
              name="stage"
              defaultValue={
                t?.source === project.id
                  ? t.stageId || ''
                  : (source === project.id ? stageId : undefined) ||
                    stages[project.stage].id
              }
            >
              <option value="">项目通用</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!!project?.milestones?.length && (
          <label>
            关联验收节点
            <select
              key={project.id}
              name="milestone"
              defaultValue={(id ? t?.milestoneId : milestoneId) || ''}
            >
              <option value="">不关联</option>
              {project.milestones.map((m) => (
                <option value={m.id} key={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="two">
          <label>
            优先级
            <select
              name="priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
            >
              {Object.entries(priorityLabels).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          {!quick && (
            <label>
              到期日期
              <input
                name="due"
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>
          )}
        </div>
        <div className="two">
          <label>
            计划哪天做
            <input
              type="date"
              name="plannedFor"
              value={plan}
              onChange={(e) => planFor(e.target.value)}
            />
          </label>
          <label>
            计划开始时间
            <input
              type="time"
              disabled={!plan}
              name="plannedTime"
              defaultValue={t?.plannedTime}
            />
          </label>
        </div>
        {plan && (
          <label>
            计划结束时间（可选）
            <input type="time" name="plannedEnd" defaultValue={t?.plannedEnd} />
          </label>
        )}
        {plan && (
          <p className={due && plan > due ? 'red' : 'help'}>
            {due && plan > due
              ? '计划已晚于截止日，请核对交付安排。'
              : '调整执行计划会保留原截止日和到期提醒。'}
          </p>
        )}
        <div className="two">
          <label>
            关联目标
            <select name="goal" defaultValue={t?.goalId || ''}>
              <option value="">不关联</option>
              {w.goals?.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            预计用时（分钟）
            <input
              type="number"
              value={estimate}
              onChange={(e) => setEstimate(e.target.value)}
              min={5}
              max={720}
              placeholder="默认按 30 分钟排期"
            />
          </label>
        </div>
        <div className="two">
          <label>
            提醒时间
            <input
              type="time"
              name="time"
              value={reminder}
              onChange={(e) => setReminder(e.target.value)}
            />
          </label>
          <label>
            重复
            <select
              name="repeat"
              disabled={!!t?.followingId}
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
            >
              <option value="">不重复</option>
              {Object.entries(repeats).map(([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="help">
          {window.tickroom
            ? '到期当天提醒，可在设置中启用后台通知。'
            : '到期当天在工作台内提醒。'}
          完成后生成下一次，跳过已错过的日期。工作日指周一至周五。
        </p>
        {t?.mutedInFamily && (
          <label className="plannerCheck">
            <input type="checkbox" name="personalSchedule" />
            恢复个人日程与提醒 · 这项家务已复制到家庭
          </label>
        )}
        {t?.followingId && (
          <p className="help">
            本次已有后续安排。重新完成不会再次排期。
            {following
              ? '下一次 ' +
                following.due +
                (following.done ? ' · 已完成' : ' · 未完成')
              : '后续记录已移除。'}
          </p>
        )}
        {t?.repeat &&
          frequency === t.repeat &&
          (t.due !== due || t.scheduledDue) && (
            <label className="plannerCheck">
              <input
                type="checkbox"
                checked={onlyThis}
                onChange={(e) => changeScope(e.target.checked)}
              />
              只调整本次日期，后续沿用 {t.scheduledDue || t.due} 的重复规则
            </label>
          )}
        {t && future && frequency === t.repeat && (
          <div className="actions">
            <button
              type="button"
              onClick={() => {
                if (
                  !confirm(
                    '跳过本次，移至 ' +
                      future +
                      '？本次不计为完成，未保存的编辑会放弃。',
                  )
                )
                  return
                const current = useWorkspace.getState().data
                if (
                  !same(
                    original,
                    current.tasks.find((x) => x.id === t.id),
                  )
                )
                  return notify('任务有变动，请重新打开')
                const next = skipOccurrence(current, t)
                if (next === current)
                  return notify('请先结束专注并核对最新排期')
                update(() => next)
                ui({ dialog: null })
                void confirmWrite((w) =>
                  w.tasks.some((x) => x.id === t.id && x.due === future),
                ).then(
                  () => notify('下次已排到 ' + future),
                  (e: Error) => notify(e.message),
                )
              }}
            >
              跳过本次 · {future}
            </button>
          </div>
        )}
        {!!t?.skippedDates?.length && (
          <small>近期跳过 · {t.skippedDates.join('、')}</small>
        )}
        {conflicts.length > 0 && (
          <p role="status" className="plannerAlert">
            提醒时段与「{conflicts.slice(0, 3).join('」「')}
            」重叠，可修改时间或保留安排。
          </p>
        )}
        <label>
          执行状态
          <select
            name="status"
            value={state}
            autoFocus={enterWaiting}
            onChange={(e) => setState(e.target.value as Status | 'done')}
          >
            {Object.entries({ ...statusLabels, done: '已完成' }).map(
              ([v, n]) => (
                <option key={v} value={v}>
                  {n}
                </option>
              ),
            )}
          </select>
        </label>
        {(project || selectedSource === 'work' || deps.length > 0) &&
          (!frequency || deps.length > 0) && (
            <DependencyChoice current={t} selected={deps} set={reviseDeps} />
          )}
        {state === 'waiting' ? (
          <>
            <WaitingFields value={waiting} change={setWaiting} due={due} />
            {t?.status === 'waiting' && !t.done && (
              <button
                type="button"
                className="link blue"
                onClick={() => setState('doing')}
              >
                收到材料，转为进行中
              </button>
            )}
            {t &&
              w.timer.taskId === t.id &&
              ['running', 'paused'].includes(w.timer.phase) && (
                <p className="help">
                  保存为等待时会结束当前专注，已用时间保留。
                </p>
              )}
          </>
        ) : (
          t?.waiting && (
            <details className="pastWait">
              <summary>上次等待记录</summary>
              <p>
                {waitingFor(t.waiting) || '未记录等待内容'} ·{' '}
                {t.waiting.followUp
                  ? '原计划跟进 ' + t.waiting.followUp
                  : t.waiting.followUp === null
                    ? '暂不提醒'
                    : '未定日期'}
              </p>
            </details>
          )
        )}
        {practice && (
          <label>
            练习心得 · {practice.day} 学习日报
            <textarea
              name="practiceResult"
              defaultValue={practice.result}
              maxLength={1200}
              placeholder="试了什么，有什么发现？会显示在原日报的练习区。"
            />
          </label>
        )}
        <label>
          事项说明
          <textarea
            name="description"
            maxLength={2500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              kind === 'bug'
                ? '复现步骤、实际结果和期望结果'
                : kind === 'test'
                  ? '测试条件、操作步骤和预期结果'
                  : '记录范围、要求或相关材料'
            }
          />
        </label>
      </div>
      <Actions />
    </form>
  )
}
export function NoteEditor({ topic }: { topic?: string }) {
  const w = useWorkspace((s) => s.data)
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget.elements.namedItem('name') as HTMLInputElement,
      n = el.value.trim()
    if (
      !n ||
      n in Object.prototype ||
      Object.hasOwn(w.notes, n) ||
      w.knowledge?.[n]?.deleted
    ) {
      el.setCustomValidity(
        w.knowledge?.[n]?.deleted
          ? '同名笔记在回收站，请先恢复或换一个名称。'
          : '请使用一个新的笔记名称',
      )
      el.reportValidity()
      return
    }
    if (topic)
      update((w) => ({
        ...w,
        topics: w.topics.map((t) =>
          t.id === topic ? { ...t, notes: [...t.notes, n] } : t,
        ),
      }))
    openNote(
      n,
      String(new FormData(e.currentTarget).get('template')) as Template,
    )
  }
  return (
    <form onSubmit={create}>
      <label>
        笔记名称
        <input
          name="name"
          required
          maxLength={60}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
          autoFocus
        />
      </label>
      <label>
        笔记模板
        <select name="template" defaultValue="blank">
          {Object.entries(templates).map(([key, row]) => (
            <option key={key} value={key}>
              {row.title}
            </option>
          ))}
        </select>
      </label>
      <Actions />
    </form>
  )
}
