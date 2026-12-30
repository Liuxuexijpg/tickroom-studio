import { StepLink } from './ProjectBrief'
import { TaskFocus } from '../../components/TaskFocus'
import { ExampleEntry } from './ExampleEntry'
import { DependencyImpact } from './Dependencies'
import { useState } from 'react'
import { Heading, Status } from '../../components/Common'
import { Icon } from '../../components/Icon'
import { dayGap, offsetDate } from '../../domain/dates'
import {
  priorityLabels,
  statusLabels,
  type Project,
  type Workspace,
} from '../../domain/model'
import {
  deliveries,
  projectStep,
  projectFacts,
  projectOrder,
  status,
} from '../../domain/selectors'
import {
  nextDeliveryDate,
  projectDates,
  stageName,
  projectStages,
} from '../../domain/workflow'
import {
  navigate,
  openTimeline,
  openDelivery,
  ui,
  useWorkspace,
} from '../../store/workspace'

import { ProjectCheckpoint } from './ProjectActions'

const filters = [
  '在办项目',
  '阻塞',
  '交付逾期',
  '临近交付',
  '正常推进',
  '已归档',
] as const
type Filter = (typeof filters)[number]
function inFilter(p: Project, filter: Filter) {
  if (p.archived || filter === '已归档')
    return p.archived && filter === '已归档'
  if (filter === '在办项目') return true
  if (filter === '阻塞') return !!p.block
  if (filter === '正常推进') return status(p) === '正常推进'
  return projectDates(p).some((d) => {
    if (d.accepted) return false
    const days = dayGap(d.due)
    return filter === '交付逾期' ? days < 0 : days >= 0 && days <= 3
  })
}

