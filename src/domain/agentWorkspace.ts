import type { Workspace, Task } from './model.ts'
import { applyDelay, delayPlan, delayKeys } from './stageDelay.ts'
import { splitSteps, postponements } from './steps.ts'
import { withOperation } from './operations.ts'
import { receipt, nodeDate } from './delivery.ts'
import { dateKey, weekStart } from './dates.ts'
import {
  currentProject,
  projectReturn,
  recordWork,
  saveReturnPoint,
} from './continuity.ts'
import { projectStages } from './workflow.ts'
import { same } from './cloud.ts'
import { redactWork } from './workCapture.ts'
import { agendaEntries, agendaOrder } from './agenda.ts'
import type { Assistant, Proposal, ToolRequest } from './agent.ts'

const plain = (s: string) => redactWork(s).slice(0, 500)
const chunk = <T>(rows: T[], offset = 0) => ({
  items: rows.slice(offset, offset + 30),
  total: rows.length,
  next: offset + 30 < rows.length ? offset + 30 : null,
})
function projectName(w: Workspace, source: string) {
  return source === 'work' ? '工作杂活' : plain(currentProject(w, source).name)
}
function job(w: Workspace, id: string) {
  const t = w.tasks.find(
    (t) =>
      t.area === 'work' && t.id === id && !t.done && t.status !== 'waiting',
  )
  if (!t)
    throw Error('任务不存在、已完成或正在等待。请重新查询可执行的工作任务。')
  if (t.source !== 'work') currentProject(w, t.source)
  return t
}
function taskRow(t: Task) {
  return {
    id: t.id,
    title: plain(t.title),
    projectId: t.source === 'work' ? null : t.source,
    due: t.due || null,
    plannedFor: t.plannedFor || null,
    stageId: t.stageId || null,
    parentId: t.parentId || null,
    postponements: postponements(t),
    estimateMinutes: t.estimateMinutes || null,
    priority: t.priority,
    status: t.done ? 'done' : t.status,
    followUp: t.dependencyHold ? null : t.waiting?.followUp || null,
    dependsOn: t.dependsOn || [],
  }
}
export function readForAssistant(
  w: Workspace,
  tool: ToolRequest,
  now = Date.now(),
) {
  const today = dateKey(new Date(now))
  const projects = w.projects.filter((p) => !p.archived)
  const ids = new Set(['work', ...projects.map((p) => p.id)])
  const tasks = w.tasks.filter((t) => t.area === 'work' && ids.has(t.source))
  switch (tool.name) {
    case 'get_risks': {
      const projectId = tool.args.projectId
      if (projectId && projectId !== 'work') currentProject(w, projectId)
      const risks: unknown[] = []
      for (const p of projects) {
        if ((projectId && p.id !== projectId) || receipt(p)) continue
        const context = { projectId: p.id, project: plain(p.name) }
        if (p.block || (p.due && p.due < today))
          risks.push({
            ...context,
            kind: 'project',
            due: p.due,
            overdue: !!p.due && p.due < today,
            blocked: plain(p.block),
          })
        for (const stage of projectStages(p).slice(p.stage)) {
          const plan = p.stagePlans?.[stage.id]
          if (plan && plan.end < today)
            risks.push({
              ...context,
              kind: 'stage',
              id: stage.id,
              name: plain(stage.name),
              due: plan.end,
            })
        }
        for (const m of p.milestones || []) {
          const due = nodeDate(m)
          if (
            m.result !== 'accepted' &&
            ((due && due < today) || m.result === 'revision')
          )
            risks.push({
              ...context,
              kind: 'milestone',
              title: plain(m.title),
              due,
              result: m.result,
            })
        }
      }
      for (const t of tasks) {
        if (t.done || (projectId && t.source !== projectId)) continue
        const late = !!t.due && t.due < today
        const follow =
          t.status === 'waiting' &&
          !!t.waiting?.followUp &&
          t.waiting.followUp <= today
        const missed = !!t.plannedFor && t.plannedFor < today
        if (late || follow || missed || postponements(t) >= 3)
          risks.push({
            ...taskRow(t),
            kind: 'task',
            overdue: late,
            follow,
            missed,
          })
      }
      return { today, ...chunk(risks, tool.args.offset) }
    }
    case 'get_today': {
      const rows = agendaEntries(w).filter(
        (x) =>
          x.task &&
          x.task.area === 'work' &&
          ids.has(x.task.source) &&
          !x.task.done &&
          ((x.task.status === 'doing' &&
            (!x.task.plannedFor || x.task.plannedFor <= today)) ||
            (x.task.status !== 'waiting' &&
              x.task.plannedFor &&
              x.task.plannedFor <= today) ||
            (x.due && x.due <= today) ||
            (x.followUp && x.followUp <= today)),
      )
      return {
        today,
        ...chunk(
          rows.sort(agendaOrder('smart', today)).map((x) => taskRow(x.task!)),
          tool.args.offset,
        ),
      }
    }
    case 'list_projects':
      return chunk(
        projects.map((p) => ({
          id: p.id,
          name: plain(p.name),
          progress: p.progress,
          stage: plain(p.stages[p.stage] || ''),
          due: p.due,
          blocked: !!p.block,
        })),
        tool.args.offset,
      )
    case 'get_project': {
      if (tool.args.projectId === 'work') {
        return {
          id: 'work',
          name: '工作杂活',
          tasks: chunk(
            tasks
              .filter((t) => t.source === 'work')
              .sort((a, b) => Number(a.done) - Number(b.done))
              .map(taskRow),
            tool.args.offset,
          ),
        }
      }
      const p = currentProject(w, tool.args.projectId)
      const last = projectReturn(w, p)
      return {
        id: p.id,
        name: plain(p.name),
        stage: plain(p.stages[p.stage] || ''),
        stages: projectStages(p)
          .slice(0, 60)
          .map((s, index) => ({
            id: s.id,
            name: plain(s.name),
            index,
            dates: p.stagePlans?.[s.id] || null,
          })),
        progress: p.progress,
        blocked: plain(p.block),
        due: p.due,
        last: last && {
          stoppedAt: plain(last.text),
          next: plain(last.next),
          taskId: tasks.find((t) => t.id === last.task?.id && t.source === p.id)
            ?.id,
          recent: last.newer && plain(last.newer.text),
        },
        milestones: p.milestones
          ?.slice(0, 30)
          .map((m) => ({ name: plain(m.title), due: m.due, result: m.result })),
        tasks: chunk(
          tasks
            .filter((t) => t.source === p.id)
            .sort((a, b) => Number(a.done) - Number(b.done))
            .map(taskRow),
          tool.args.offset,
        ),
      }
    }
    case 'get_weekly_report': {
      const from = dateKey(weekStart(new Date(now)))
      const items = tasks
        .flatMap((t) => {
          const rows =
            t.workLog
              ?.filter((l) => l.day >= from && l.day <= today)
              .map((l) => ({
                day: l.day,
                mark: l.mark,
                progress: plain(l.text),
                minutes: t.workStamps?.[l.refs[0]]?.minutes,
              })) || []
          if (
            t.done &&
            t.completedOn &&
            t.completedOn >= from &&
            t.completedOn <= today &&
            !rows.some((r) => r.day === t.completedOn && r.mark === 'done')
          )
            rows.push({
              day: t.completedOn,
              mark: 'done',
              progress: plain(t.title),
              minutes: undefined,
            })
          return rows.map((l) => ({
            ...l,
            project: projectName(w, t.source),
            title: plain(t.title),
          }))
        })
        .sort((a, b) => b.day.localeCompare(a.day))
      const page = chunk(items, tool.args.offset)
      const lines = ['# 工作周报 · ' + from + ' 至 ' + today]
      const safe = (s: string) => s.replace(/([\[\]#<>*_~\x60])/g, '\\$1')
      for (const [mark, label] of [
        ['done', '本周完成'],
        ['doing', '进行中'],
        ['todo', '待跟进'],
      ]) {
        const entries = page.items.filter((row) => row.mark === mark)
        if (!entries.length) continue
        lines.push(
          '',
          '## ' + label,
          ...entries.map(
            (row) =>
              '- ' +
              row.day +
              ' · ' +
              safe(row.project) +
              ' / ' +
              safe(row.title) +
              (row.progress === row.title ? '' : '　' + safe(row.progress)) +
              (row.minutes ? ' · ' + row.minutes + ' 分钟' : ''),
          ),
        )
      }
      if (!page.items.length) lines.push('', '本页暂无工作记录。')
      if (page.next !== null)
        lines.push('', '还有更多工作记录，请继续读取后合并。')
      return {
        from,
        through: today,
        scope: '进行中的工作项目与工作杂活，不含归档项目、家庭、学习和个人笔记',
        ...page,
        draft: lines.join('\n'),
      }
    }
    default:
      throw Error('这项操作需要本人确认。')
  }
}

function handoff(
  w: Workspace,
  input: Extract<Proposal, { name: 'propose_handoff' }>['args'],
): Extract<Proposal, { name: 'propose_project' }> {
  const p = currentProject(w, input.projectId)
  const hint = projectReturn(w, p)
  const text = input.done || hint?.newer?.text || hint?.text
  if (!text) throw Error('没有可以引用的工作记录，请先核实进展再提交。')
  const t = w.tasks.find(
    (t) => t.id === input.taskId && t.source === p.id && t.area === 'work',
  )
  if (input.taskId && !t) throw Error('找不到项目中的工作任务。')
  const next = input.next || (t && !t.done ? t.title : hint?.next) || ''
  const stoppedAt = [
    text.slice(0, 300),
    input.pending && '待解决 · ' + input.pending,
  ]
    .filter(Boolean)
    .join('。')
  return {
    name: 'propose_project',
    args: {
      projectId: p.id,
      stoppedAt,
      next: next.slice(0, 280) || undefined,
      taskId: t?.id || hint?.newer?.task.id || hint?.task?.id,
    },
  }
}

// Every proposal is re-derived at approval. Compare the exact affected object, not the whole workspace.
export function describeProposal(
  w: Workspace,
  tool: Proposal,
): { heading: string; fields: string[]; affected: unknown } {
  const fields: string[] = []
  let heading = '',
    affected: unknown
  switch (tool.name) {
    case 'propose_delay': {
      const { projectId, stageId, days, related } = tool.args
      const plan = delayPlan(w, projectId, stageId, days)
      const choices = delayKeys(plan, related)
      if (choices.length > 60)
        throw Error('受影响的排期超过 60 项，请在项目时间轴分批调整。')
      affected = plan
      heading =
        plan.p.name + ' · ' + plan.rows[0].label + ' 延长 ' + days + ' 天'
      fields.push(
        ...plan.rows
          .filter((r) => choices.includes(r.key))
          .map(
            (r) =>
              ({ stage: '阶段', node: '节点', task: '任务', delivery: '交付' })[
                r.kind
              ] +
              ' · ' +
              r.label +
              '　' +
              r.from +
              ' → ' +
              r.to,
          ),
        '项目交付日不变 · ' +
          (plan.p.due || '未设置') +
          '。已完成、已评审和重复项不动，等待跟进日保留。',
        ...plan.skipped.slice(0, 5),
      )
      if (
        plan.p.due &&
        plan.rows.some(
          (r) =>
            choices.includes(r.key) &&
            r.kind !== 'delivery' &&
            (r.to.match(/\d{4}-\d{2}-\d{2}/g) || []).some(
              (d) => d > plan.p.due,
            ),
        )
      )
        fields.push('注意 · 有排期晚于交付日，请核对合同与交付计划。')
      break
    }
    case 'propose_split': {
      const t = job(w, tool.args.taskId)
      const steps = splitSteps(w, t, tool.args.steps, 'draft')
      affected = [
        t,
        t.source === 'work' ? undefined : currentProject(w, t.source).name,
      ]
      heading = '拆分工作 · ' + t.title
      fields.push(
        projectName(w, t.source),
        '原任务保留。步骤继承项目、节点和截止日期 ' +
          (t.due || '（未设置）') +
          '，可单独勾选完成。',
        ...steps.map(
          (s, i) =>
            i + 1 + ' · ' + s.title + '　' + s.estimateMinutes + ' 分钟',
        ),
      )
      break
    }
    case 'propose_handoff': {
      const converted = handoff(w, tool.args)
      const exp = describeProposal(w, converted)
      heading =
        '记录工作现场 · ' + currentProject(w, converted.args.projectId).name
      fields.push(...exp.fields)
      affected = exp.affected
      break
    }
    case 'propose_task': {
      const a = tool.args,
        source = a.projectId || 'work'
      if (
        w.tasks.some(
          (t) => t.source === source && !t.done && t.title.trim() === a.title,
        )
      )
        throw Error('已有同名待办，请改用现有任务。')
      const p = source === 'work' ? undefined : currentProject(w, source)
      affected = p && [p.id, p.name, p.stage, p.stages, p.stageIds]
      heading = '新建任务 · ' + a.title
      fields.push(
        projectName(w, source),
        a.due || '未排期',
        { high: '高', medium: '中', low: '低' }[a.priority || 'medium'] +
          '优先级',
      )
      break
    }
    case 'propose_work': {
      const a = tool.args,
        t = a.taskId ? job(w, a.taskId) : undefined
      const source = a.projectId || t?.source || 'work'
      if (t && t.source !== source) throw Error('任务与项目不匹配。')
      const p = source === 'work' ? undefined : currentProject(w, source)
      affected = [t, p?.stage, p?.name, p?.stageIds]
      heading =
        (a.mark === 'done' ? '记录完成' : '记录进展') +
        ' · ' +
        (t?.title || a.title)
      fields.push(
        projectName(w, source),
        t ? '关联已有任务' : '新建一项工作',
        a.summary,
      )
      if (a.minutes) fields.push(a.minutes + ' 分钟')
      if (t && a.mark === 'done') {
        if (t.repeat) fields.push('将按规则生成下一次重复任务')
        if (
          w.timer.taskId === t.id &&
          ['running', 'paused'].includes(w.timer.phase)
        )
          fields.push('将结束这项任务的专注')
      }
      break
    }
    case 'propose_project': {
      const a = tool.args,
        p = currentProject(w, a.projectId)
      affected = [
        p,
        a.taskId ? w.tasks.find((t) => t.id === a.taskId) : undefined,
      ]
      heading = '更新项目 · ' + p.name
      if ((a.block && a.clearBlock) || (!a.stoppedAt && (a.next || a.taskId)))
        throw Error('请核对阻塞和工作现场的字段。')
      if (a.progress !== undefined)
        fields.push('进度 ' + p.progress + '% → ' + a.progress + '%')
      if (a.block || a.clearBlock)
        fields.push('阻塞 ' + (p.block || '无') + ' → ' + (a.block || '解除'))
      if (a.stoppedAt) {
        fields.push(
          (p.returnPoint ? '替换手写现场 · ' : '上次停在 · ') + a.stoppedAt,
        )
        if (a.next || p.returnPoint?.next)
          fields.push('回来先做 · ' + (a.next || p.returnPoint?.next))
        if (a.taskId) {
          const t = w.tasks.find(
            (t) => t.id === a.taskId && t.source === p.id && t.area === 'work',
          )
          if (!t) throw Error('任务与项目不匹配。')
          fields.push('关联 · ' + t.title)
        }
      }
      if (!fields.length) throw Error('没有指定变更。')
      break
    }
    case 'propose_focus': {
      const t = job(w, tool.args.taskId)
      if (['paused', 'running'].includes(w.timer.phase))
        throw Error('请先结束当前专注。')
      affected = t
      heading = '开始专注 · ' + t.title
      fields.push(projectName(w, t.source), tool.args.minutes + ' 分钟')
    }
  }
  return { heading, fields, affected }
}
function executeProposal(
  w: Workspace,
  tool: Proposal,
  client: Assistant,
  ref: string,
  expected: ReturnType<typeof describeProposal>,
  now = Date.now(),
) {
  if (!same(describeProposal(w, tool), expected))
    throw Error('相关记录已更新，请忽略这条建议并重新查询。')
  if (tool.name === 'propose_handoff') tool = handoff(w, tool.args)
  switch (tool.name) {
    case 'propose_delay': {
      const { projectId, stageId, days, related } = tool.args
      const plan = delayPlan(w, projectId, stageId, days)
      const { data, matches } = applyDelay(
        w,
        plan,
        delayKeys(plan, related),
        '',
        dateKey(new Date(now)),
      )
      return { data, matches }
    }
    case 'propose_split': {
      const steps = splitSteps(
        w,
        job(w, tool.args.taskId),
        tool.args.steps,
        ref,
      )
      return {
        data: { ...w, tasks: [...w.tasks, ...steps] },
        matches: (s: Workspace) =>
          steps.every((step) => s.tasks.some((t) => same(t, step))),
      }
    }
    case 'propose_task': {
      const a = tool.args,
        source = a.projectId || 'work',
        p = source === 'work' ? undefined : currentProject(w, source)
      const item: Task = {
        id: ref,
        title: a.title,
        source,
        area: 'work',
        priority: a.priority || 'medium',
        done: false,
        due: a.due || '',
        status: 'todo',
        stageId: p ? projectStages(p)[p.stage].id : undefined,
      }
      if (w.tasks.some((t) => t.id === ref)) throw Error('请先核对原任务。')
      return {
        data: { ...w, tasks: [...w.tasks, item] },
        matches: (s: Workspace) => s.tasks.some((t) => same(t, item)),
      }
    }
    case 'propose_work': {
      const a = tool.args
      const source =
        a.projectId || (a.taskId ? job(w, a.taskId).source : 'work')
      const data = recordWork(
        w,
        {
          day: dateKey(new Date(now)),
          source,
          taskId: a.taskId,
          title: a.title,
          summary: a.summary,
          mark: a.mark,
          minutes: a.minutes,
        },
        ref,
        client,
        now,
      )
      return {
        data,
        matches: (s: Workspace) =>
          s.tasks.some((t) => t.workLog?.some((l) => l.refs.includes(ref))),
      }
    }
    case 'propose_project': {
      const a = tool.args,
        p = currentProject(w, a.projectId)
      const data = a.stoppedAt
        ? saveReturnPoint(w, p.id, {
            at: now,
            text: a.stoppedAt,
            next: a.next || p.returnPoint?.next || '',
            taskId:
              a.taskId ||
              w.tasks.find(
                (t) => t.source === p.id && t.id === p.returnPoint?.taskId,
              )?.id,
            by: client,
            note:
              w.noteLinks?.[p.returnPoint?.note || '']?.projectId === p.id &&
              Object.hasOwn(w.notes, p.returnPoint?.note || '')
                ? p.returnPoint?.note
                : undefined,
            milestoneId: p.milestones?.find(
              (m) => m.id === p.returnPoint?.milestoneId,
            )?.id,
          })
        : w
      const newer = {
        ...currentProject(data, p.id),
        progress: a.progress ?? p.progress,
        block: a.clearBlock ? '' : (a.block ?? p.block),
      }
      return {
        data: {
          ...data,
          projects: data.projects.map((x) => (x.id === p.id ? newer : x)),
        },
        matches: (s: Workspace) =>
          same(
            s.projects.find((x) => x.id === p.id),
            newer,
          ),
      }
    }
    case 'propose_focus': {
      const { taskId, minutes } = tool.args
      const timer = {
        source: job(w, taskId).source,
        taskId,
        minutes,
        remaining: minutes * 60,
        started: now,
        phase: 'running' as const,
      }
      return {
        data: { ...w, timer },
        matches: (s: Workspace) => same(s.timer, timer),
      }
    }
  }
}
export function acceptProposal(
  w: Workspace,
  tool: Proposal,
  client: Assistant,
  ref: string,
  expected: ReturnType<typeof describeProposal>,
  now = Date.now(),
) {
  const saved = executeProposal(w, tool, client, ref, expected, now)
  const data = withOperation(w, saved.data, client, ref, expected.heading, now)
  return {
    data,
    matches: (s: Workspace) =>
      saved.matches(s) && same(s.operations?.[ref], data.operations?.[ref]),
  }
}
