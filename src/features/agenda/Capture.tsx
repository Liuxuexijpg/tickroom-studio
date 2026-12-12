import { useState } from 'react'
import { Icon } from '../../components/Icon'
import {
  areas,
  itemTypes,
  repeats,
  priorityLabels,
  type Priority,
} from '../../domain/model'
import { dateKey } from '../../domain/dates'
import { active } from '../../domain/selectors'
import {
  commandDialog,
  applyPlans,
  kinds,
  localPlans,
  planIssue,
  preparePlans,
  sourceArea,
  type Plan,
} from '../../domain/capture'
import {
  ui,
  update,
  useWorkspace,
  notify,
  navigate,
} from '../../store/workspace'
import { useConnection } from '../ai/connection'
import { readObject } from '../ai/drafts'
import { useRequest } from '../ai/useRequest'

const instruction =
  '把用户的安排拆成独立事项。只返回 JSON {"items":[{"title":"事项名称","kind":"task","area":"work","source":"","due":"","priority":"medium","time":"","repeat":"","itemType":"task","deliverable":"","criteria":""}]}。最多20条，标题去除时间信息，不超过60字。kind 为 task 具体动作、goal 长期目标或 milestone 项目验收节点。milestone 提取交付物 deliverable 和通过条件 criteria，未提供留空。工作任务根据内容填写 itemType 为 task 普通、bid 投标、requirement 需求、test 测试、bug 缺陷或 fix 整改。area 按 work 工作、study 学习、life 生活分类。source 只填用户明确提及的项目或课题全名，否则空字符串。priority 用 high/medium/low，验收节点为 high。due 用 YYYY-MM-DD，无日期留空，只指定月份用 goal 和 YYYY-MM，某月之前用上月最后一天。仅 task 设置 time（24小时 HH:mm）和 repeat（daily/weekly/monthly/weekdays），未指定填空字符串，重复事项填首次日期。工作日指周一到周五，不得编造日期或增加用户未要求的事项。'

