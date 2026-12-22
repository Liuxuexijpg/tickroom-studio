import { journalLines } from '../../domain/workJournal.ts'
import { waitSummary, isWaiting } from '../../domain/waiting.ts'
import {
  emptyReview,
  acceptanceStates,
  itemTypes,
  type Workspace,
} from '../../domain/model.ts'
import {
  active,
  deliveries,
  projectStep,
  progressText,
  projectOrder,
} from '../../domain/selectors.ts'
import { dateKey, duration, weekStart } from '../../domain/dates.ts'
import { minutesFor } from '../../domain/focus.ts'
export function draftReview(w: Workspace) {
  return {
    best:
      w.tasks
        .filter(
          (t) =>
            t.done &&
            (t.completedOn || w.seedDay) === dateKey() &&
            t.area !== 'life',
        )
        .map((t) => t.title)
        .join('、') || '今天还没有已完成事项。',
    stuck:
      active(w)
        .filter((p) => p.block)
        .map((p) => p.name + ' · ' + p.block)
        .join('、') || '暂无卡点',
    next:
      active(w)
        .sort(projectOrder)
        .map((p) => projectStep(w, p).title)
        .find(Boolean) || '梳理下一步任务',
  }
}
function detail(t: Workspace['tasks'][number]) {
  if (!isWaiting(t)) return ''
  return (
    ' · 等待中 · ' +
    waitSummary(t) +
    (t.waiting?.followUp ? '（' + t.waiting.followUp + '）' : '') +
    (t.due ? ' · 截止 ' + t.due : '')
  )
}
export function reportText(
  w: Workspace,
  type: 'daily' | 'weekly' | 'stage',
  personal: boolean,
  projectId: string,
) {
  const from = type === 'weekly' ? dateKey(weekStart(new Date())) : dateKey(),
    through = dateKey(),
    tasks = w.tasks.filter(
      (t) =>
        !t.done ||
        type === 'stage' ||
        ((t.completedOn || w.seedDay) >= from &&
          (t.completedOn || w.seedDay) <= through),
    )
  const ps =
      type === 'stage'
        ? active(w).filter((p) => p.id === projectId)
        : active(w),
    title = [
      dateKey(),
      type === 'stage' ? ps[0]?.name : '',
      { daily: '日报', weekly: '周报', stage: '阶段汇报' }[type],
      personal ? '个人版' : '工作版',
    ]
      .filter(Boolean)
      .join(' · '),
    lines = ['# ' + title, '', '## 项目进展']
  for (const p of ps) {
    lines.push(
      '### ' + p.name + ' · ' + p.stages[p.stage],
      progressText(w, p),
      '专注投入 ' +
        duration(
          minutesFor(w, p.id, type === 'stage' ? 'all' : type === 'weekly'),
        ),
    )
    for (const node of p.milestones || []) {
      lines.push(
        '- 验收 · ' +
          node.title +
          '（' +
          node.due +
          '） · ' +
          acceptanceStates[node.result] +
          ' · ' +
          node.deliverable,
      )
      if (type === 'stage' && node.criteria)
        lines.push('  通过条件：' + node.criteria)
      if (type === 'stage')
        for (const t of tasks.filter(
          (t) => t.source === p.id && t.milestoneId === node.id,
        ))
          lines.push(
            '  关联事项：' +
              t.title +
              ' · ' +
              (t.done ? '已完成' : isWaiting(t) ? '等待中' : '待处理'),
          )
      if (type === 'stage' && node.record)
        lines.push('  验收记录：' + node.record)
    }
    if (p.block) lines.push('阻塞：' + p.block)
    const items = tasks.filter((t) => t.source === p.id)
    for (const [key, title] of [
      ['done', '已完成'],
      ['waiting', '等待跟进'],
      ['open', '待推进'],
    ]) {
      const group = items.filter(
        (t) =>
          (t.done ? 'done' : t.status === 'waiting' ? 'waiting' : 'open') ===
          key,
      )
      if (group.length)
        lines.push(
          '#### ' + title,
          ...group.map(
            (t) =>
              '- ' +
              (t.itemType && t.itemType !== 'task'
                ? '【' + itemTypes[t.itemType] + '】'
                : '') +
              t.title +
              detail(t),
          ),
        )
    }
    lines.push('')
  }
  if (type !== 'stage')
    lines.push(
      '## 工作杂活',
      ...tasks
        .filter((t) => t.source === 'work')
        .map((t) => '- [' + (t.done ? 'x' : ' ') + '] ' + t.title + detail(t)),
      '',
    )
  if (type !== 'stage') {
    const entries = journalLines(w, from, through)
    if (entries.length) lines.push('## 工作记录', ...entries, '')
  }
  lines.push(
    '## 交付计划',
    ...deliveries(w)
      .filter((d) => ps.some((p) => p.id === d.id))
      .map((p) => '- ' + p.due + '　' + p.delivery),
  )
  if (personal) {
    lines.push(
      '',
      '## 学习与生活',
      ...w.topics.map(
        (t) =>
          '- ' +
          t.name +
          '　' +
          duration(minutesFor(w, t.id, type === 'weekly')),
      ),
      ...tasks
        .filter((t) => t.area === 'life' || t.area === 'study')
        .map((t) => '- [' + (t.done ? 'x' : ' ') + '] ' + t.title + detail(t)),
      '',
      '## 年度目标',
      ...(w.goals || []).map((g) => '- ' + g.name + ' ' + g.pct + '%'),
    )
    const rv = w.drafts[dateKey()] || emptyReview()
    if (Object.values(rv).some(Boolean))
      lines.push('', '## 今日复盘', ...Object.values(rv).filter(Boolean))
  }
  return { title, body: lines.join('\n') }
}