function DeliveryWeek({ w, projects }: { w: Workspace; projects: Project[] }) {
  const ids = new Set(projects.map((p) => p.id))
  const today = new Date()
  const dates = Array.from({ length: 7 }, (_, i) => offsetDate(i, today))
  const events = deliveries(w).filter(
    (d) => ids.has(d.id) && d.due >= dates[0] && d.due <= dates[6],
  )
  return (
    <section className="deliveryWeek" aria-label="未来七天交付安排">
      <div className="portfolioSectionHead">
        <h2>
          <Icon name="calendar" />
          未来七天
        </h2>
        <button className="link" onClick={() => navigate('timeline')}>
          完整时间轴 <Icon name="arrow" />
        </button>
      </div>
      <div className="weekStrip">
        {dates.map((date, i) => {
          const items = events.filter((e) => e.due === date)
          return (
            <div className={'weekDay' + (!i ? ' today' : '')} key={date}>
              <div>
                <time dateTime={date}>{date.slice(5).replace('-', '/')}</time>
                <small>
                  {!i
                    ? '今天'
                    : '周' + '日一二三四五六'[(today.getDay() + i) % 7]}
                </small>
              </div>
              {items.length ? (
                items.map((item) => (
                  <button
                    key={item.key}
                    style={{
                      borderColor: projects.find((p) => p.id === item.id)
                        ?.color,
                    }}
                    onClick={() => openDelivery(item)}
                  >
                    <b>{item.delivery}</b>
                    <small>{item.name}</small>
                  </button>
                ))
              ) : (
                <span aria-label="无交付安排">—</span>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

export function ProjectPortfolio() {
  const w = useWorkspace((s) => s.data)
  const [filter, setFilter] = useState<Filter>('在办项目')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('priority')
  const matches = w.projects.filter((p) =>
    p.name.toLowerCase().includes(search.trim().toLowerCase()),
  )
  const list = matches
    .filter((p) => inFilter(p, filter))
    .sort((a, b) => {
      if (sort === 'progress')
        return b.progress - a.progress || projectOrder(a, b)
      if (sort === 'date')
        return (
          (nextDeliveryDate(a) || '9999').localeCompare(
            nextDeliveryDate(b) || '9999',
          ) || projectOrder(a, b)
        )
      return Number(!!b.pinned) - Number(!!a.pinned) || projectOrder(a, b)
    })
  return (
    <div className="portfolio">
      <Heading
        title="项目管理"
        action={
          <div className="portfolioActions">
            <ExampleEntry />
            <button
              onClick={() => ui({ dialog: { kind: 'project', ai: true } })}
            >
              <Icon name="spark" />
              AI 起草
            </button>
            <button
              className="primary"
              onClick={() => ui({ dialog: { kind: 'project' } })}
            >
              <Icon name="plus" />
              新建项目
            </button>
          </div>
        }
      />
      <DependencyImpact />
      <section className="portfolioList" aria-label="项目列表">
        <div className="portfolioFilters" aria-label="筛选项目">
          {filters.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f}
              <b>{matches.filter((p) => inFilter(p, f)).length}</b>
            </button>
          ))}
        </div>
        <div className="portfolioBar">
          <input
            type="search"
            aria-label="搜索项目名称"
            placeholder="搜索项目名称"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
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
        <div className="portfolioHead" aria-hidden="true">
          <span>项目 / 状态</span>
          <span>当前阶段</span>
          <span>下一步任务</span>
          <span>最近验收 / 交付</span>
        </div>
        {list.map((p) => {
          const step = projectStep(w, p),
            task = step.task,
            facts = projectFacts(w, p)
          return (
            <article
              className={
                'portfolioRow' + (p.block && !p.archived ? ' blocked' : '')
              }
              key={p.id}
              aria-label={p.name}
            >
              <div className="portfolioIdentity">
                <button
                  className="portfolioName"
                  onClick={() => ui({ drawer: { kind: 'project', id: p.id } })}
                >
                  <i className="projectDot" style={{ background: p.color }} />
                  {p.pinned && !p.archived && (
                    <span className="projectStar" title="重点项目">
                      ★
                    </span>
                  )}
                  {p.name}
                  <Icon name="chev" />
                </button>
                <Status p={p} />
                {p.block && <small className="blockReason">{p.block}</small>}
              </div>
              <div>
                <span className="mobileField">当前阶段</span>
                {p.archived ? (
                  <b>{p.stages[p.stage]}</b>
                ) : (
                  <button
                    className="link stageTimeline"
                    aria-label={p.name + ' 时间轴'}
                    onClick={() => openTimeline(p.id)}
                  >
                    {p.stages[p.stage]}
                    <Icon name="gantt" />
                  </button>
                )}
                <small>
                  第 {p.stage + 1} / {p.stages.length} 阶段
                </small>
                <span className="rowProgress">
                  <i>
                    <i
                      style={{
                        width: p.progress + '%',
                        backgroundColor: p.color,
                      }}
                    />
                  </i>
                  手填 {facts.manual}
                </span>
                <small>
                  本阶段 {facts.stage} · 验收 {facts.accepted}
                </small>
              </div>
              <div>
                <span className="mobileField">下一步任务</span>
                {task ? (
                  <>
                    <button
                      className="portfolioLink"
                      onClick={() =>
                        ui({ dialog: { kind: 'task', id: task.id } })
                      }
                    >
                      {task.title}
                    </button>
                    {!p.archived && <TaskFocus task={task} />}
                    <small>
                      {stageName(p, task.stageId) || '项目通用'} ·{' '}
                      {statusLabels[task.status]} ·{' '}
                      {priorityLabels[task.priority]}优先
                    </small>
                  </>
                ) : (
                  <>
                    {p.archived ? (
                      <small>已归档</small>
                    ) : (
                      <StepLink p={p} step={step} />
                    )}
                    {!p.archived && (
                      <button
                        className="link blue"
                        onClick={() =>
                          ui({
                            dialog: {
                              kind: 'task',
                              source: p.id,
                              stageId: projectStages(p)[p.stage].id,
                            },
                          })
                        }
                      >
                        ＋ 阶段任务
                      </button>
                    )}
                  </>
                )}
              </div>
              <div>
                <span className="mobileField">最近验收 / 交付</span>
                <ProjectCheckpoint p={p} />
              </div>
            </article>
          )
        })}
        {!list.length && (
          <div className="portfolioEmpty">
            <Icon name="folder" />
            <p>{search.trim() ? '没有匹配的项目' : '当前分类暂无项目'}</p>
            {(search || filter !== '在办项目') && (
              <button
                onClick={() => {
                  setSearch('')
                  setFilter('在办项目')
                }}
              >
                返回全部在办项目
              </button>
            )}
          </div>
        )}
      </section>
      {!!list.length && filter !== '已归档' && (
        <DeliveryWeek w={w} projects={list} />
      )}
    </div>
  )
}
