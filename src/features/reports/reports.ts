import { practiceEntries, courseNames } from '../../domain/practice.ts'
function learningLines(w: Workspace, from: string, to: string) {
  const rows = practiceEntries(w.practice, 'attempt').filter(
    ([, a]) => a.date >= from && a.date <= to,
  )
  return (['pm', 'en', 'own'] as const).flatMap((k) => {
    const count = rows.filter(([, a]) => a.course === k).length
    return count ? [courseNames[k] + ' · 小步练习 ' + count + ' 次'] : []
  })
}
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
  sourceName,
} from '../../domain/selectors.ts'
import { dayGap, dateKey, duration, weekStart } from '../../domain/dates.ts'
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
/** Changes in the selected period, plus a bounded look ahead. Full plan stays separate. */
function periodReport(
  w: Workspace,
  weekly: boolean,
  personal: boolean,
  title: string,
  from: string,
  through: string,
) {
  const lines = [
    '# ' + title,
    '',
    weekly ? from + ' 至 ' + through : '今日工作 · ' + through,
  ]
  const inPeriod = (day: string) => day >= from && day <= through
  const archived = new Set(
    w.projects.filter((p) => p.archived).map((p) => p.id),
  )
  const source = (id: string) =>
    sourceName(w, id) + (archived.has(id) ? '（已归档）' : '')
  const work = w.tasks.filter((t) => t.area === 'work')
  const done = work.filter(
    (t) => t.done && inPeriod(t.completedOn || w.seedDay),
  )
  const current = work.filter((t) => !t.done && !archived.has(t.source))
  const brief = (name: string, items: string[], empty = '') => {
    if (!items.length && !empty) return
    lines.push(
      '',
      '## ' + name,
      ...(items.length ? items.map((x) => '- ' + x) : [empty]),
    )
  }
  brief(
    '交付与验收',
    w.projects.flatMap((p) => [
      ...(p.receipts
        ?.filter((r) => inPeriod(r.day))
        .map(
          (r) =>
            source(p.id) +
            ' · ' +
            r.day +
            ' ' +
            (r.kind === 'received' ? '签收' : '撤销签收') +
            ' · ' +
            r.delivery,
        ) || []),
      ...(p.dueChanges
        ?.filter((r) => inPeriod(r.day))
        .map(
          (r) =>
            source(p.id) +
            ' · 交付调整 ' +
            (r.from || '未安排') +
            ' → ' +
            (r.to || '未安排'),
        ) || []),
      ...(p.milestones?.flatMap(
        (m) =>
          m.rounds
            ?.filter((r) => r.day && inPeriod(r.day))
            .map(
              (r) =>
                source(p.id) +
                ' · ' +
                m.title +
                ' · ' +
                acceptanceStates[r.result] +
                (r.followUp ? ' · ' + r.followUp + ' 复查' : ''),
            ) || [],
      ) || []),
    ]),
  )
  const journal = journalLines(w, from, through)
  brief(
    '已完成',
    done
      .filter(
        (t) =>
          !t.workLog?.some((row) => inPeriod(row.day) && row.mark === 'done'),
      )
      .map((t) => source(t.source) + ' · ' + t.title),
    done.length ? '' : '本期未登记完成项。',
  )
  if (journal.length) lines.push('', '## 工作记录', ...journal)
  const focus = w.projects
    .map((p) => ({ p, minutes: minutesFor(w, p.id, weekly) }))
    .filter((x) => x.minutes >= 1)
  brief(
    '专注投入',
    focus.map((x) => source(x.p.id) + ' · ' + duration(x.minutes)),
  )
  const next = current
    .filter(
      (t) =>
        !isWaiting(t) &&
        (t.status === 'doing' || dayGap(t.due, through) <= (weekly ? 7 : 1)),
    )
    .sort(
      (a, b) =>
        Number(b.status === 'doing') - Number(a.status === 'doing') ||
        (a.due || '9999').localeCompare(b.due || '9999'),
    )
  const waiting = current.filter(
    (t) =>
      isWaiting(t) &&
      (dayGap(t.waiting?.followUp || '', through) <= (weekly ? 7 : 1) ||
        dayGap(t.due, through) <= 1),
  )
  brief('阻塞与配合', [
    ...active(w)
      .filter((p) => p.block.trim())
      .map((p) => p.name + ' · ' + p.block),
    ...waiting.map((t) => source(t.source) + ' · ' + t.title + detail(t)),
  ])
  brief(
    '正在推进与下一步',
    next
      .slice(0, weekly ? 8 : 4)
      .map(
        (t) =>
          source(t.source) +
          ' · ' +
          t.title +
          (t.status === 'doing' ? '（进行中）' : '') +
          (t.due ? ' · ' + t.due : ''),
      ),
  )
  const upcoming = deliveries(w).filter((d) => dayGap(d.due, through) <= 7)
  brief(
    '近期交付与复验',
    upcoming
      .slice(0, weekly ? 8 : 4)
      .map((d) => d.due + ' · ' + d.name + ' · ' + (d.delivery || '项目交付')),
  )
  if (personal) {
    brief('小步学习', learningLines(w, from, through))
    brief(
      '学习与生活',
      w.tasks
        .filter(
          (t) =>
            t.area !== 'work' &&
            (t.done
              ? inPeriod(t.completedOn || w.seedDay)
              : t.status === 'doing' ||
                dayGap(t.due, through) <= (weekly ? 7 : 1)),
        )
        .map((t) => (t.done ? '[x] ' : '[ ] ') + t.title + detail(t)),
    )
    brief(
      '年度目标',
      (w.goals || []).map(
        (g) =>
          g.name +
          (g.achievedOn
            ? ' · 已达成 ' + g.achievedOn
            : ' · 准备进度 ' + g.pct + '%'),
      ),
    )
    brief(
      '今日复盘',
      Object.values(w.drafts[through] || emptyReview()).filter(Boolean),
    )
  }
  return { title, body: lines.join('\n') }
}
export function reportText(
  w: Workspace,
  type: 'daily' | 'weekly' | 'stage',
  personal: boolean,
  projectId: string,
  full = false,
  forDay = dateKey(),
) {
  const from =
      type === 'weekly'
        ? dateKey(weekStart(new Date(forDay + 'T12:00:00')))
        : forDay,
    through = forDay,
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
      through,
      type === 'stage' ? ps[0]?.name : '',
      { daily: '日报', weekly: '周报', stage: '阶段汇报' }[type],
      personal ? '个人版' : '工作版',
    ]
      .filter(Boolean)
      .join(' · '),
    lines = ['# ' + title, '', '## 项目进展']
  if (type !== 'stage' && !full)
    return periodReport(w, type === 'weekly', personal, title, from, through)
  for (const p of ps) {
    lines.push(
      '### ' + p.name + ' · ' + p.stages[p.stage],
      progressText(w, p),
      '专注投入 ' +
        duration(
          minutesFor(w, p.id, type === 'stage' ? 'all' : type === 'weekly'),
        ),
    )
    for (const r of p.receipts || [])
      lines.push(
        '- ' +
          (r.kind === 'received' ? '签收' : '撤销签收') +
          ' · ' +
          r.day +
          ' · ' +
          r.delivery,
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
      if (node.followUp)
        lines.push('  复查 · ' + node.followUp + ' · ' + node.exception)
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
      ...(type === 'stage'
        ? []
        : learningLines(w, from, through).map((x) => '- ' + x)),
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
    const rv = w.drafts[through] || emptyReview()
    if (Object.values(rv).some(Boolean))
      lines.push('', '## 今日复盘', ...Object.values(rv).filter(Boolean))
  }
  return { title, body: lines.join('\n') }
}
