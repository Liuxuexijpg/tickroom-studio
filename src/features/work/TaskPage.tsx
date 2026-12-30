import { LinkedChecks } from '../notes/VaultTodos'
import { InboxButton } from '../worklog/DayDesk'
import { Received } from './Waiting'
import { byFollowDate, isWaiting, waitSummary } from '../../domain/waiting'
import { repeats } from '../../domain/model'
import { TaskFocus } from '../../components/TaskFocus'
import { DeleteTaskButton, openRow } from '../../components/TaskActions'
import { useState } from 'react'
import { Heading } from '../../components/Common'
import { Icon } from '../../components/Icon'
import { dateKey, dayGap } from '../../domain/dates'
import {
  itemTypes,
  priorityLabels,
  statusLabels,
  type ItemType,
  type Status,
} from '../../domain/model'
import { active } from '../../domain/selectors'
import {
  changeTaskStatus,
  matchesView,
  taskGroup,
  taskGroups,
  taskList,
  taskViews,
  type TaskView,
} from '../../domain/taskList'
import { toggleTask, ui, update, useWorkspace } from '../../store/workspace'

export function TaskPage() {
  const w = useWorkspace((s) => s.data)
  const [view, setView] = useState<TaskView>('open')
  const [selectedSource, setSource] = useState('')
  const [type, setType] = useState<ItemType | ''>('')
  const [search, setSearch] = useState('')
  const today = dateKey()
  const sources = [
    ...active(w),
    ...w.topics,
    { id: 'work', name: '工作杂活' },
    { id: 'study', name: '其他学习' },
    { id: 'life', name: '生活' },
  ]
  const source = sources.some((p) => p.id === selectedSource)
    ? selectedSource
    : ''
  const names = new Map(w.tasks.map((t) => [t.id, t.title]))
  const rows = taskList(w, source, type, search)
  const visible = rows.filter(({ task }) => matchesView(task, view, today))
  const groups =
    view === 'waiting'
      ? visible.length
        ? [
            {
              key: 'waiting',
              label: '按下次跟进日',
              items: visible.sort((a, b) => byFollowDate(a.task, b.task)),
            },
          ]
        : []
      : Object.entries(taskGroups)
          .map(([key, label]) => ({
            key,
            label,
            items: visible.filter(({ task }) => taskGroup(task, today) === key),
          }))
          .filter((g) => g.items.length)
  function create(ai = false) {
    ui({
      dialog: {
        kind: 'task',
        source: source || 'work',
        itemType: type || undefined,
        ai,
      },
    })
  }
  return (
    <div className="portfolio taskPage">
      <Heading
        title="任务清单"
        action={
          <div className="portfolioActions">
            <InboxButton />
            {!!Object.keys(w.operations || {}).length && (
              <button
                onClick={() => ui({ dialog: { kind: 'assistantInbox' } })}
              >
                助手记录
              </button>
            )}
            <button onClick={() => ui({ dialog: { kind: 'focus' } })}>
              <Icon name="clock" />
              专注计时
            </button>
            <button onClick={() => create(true)}>
              <Icon name="spark" />
              AI 起草
            </button>
            <button className="primary" onClick={() => create()}>
              <Icon name="plus" />
              新建任务
            </button>
          </div>
        }
      />
      <LinkedChecks />
      <section className="portfolioList" aria-label="我的任务">
        <div
          className="portfolioFilters"
          role="group"
          aria-label="按状态或日期查看"
        >
          {(Object.keys(taskViews) as TaskView[]).map((key) => (
            <button
              key={key}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {taskViews[key]}{' '}
              <b>
                {
                  rows.filter(({ task }) => matchesView(task, key, today))
                    .length
                }
              </b>
            </button>
          ))}
        </div>
        <div className="taskToolbar">
          <input
            type="search"
            aria-label="搜索任务、项目或阶段"
            placeholder="搜索任务说明、工作摘要、项目或阶段"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            aria-label="任务来源"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          >
            <option value="">全部来源</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            aria-label="按事项类型筛选"
            value={type}
            onChange={(e) => setType(e.target.value as ItemType | '')}
          >
            <option value="">全部类型</option>
            {Object.entries(itemTypes).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          {view !== 'done' && (
            <button
              className="aiComplete"
              disabled={!visible.length}
              onClick={() =>
                ui({
                  dialog: {
                    kind: 'complete',
                    taskIds: visible.map(({ task }) => task.id),
                  },
                })
              }
            >
              <Icon name="spark" />
              AI 完成任务
            </button>
          )}
        </div>
        {groups.map(({ key, label, items }) => (
          <section key={key} aria-label={label} className="taskSection">
            <h2 className={'taskGroupTitle ' + key}>
              {label} <small>{items.length}</small>
            </h2>
            <ul>
              {items.map(({ task, origin, stage, projectId }) => {
                const context = origin + ' · ' + task.title
                return (
                  <li
                    key={task.id}
                    className={'inboxRow' + (task.done ? ' finished' : '')}
                    onClick={(e) =>
                      openRow(e, () =>
                        ui({ dialog: { kind: 'task', id: task.id } }),
                      )
                    }
                  >
                    <input
                      type="checkbox"
                      checked={task.done}
                      aria-label={(task.done ? '重新打开 ' : '完成 ') + context}
                      onChange={() => toggleTask(task.id)}
                    />
                    <div className="inboxTitle">
                      <button
                        className="portfolioLink"
                        onClick={() =>
                          ui({ dialog: { kind: 'task', id: task.id } })
                        }
                      >
                        {task.title}
                      </button>
                      <TaskFocus task={task} />
                      <Received task={task} />
                      {isWaiting(task) && (
                        <div className="waitText">
                          {waitSummary(task, today)}
                        </div>
                      )}
                      <div className="taskOrigin">
                        {projectId ? (
                          <button
                            className="link"
                            onClick={() =>
                              ui({ drawer: { kind: 'project', id: projectId } })
                            }
                          >
                            {origin}
                          </button>
                        ) : (
                          <span>{origin}</span>
                        )}
                        {stage && <span> / {stage}</span>}
                        {task.parentId && names.has(task.parentId) && (
                          <span> · 步骤 / {names.get(task.parentId)}</span>
                        )}
                        {task.plannedFor && !task.done && (
                          <span className="blue">
                            {' '}
                            · 计划 {task.plannedFor}
                            {task.plannedTime
                              ? ' ' +
                                task.plannedTime +
                                (task.plannedEnd ? '–' + task.plannedEnd : '')
                              : ''}
                          </span>
                        )}
                        {task.mutedInFamily && <span> · 已暂停个人提醒</span>}
                        {task.practice && (
                          <span> · {task.practice.day} 学习日报</span>
                        )}
                      </div>
                    </div>
                    <div className="taskTags">
                      <span>{itemTypes[task.itemType || 'task']}</span>
                      <span className={'priority ' + task.priority}>
                        {priorityLabels[task.priority]}优先
                      </span>
                    </div>
                    <div className="inboxStatus">
                      {task.done ? (
                        <span>已完成</span>
                      ) : (
                        <select
                          disabled={!!task.dependencyHold}
                          aria-label={'执行状态 ' + context}
                          value={task.status}
                          onChange={(e) => {
                            const next = e.target.value as Status
                            if (next === 'waiting')
                              ui({
                                dialog: {
                                  kind: 'task',
                                  id: task.id,
                                  enterWaiting: true,
                                },
                              })
                            else
                              update((w) => changeTaskStatus(w, task.id, next))
                          }}
                        >
                          {Object.entries(statusLabels).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="inboxDate">
                      <time
                        dateTime={
                          (task.done ? task.completedOn : task.due) || undefined
                        }
                      >
                        {(task.done ? task.completedOn : task.due) ||
                          (task.done
                            ? '日期未记录'
                            : task.plannedFor
                              ? '无截止日'
                              : '未排期')}
                      </time>
                      {!task.done && (task.time || task.repeat) && (
                        <small>
                          {[task.time, task.repeat && repeats[task.repeat]]
                            .filter(Boolean)
                            .join(' · ')}
                        </small>
                      )}
                      {key === 'overdue' && (
                        <small className="red">
                          逾期 {-dayGap(task.due, today)} 天
                        </small>
                      )}
                    </div>
                    <DeleteTaskButton id={task.id} title={task.title} />
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        {!groups.length && (
          <div className="portfolioEmpty">
            <Icon name="list" />
            <p>当前视图没有匹配的任务。</p>
            {(source || type || search || view !== 'open') && (
              <button
                onClick={() => {
                  setSource('')
                  setType('')
                  setSearch('')
                  setView('open')
                }}
              >
                查看全部待办
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