function PlanRow({
  p,
  index,
  change,
  remove,
}: {
  p: Plan
  index: number
  change: (p: Plan) => void
  remove: () => void
}) {
  const w = useWorkspace((s) => s.data)
  const updateRow = (fields: Partial<Plan>) => change({ ...p, ...fields })
  const [month, setMonth] = useState(p.due.length === 7)
  const issue = planIssue(w, p)
  const options =
    p.kind === 'goal'
      ? []
      : p.kind === 'task'
        ? [...active(w), ...w.topics]
        : active(w)
  return (
    <div className="planRow">
      <div className="planTitle">
        <span>{index + 1}</span>
        <input
          aria-label="事项名称"
          maxLength={p.kind === 'milestone' ? 60 : 100}
          value={p.title}
          onChange={(e) => updateRow({ title: e.target.value })}
        />
        <button type="button" aria-label="移除此项" onClick={remove}>
          <Icon name="close" />
        </button>
      </div>
      <div className="planFields">
        <label>
          类型
          <select
            value={p.kind}
            onChange={(e) => {
              const kind = e.target.value as Plan['kind']
              const project = active(w).find((x) => x.id === p.source)
              setMonth(kind === 'goal' && p.due.length === 7)
              updateRow({
                kind,
                source:
                  kind === 'milestone'
                    ? project?.id || ''
                    : kind === 'goal'
                      ? p.area
                      : p.source || p.area,
                area: kind === 'milestone' ? 'work' : p.area,
                priority: kind === 'milestone' ? 'high' : p.priority,
                due: kind !== 'goal' && p.due.length === 7 ? '' : p.due,
                time: '',
                repeat: '',
              })
            }}
          >
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          {p.kind === 'milestone' ? '所属项目' : '分类 / 来源'}
          <select
            value={p.source}
            onChange={(e) =>
              updateRow({
                source: e.target.value,
                area: sourceArea(w, e.target.value),
              })
            }
          >
            {p.kind === 'milestone' ? (
              <option value="">选择项目</option>
            ) : (
              Object.entries(areas).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))
            )}
            {options.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          优先级
          <select
            value={p.priority}
            disabled={p.kind === 'milestone'}
            onChange={(e) =>
              updateRow({ priority: e.target.value as Priority })
            }
          >
            {Object.entries(priorityLabels).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {p.kind === 'goal' && (
          <label>
            精度
            <select
              value={month ? 'month' : 'date'}
              onChange={() => {
                setMonth(!month)
                updateRow({ due: month ? '' : p.due.slice(0, 7) })
              }}
            >
              <option value="date">具体日期</option>
              <option value="month">只定月份</option>
            </select>
          </label>
        )}
        <label className="planDate">
          {month && p.kind === 'goal' ? '月份' : p.repeat ? '首次日期' : '日期'}
          <input
            type={month && p.kind === 'goal' ? 'month' : 'date'}
            value={p.due}
            onChange={(e) => updateRow({ due: e.target.value })}
          />
        </label>
        {p.kind === 'task' && (
          <>
            <label>
              提醒时间
              <input
                type="time"
                value={p.time}
                onChange={(e) => updateRow({ time: e.target.value })}
              />
            </label>
            <label>
              重复
              <select
                value={p.repeat}
                onChange={(e) =>
                  updateRow({ repeat: e.target.value as Plan['repeat'] })
                }
              >
                <option value="">不重复</option>
                {Object.entries(repeats).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {p.kind === 'milestone' && (
        <div className="planExtra">
          <label>
            交付物
            <input
              maxLength={150}
              value={p.deliverable}
              onChange={(e) => updateRow({ deliverable: e.target.value })}
              placeholder="填写本次交付的材料"
            />
          </label>
          <label>
            通过条件
            <input
              maxLength={1500}
              value={p.criteria}
              onChange={(e) => updateRow({ criteria: e.target.value })}
              placeholder="可选"
            />
          </label>
        </div>
      )}
      {p.kind === 'task' && p.area === 'work' && (
        <div className="planType">
          <span>事项类型</span>
          {Object.entries(itemTypes).map(([value, label]) => (
            <button
              key={value}
              aria-pressed={value === p.itemType}
              onClick={() => updateRow({ itemType: value as Plan['itemType'] })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {issue && <small className="red">{issue}</small>}
    </div>
  )
}

export function Capture({
  modal = false,
  onAdded,
}: {
  modal?: boolean
  onAdded?: () => void
}) {
  const w = useWorkspace((s) => s.data)
  const connection = useConnection()
  const request = useRequest()
  const [text, setText] = useState('')
  const [rows, setRows] = useState<{ id: string; plan: Plan }[]>([])
  const [error, setError] = useState('')
  function preview(plans: Plan[]) {
    setRows(plans.map((plan) => ({ id: crypto.randomUUID(), plan })))
  }
  function organize(local = false) {
    if (!text.trim()) return
    setError('')
    request.cancel()
    const dialog = commandDialog(text)
    if (dialog) {
      setText('')
      if (dialog.kind === 'planner' && dialog.prompt) {
        const goals = w.goals?.filter((g) => g.name === dialog.prompt)
        if (goals?.length === 1) dialog.goalId = goals[0].id
      }
      return ui({ dialog })
    }
    if (!local && connection.ready && connection.config) {
      void request.run(
        connection.config,
        connection.key,
        instruction,
        JSON.stringify({ today: dateKey(), input: text.trim() }),
        (result) => preview(preparePlans(w, readObject(result).items)),
      )
    } else {
      try {
        preview(localPlans(w, text))
      } catch (e) {
        setError(e instanceof Error ? e.message : '请检查输入')
      }
    }
  }
  const valid = rows.length > 0 && rows.every((x) => !planIssue(w, x.plan))
  function confirm() {
    if (!valid) return
    update((data) =>
      applyPlans(
        data,
        rows.map((x) => x.plan),
      ),
    )
    setText('')
    setRows([])
    if (modal) ui({ dialog: null })
    onAdded?.()
    notify('已加入总日程 · ' + rows.length + ' 项')
  }
  return (
    <section className={'captureBox ' + (modal ? 'inlineCapture' : 'surface')}>
      <div className="captureLine">
        <Icon name="spark" />
        <textarea
          aria-label="描述安排"
          rows={modal ? 3 : 1}
          value={text}
          maxLength={2000}
          autoFocus={modal}
          disabled={request.busy || !!rows.length}
          placeholder={
            modal
              ? '描述目标或任务，也可以说「帮我规划明年 5 月考完英语」「写周报」「开始 25 分钟专注」'
              : '试试「周五提交测试报告，每周六上午 9 点整理房间」'
          }
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              organize()
            }
          }}
        />
        {request.busy ? (
          <button onClick={request.cancel}>取消</button>
        ) : (
          !rows.length && (
            <button
              className="primary"
              onClick={() => organize()}
              disabled={!text.trim()}
            >
              {connection.ready ? 'AI 整理' : '整理安排'}
              <Icon name="arrow" />
            </button>
          )
        )}
      </div>
      <div className="captureHint">
        <small>
          {connection.ready
            ? '点击整理或按回车，仅向 ' +
              connection.label +
              ' 发送输入内容和今天的日期。'
            : '本地规则 · 逗号或换行分隔，确认后才会写入。'}
        </small>
        {connection.ready ? (
          <button
            className="link"
            disabled={!!rows.length || request.busy || !text.trim()}
            onClick={() => organize(true)}
          >
            仅本地整理
          </button>
        ) : (
          <button className="link" onClick={() => navigate('settings')}>
            连接 AI
          </button>
        )}
      </div>
      {modal && !rows.length && (
        <div className="actions captureShortcuts">
          <button
            onClick={() => ui({ dialog: { kind: 'planner', prompt: text } })}
          >
            智能规划
          </button>
          <button onClick={() => ui({ dialog: { kind: 'project', ai: true } })}>
            起草项目
          </button>
          <button onClick={() => ui({ dialog: { kind: 'focus', ai: true } })}>
            开始专注
          </button>
          <button onClick={() => ui({ dialog: { kind: 'complete' } })}>
            完成任务
          </button>
          <button
            onClick={() => ui({ dialog: { kind: 'report', type: 'daily' } })}
          >
            写日报
          </button>
          <button
            onClick={() => ui({ dialog: { kind: 'report', type: 'weekly' } })}
          >
            写周报
          </button>
        </div>
      )}
      {(error || request.error) && (
        <p role="alert" className="red">
          {error || request.error}
        </p>
      )}
      {!!rows.length && (
        <div className="planReview">
          <h3>核对安排 · {rows.length} 项</h3>
          {rows.map(({ id, plan }, i) => (
            <PlanRow
              key={id}
              p={plan}
              index={i}
              change={(p) =>
                setRows(rows.map((x) => (x.id === id ? { id, plan: p } : x)))
              }
              remove={() => setRows(rows.filter((x) => x.id !== id))}
            />
          ))}
          <div className="captureHint">
            <small>
              {window.tickroom
                ? '在系统托盘运行时也可提醒，退出后暂停。'
                : '提醒仅在工作台打开时显示。'}
              完成重复任务后生成下一次。
            </small>
            <div className="actions">
              <button onClick={() => setRows([])}>返回修改</button>
              <button disabled={!valid} className="primary" onClick={confirm}>
                确认添加 {rows.length} 项
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
