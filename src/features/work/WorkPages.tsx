import {
  projectDates,
  stageName,
  nextDeliveryDate,
} from '../../domain/workflow'
import { useState } from 'react'
import { useWorkspace, ui, navigate, toggleTask } from '../../store/workspace'
import {
  active,
  deliveries,
  sourceName,
  taskOrder,
  projectOrder,
  nextTask,
  status,
} from '../../domain/selectors'
import {
  priorityLabels,
  itemTypes,
  statusLabels,
  agenda,
  type Project,
  type Task,
} from '../../domain/model'
import {
  dayGap,
  dueLabel,
  dateKey,
  weekStart,
  offsetDate,
} from '../../domain/dates'
import { Icon } from '../../components/Icon'
import { Heading, Panel, Status, Empty, Action } from '../../components/Common'
export function ProjectTable({
  projects,
  manage = false,
}: {
  projects: Project[]
  manage?: boolean
}) {
  const w = useWorkspace((s) => s.data)
  return (
    <div className="tableScroll">
      <table>
        <thead>
          <tr>
            {[
              '项目名称',
              '状态',
              '当前阶段',
              '总进度',
              '下一步任务',
              '交付日',
              '',
            ].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => (
            <tr
              className="clickable"
              key={p.id}
              onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
            >
              <td>
                <button className="pName">
                  <span className="pIcon">
                    <Icon
                      name={
                        p.id === 'p2'
                          ? 'bars'
                          : p.id === 'p3'
                            ? 'layers'
                            : 'screen'
                      }
                    />
                  </span>
                  {p.name}
                </button>
              </td>
              <td>
                <Status p={p} />
              </td>
              <td>{p.stages[p.stage]}</td>
              <td>
                <span className="percent">
                  <i>
                    <b style={{ width: p.progress + '%' }} />
                  </i>
                  {p.progress}%
                </span>
              </td>
              <td>{nextTask(w, p)?.title || '—'}</td>
              <td className={dayGap(nextDeliveryDate(p)) <= 3 ? 'amber' : ''}>
                {nextDeliveryDate(p).slice(5).replace('-', '/') || '未排期'}
              </td>
              <td>
                {manage ? (
                  <button
                    className="link red"
                    aria-label={'删除 ' + p.name}
                    onClick={(e) => {
                      e.stopPropagation()
                      ui({ dialog: { kind: 'deleteProject', id: p.id } })
                    }}
                  >
                    删除
                  </button>
                ) : (
                  '›'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!projects.length && <Empty>当前条件下没有项目。</Empty>}
    </div>
  )
}
export function TaskCheck({ t, stage }: { t: Task; stage?: string }) {
  return (
    <div className={'taskLine ' + (t.done ? 'done' : '')}>
      <input
        type="checkbox"
        aria-label={'完成 ' + t.title}
        checked={t.done}
        onChange={() => toggleTask(t.id)}
      />
      <button onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}>
        {t.title}
      </button>
      <small>
        {t.itemType && t.itemType !== 'task'
          ? itemTypes[t.itemType] + ' · '
          : ''}
        {stage ? stage + ' · ' : ''}
        {t.done ? '已完成' : statusLabels[t.status]}
      </small>
    </div>
  )
}
export function Schedule() {
  return (
    <div className="schedule">
      {agenda.map(([time, name, area]) => (
        <div key={time}>
          <time>{time}</time>
          <strong>{name}</strong>
          <small>{area}</small>
        </div>
      ))}
    </div>
  )
}
function TaskQueue({ all }: { all: boolean }) {
  const w = useWorkspace((s) => s.data),
    [done, setDone] = useState(false),
    [selectedFilter, setFilter] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const filter = [
    'all',
    'work',
    'study',
    'life',
    ...active(w).map((p) => p.id),
    ...w.topics.map((t) => t.id),
  ].includes(selectedFilter)
    ? selectedFilter
    : 'all'
  const list = w.tasks.filter(
      (t) =>
        (all || t.area === 'work') &&
        (typeFilter === 'all' || (t.itemType || 'task') === typeFilter) &&
        !w.projects.find((p) => p.id === t.source)?.archived &&
        (filter === 'all' || t.source === filter),
    ),
    rows = list.filter((t) => t.done === done).sort(taskOrder)
  return (
    <Panel
      title={all ? '我的任务' : '工作任务'}
      action={
        <Action
          icon="plus"
          click={() =>
            ui({
              dialog: {
                kind: 'task',
                source: filter === 'all' ? 'work' : filter,
              },
            })
          }
        >
          添加任务
        </Action>
      }
    >
      <div className="toolbar">
        <div className="seg">
          {[false, true].map((k) => (
            <button
              key={String(k)}
              className={done === k ? 'on' : ''}
              onClick={() => setDone(k)}
            >
              {k ? '已完成' : '未完成'}{' '}
              {list.filter((t) => t.done === k).length}
            </button>
          ))}
        </div>
        <select
          aria-label="按事项类型筛选"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option value="all">全部类型</option>
          {Object.entries(itemTypes).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select
          value={filter}
          aria-label="任务来源"
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">全部来源</option>
          {[
            ...active(w),
            ...(all ? w.topics : []),
            { id: 'work', name: '工作杂活' },
            ...(all
              ? [
                  { id: 'study', name: '其他学习' },
                  { id: 'life', name: '生活' },
                ]
              : []),
          ].map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div className="tableScroll">
        <table>
          <thead>
            <tr>
              {[
                '任务名称',
                '所属项目 / 来源',
                '执行状态',
                '优先级',
                '到期',
              ].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>
                  <div className={'taskCell ' + (t.done ? 'done' : '')}>
                    <input
                      type="checkbox"
                      checked={t.done}
                      onChange={() => toggleTask(t.id)}
                      aria-label={'完成 ' + t.title}
                    />
                    <button
                      onClick={() => ui({ dialog: { kind: 'task', id: t.id } })}
                    >
                      {t.itemType && t.itemType !== 'task' && (
                        <small className="itemType">
                          {itemTypes[t.itemType]}
                        </small>
                      )}
                      {t.title}
                    </button>
                  </div>
                </td>
                <td>
                  {sourceName(w, t.source)}
                  {t.stageId && (
                    <small className="taskStage">
                      {stageName(
                        w.projects.find((p) => p.id === t.source),
                        t.stageId,
                      )}
                    </small>
                  )}
                </td>
                <td>{t.done ? '已完成' : statusLabels[t.status]}</td>
                <td className={t.priority === 'high' ? 'red' : ''}>
                  {priorityLabels[t.priority]}
                </td>
                <td>{dueLabel(t.due)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>当前筛选下没有任务。</Empty>}
      </div>
    </Panel>
  )
}
export function WorkPage({ all = false }: { all?: boolean }) {
  const w = useWorkspace((s) => s.data),
    [archive, setArchive] = useState(false),
    [filter, setFilter] = useState('全部状态'),
    [sort, setSort] = useState('priority'),
    ps = active(w),
    blocked = ps.sort(projectOrder).find((p) => p.block),
    near = deliveries(w)[0],
    risk = blocked || near
  const list = w.projects
    .filter(
      (p) =>
        p.archived === archive &&
        (archive || filter === '全部状态' || status(p) === filter),
    )
    .sort((a, b) =>
      sort === 'progress'
        ? b.progress - a.progress
        : sort === 'date'
          ? (nextDeliveryDate(a) || '9999').localeCompare(
              nextDeliveryDate(b) || '9999',
            )
          : projectOrder(a, b),
    )
  return (
    <>
      <Heading
        title={all ? '任务清单' : '项目管理'}
        sub={
          ps.length +
          ' 个在办项目 · ' +
          w.tasks.filter(
            (t) =>
              !t.done &&
              (all || t.area === 'work') &&
              !w.projects.find((p) => p.id === t.source)?.archived,
          ).length +
          ' 项未完成任务'
        }
        action={
          <button
            className="primary"
            onClick={() => ui({ dialog: { kind: all ? 'task' : 'project' } })}
          >
            <Icon name="plus" />
            {all ? '新建任务' : '新建项目'}
          </button>
        }
      />
      {risk && (
        <div className="attention">
          <b className={blocked ? 'red' : ''}>
            {blocked ? '优先解阻' : '最近交付'}
          </b>
          <strong>{risk.name}</strong>
          {blocked?.block || near?.delivery}
          <Action
            click={() => ui({ drawer: { kind: 'project', id: risk.id } })}
          >
            查看详情
          </Action>
        </div>
      )}
      {!all && (
        <Panel>
          <div className="toolbar">
            <div className="seg">
              {[false, true].map((k) => (
                <button
                  key={String(k)}
                  className={archive === k ? 'on' : ''}
                  onClick={() => setArchive(k)}
                >
                  {k ? '已归档' : '在办项目'}{' '}
                  {w.projects.filter((p) => p.archived === k).length}
                </button>
              ))}
            </div>
            <div className="actions">
              {!archive && (
                <select
                  aria-label="项目状态"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  {['全部状态', '阻塞', '临近交付', '正常推进'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
              <select
                aria-label="项目排序"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="priority">按处理优先级</option>
                <option value="date">按交付日期</option>
                <option value="progress">按完成进度</option>
              </select>
            </div>
          </div>
          <ProjectTable projects={list} manage />
        </Panel>
      )}
      <div className="lower">
        <TaskQueue all={all} />
        <div>
          {all && (
            <Panel title="今日日程">
              <Schedule />
            </Panel>
          )}
          <Panel
            title="交付节点"
            action={<Action click={() => navigate('timeline')}>时间轴</Action>}
          >
            {deliveries(w).map((p) => (
              <button
                className="delivery"
                key={p.key}
                onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
              >
                <time>{p.due.slice(5)}</time>
                <span>
                  <b>{p.delivery}</b>
                  <small>{p.name}</small>
                </span>
                <small>
                  {dayGap(p.due) < 0 ? '已逾期' : '剩 ' + dayGap(p.due) + ' 天'}
                </small>
              </button>
            ))}
            {!deliveries(w).length && <Empty>暂无计划交付</Empty>}
          </Panel>
          <button
            className="btn full"
            onClick={() => ui({ dialog: { kind: 'focus' } })}
          >
            专注计时
          </button>
        </div>
      </div>
    </>
  )
}
export function Timeline() {
  const w = useWorkspace((s) => s.data),
    ps = active(w).sort(projectOrder),
    [weekly, setWeekly] = useState(true),
    [period, setPeriod] = useState(0),
    today = new Date(),
    start = weekly
      ? new Date(offsetDate(period * 7, weekStart(today)) + 'T12:00:00')
      : new Date(today.getFullYear(), today.getMonth() + period, 1),
    days = weekly
      ? 7
      : new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate(),
    origin = dateKey(start),
    todayOffset = dayGap(dateKey(today), origin)
  return (
    <>
      <Heading
        title="甘特时间轴"
        sub="阶段条按项目周期估算，菱形标记实际计划交付和验收日期。"
      />
      <Panel
        title={origin + ' — ' + offsetDate(days - 1, start)}
        action={
          <div className="actions">
            <div className="seg">
              <button aria-label="上一期" onClick={() => setPeriod(period - 1)}>
                ‹
              </button>
              <button onClick={() => setPeriod(0)}>本期</button>
              <button aria-label="下一期" onClick={() => setPeriod(period + 1)}>
                ›
              </button>
            </div>
            <div className="seg">
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  className={weekly === v ? 'on' : ''}
                  onClick={() => {
                    setWeekly(v)
                    setPeriod(0)
                  }}
                >
                  {v ? '按周' : '按月'}
                </button>
              ))}
            </div>
          </div>
        }
      >
        <div className="ganttArea">
          <div className="ganttRow">
            <small>阶段 / 日期</small>
            <div className="ruler">
              {Array.from({ length: days }, (_, i) => (
                <span key={i}>
                  {weekly || i % 5 === 0
                    ? Number(offsetDate(i, start).slice(8))
                    : ''}
                </span>
              ))}
            </div>
          </div>
          {ps.map((p) => {
            const endDate = p.due || projectDates(p).at(-1)?.due,
              span = endDate ? Math.max(0, dayGap(endDate, p.start) + 1) : 0,
              base = dayGap(p.start, origin)
            return (
              <section key={p.id}>
                <h3>{p.name}</h3>
                {p.stages.map((stage, i) => {
                  const left = Math.max(0, base + (span * i) / p.stages.length),
                    right = Math.min(
                      days,
                      base + (span * (i + 1)) / p.stages.length,
                    )
                  return (
                    <div className="ganttRow" key={i}>
                      <span>{stage}</span>
                      <div
                        className="lane"
                        style={{ backgroundSize: 100 / days + '% 100%' }}
                      >
                        {right > left && (
                          <b
                            style={{
                              left: (100 * left) / days + '%',
                              width: (100 * (right - left)) / days + '%',
                              background: p.color,
                              opacity: i > p.stage ? 0.45 : 1,
                            }}
                          />
                        )}
                        {todayOffset >= 0 && todayOffset < days && (
                          <i
                            style={{
                              left: (100 * (todayOffset + 0.5)) / days + '%',
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )
                })}
                {projectDates(p).map((node) => (
                  <div className="ganttRow" key={node.key}>
                    <small title={node.delivery}>
                      {node.delivery}
                      {node.accepted ? ' ✓' : ''}
                    </small>
                    <div className="lane">
                      {dayGap(node.due, origin) >= 0 &&
                      dayGap(node.due, origin) < days ? (
                        <span
                          style={{
                            position: 'absolute',
                            left: (100 * dayGap(node.due, origin)) / days + '%',
                            color: p.color,
                          }}
                        >
                          ◆
                        </span>
                      ) : (
                        <small>{node.due} · 本期之外</small>
                      )}
                    </div>
                  </div>
                ))}
              </section>
            )
          })}
        </div>
      </Panel>
    </>
  )
}
