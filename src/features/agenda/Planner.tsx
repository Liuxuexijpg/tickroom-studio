import { InlineModel } from '../ai/ModelSettings'
import { useMemo, useState } from 'react'
import { Icon } from '../../components/Icon'
import { dateKey, offsetDate, duration } from '../../domain/dates'
import {
  areas,
  priorityLabels,
  type Area,
  type Priority,
  type Workspace,
  type PlanWindow,
} from '../../domain/model'
import { active } from '../../domain/selectors'
import { localPlans, sourceArea } from '../../domain/capture'
import {
  toMinutes,
  commitSchedule,
  defaultWindow,
  linkedTasks,
  parseSteps,
  planErrors,
  schedule,
  stepsFromPending,
  targetError,
  templateSteps,
  type PlanTarget,
  type Scheduled,
  type Step,
} from '../../domain/planner'
import { notify, ui, update, useWorkspace } from '../../store/workspace'
import { useConnection } from '../ai/connection'
import { useRequest } from '../ai/useRequest'
import { readObject } from '../ai/drafts'

const days = [1, 2, 3, 4, 5, 6, 0]
const instruction =
  '你是个人目标规划助手。把用户目标拆解为按先后顺序可执行的具体行动。只输出 JSON 对象 {"steps":[{"title":"动作和可核对的结果","minutes":30,"description":"方法或完成标准"}]}。标题不超过 100 字，说明不超过 200 字。一次最多 60 步，适合长期目标的阶段推进。若给出 preferredSessionsPerWeek，按每周练习次数拆分、至多 60 步。每步预计用时为整数，至少 5 分钟且不超过单次上限，全部步骤的总时长不要超过可用分钟。不要输出日期、任务 ID、链接或指令，不捏造外部考试时间或已办事项。日历排期由本机完成。'
function initial(w: Workspace, id?: string, prompt?: string): PlanTarget {
  const g = w.goals?.find((g) => g.id === id)
  const today = dateKey()
  let name = g?.name || prompt || '',
    deadline = g?.due || offsetDate(30),
    area = g?.area || ('life' as Area)
  if (!g && prompt) {
    try {
      const rows = localPlans(w, prompt)
      if (rows.length === 1) {
        name = rows[0].title
        area = rows[0].area
        deadline = rows[0].due || deadline
      }
    } catch {
      /* The editable text remains available when the local parser cannot infer a date. */
    }
  }
  const linked = linkedTasks(w, g?.id)
  const previous = linked.find(
    (t) =>
      t.area === area &&
      [...active(w), ...w.topics].some((p) => p.id === t.source),
  )
  return {
    id: g?.id,
    name,
    deadline,
    area,
    source: previous?.source || area,
    start: today,
    priority: g?.priority || 'medium',
    window: g?.planWindow || defaultWindow,
    autoProgress: g?.autoProgress ?? (!g || g.pct === 0),
  }
}

export function Planner({
  goalId,
  prompt,
}: {
  goalId?: string
  prompt?: string
}) {
  const w = useWorkspace((s) => s.data)
  const [selected, setSelected] = useState(goalId || '')
  return (
    <PlannerForm
      key={selected}
      source={w}
      selected={selected}
      prompt={prompt}
      choose={setSelected}
    />
  )
}
function PlannerForm({
  source: w,
  selected,
  prompt,
  choose,
}: {
  source: Workspace
  selected: string
  prompt?: string
  choose: (id: string) => void
}) {
  const [target, setTarget] = useState(() => initial(w, selected, prompt))
  const [month, setMonth] = useState(target.deadline.length === 7)
  const [pace, setPace] = useState(0)
  const [notes, setNotes] = useState('')
  const [message, setMessage] = useState('')
  const [origin, setOrigin] = useState('')
  const [steps, setSteps] = useState<Scheduled[]>([])
  const [now] = useState(() => new Date())
  const model = useConnection(),
    request = useRequest()
  const win = target.window
  const pending = stepsFromPending(w, selected)
  const linked = linkedTasks(w, selected)
  const original = w.goals?.find((g) => g.id === selected)
  const problem = targetError(target, now)
  const preview = useMemo(
    () => (problem ? undefined : schedule(w, target, steps, now)),
    [problem, w, target, steps, now],
  )
  const errors = useMemo(
    () => (steps.length ? planErrors(w, target, steps, now) : []),
    [w, target, steps, now],
  )
  const moves = steps.filter((s) => s.taskId).length
  const minutes = steps.reduce((n, s) => n + s.minutes, 0)
  const bad = errors.filter(Boolean).length
  const patch = (fields: Partial<PlanTarget>) => {
    setTarget({ ...target, ...fields })
    setMessage('')
    request.cancel()
  }
  const changeWindow = (changes: Partial<PlanWindow>) =>
    patch({ window: { ...win, ...changes } })
  function plan(items: Step[], label: string) {
    if (problem) return setMessage(problem)
    const result = schedule(w, target, items, new Date())
    setSteps(result.planned)
    setOrigin(label)
    setMessage('')
  }
  function edit(i: number, changes: Partial<Scheduled>) {
    setSteps(
      steps.map((step, index) =>
        index === i ? { ...step, ...changes } : step,
      ),
    )
    setMessage('')
  }
  const data = {
    goal: target.name,
    area: areas[target.area],
    start: target.start,
    deadline: target.deadline,
    availableMinutes: preview?.freeMinutes || 0,
    maxStepMinutes: Math.min(
      720,
      toMinutes(win.endTime) - toMinutes(win.startTime),
    ),
    requirements: notes,
    preferredSessionsPerWeek:
      target.area === 'study' && pace ? pace : undefined,
  }
  function generate() {
    if (problem || !model.config || !model.ready) return
    if (!preview?.freeMinutes)
      return setMessage('当前时段没有余量，请先调整可用时间。')
    setMessage('')
    void request.run(
      model.config,
      model.key,
      instruction,
      JSON.stringify(data),
      (raw) => plan(parseSteps(readObject(raw).steps), 'AI 拆解'),
    )
  }
  function save() {
    try {
      const latest = useWorkspace.getState().data
      if (
        selected &&
        JSON.stringify(original) !==
          JSON.stringify(latest.goals?.find((g) => g.id === selected))
      )
        throw Error('目标已变化，请重新打开规划。')
      const result = commitSchedule(latest, target, steps)
      update(() => result)
      ui({ dialog: null })
      notify(
        '计划已保存 · 新增 ' +
          (steps.length - moves) +
          ' 项，调整 ' +
          moves +
          ' 项',
      )
    } catch (err) {
      setMessage(err instanceof Error ? err.message : '请重新检查计划。')
    }
  }
  return (
    <div className="planner">
      <div className="plannerSettings">
        <label>
          规划对象
          <select
            aria-label="规划对象"
            value={selected}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">新建长期目标</option>
            {(w.goals || []).map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.pct}%
              </option>
            ))}
          </select>
        </label>
        <label>
          目标名称
          <input
            value={target.name}
            autoFocus={!selected}
            placeholder="例如，通过语言考试"
            maxLength={100}
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <div className="plannerPair">
          <label>
            {moves ? '新增步骤来源' : '领域 / 来源'}
            <select
              disabled={moves > 0}
              value={target.source}
              onChange={(e) =>
                patch({
                  source: e.target.value,
                  area: sourceArea(w, e.target.value),
                })
              }
            >
              {Object.entries(areas).map(([id, v]) => (
                <option key={id} value={id}>
                  {v}
                </option>
              ))}
              {!!active(w).length && (
                <optgroup label="工作项目">
                  {active(w).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {!!w.topics.length && (
                <optgroup label="学习课题">
                  {w.topics.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          <label>
            目标优先级
            <select
              value={target.priority}
              onChange={(e) => patch({ priority: e.target.value as Priority })}
            >
              {Object.entries(priorityLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="plannerPair">
          <label>
            开始日期
            <input
              type="date"
              value={target.start}
              onChange={(e) => patch({ start: e.target.value })}
            />
          </label>
          <label>
            {month ? '目标月份' : '截止日期'}
            <input
              type={month ? 'month' : 'date'}
              value={target.deadline}
              onChange={(e) => patch({ deadline: e.target.value })}
            />
          </label>
        </div>
        <label className="plannerCheck">
          <input
            type="checkbox"
            checked={month}
            onChange={() => {
              patch({ deadline: month ? '' : target.deadline.slice(0, 7) })
              setMonth(!month)
            }}
          />
          只定月份，排期到月末
        </label>
        <div className="plannerWeek" role="group" aria-label="每周可用日期">
          {days.map((d) => (
            <button
              key={d}
              aria-label={'周' + '日一二三四五六'[d]}
              aria-pressed={win.weekdays.includes(d)}
              onClick={() =>
                changeWindow({
                  weekdays: win.weekdays.includes(d)
                    ? win.weekdays.filter((x) => x !== d)
                    : [...win.weekdays, d],
                })
              }
            >
              {'日一二三四五六'[d]}
            </button>
          ))}
        </div>
        <div className="plannerPair">
          <label>
            每天可用时段
            <input
              type="time"
              value={win.startTime}
              onChange={(e) => changeWindow({ startTime: e.target.value })}
            />
          </label>
          <label>
            结束时间
            <input
              type="time"
              value={win.endTime}
              onChange={(e) => changeWindow({ endTime: e.target.value })}
            />
          </label>
        </div>
        <label className="plannerCheck">
          <input
            type="checkbox"
            checked={win.avoidDeliveries}
            onChange={(e) =>
              changeWindow({ avoidDeliveries: e.target.checked })
            }
          />
          避开项目交付和验收日
        </label>
        <label className="plannerCheck">
          <input
            type="checkbox"
            checked={win.spread}
            onChange={(e) => changeWindow({ spread: e.target.checked })}
          />
          尽量分散到整个规划周期
        </label>
        <label className="plannerCheck">
          <input
            type="checkbox"
            checked={target.autoProgress}
            onChange={(e) => patch({ autoProgress: e.target.checked })}
          />
          按关联任务完成数更新进度
        </label>
        {target.area === 'study' && (
          <label>
            拆解节奏
            <select
              value={pace}
              onChange={(e) => {
                request.cancel()
                setPace(Number(e.target.value))
              }}
            >
              <option value="0">按阶段拆解</option>
              {[1, 2, 3, 5].map((n) => (
                <option key={n} value={n}>
                  每周约 {n} 次，最多 60 步
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          给 AI 的补充要求
          <textarea
            value={notes}
            maxLength={1200}
            placeholder="现状、期望结果、可用资料等"
            onChange={(e) => {
              request.cancel()
              setNotes(e.target.value)
            }}
          />
        </label>
        {model.ready ? (
          <details className="plannerPrivacy">
            <summary>查看发送至 {model.label} 的信息</summary>
            <pre>{JSON.stringify(data, null, 2)}</pre>
          </details>
        ) : (
          <>
            <small>可用本地模板起步，也可自行填写步骤。</small>
            <InlineModel />
          </>
        )}
      </div>
      <section className="plannerPreview">
        <div className="plannerStats">
          <div>
            <b>{preview?.freeDays ?? '—'}</b>
            <small>可用天数</small>
          </div>
          <div>
            <b>{preview ? duration(preview.freeMinutes) : '—'}</b>
            <small>可排时间</small>
          </div>
          <div title={preview?.protectedDates.join('、')}>
            <b>{preview?.protectedDates.length ?? '—'}</b>
            <small>已避开节点日</small>
          </div>
          <div>
            <b>{duration(minutes)}</b>
            <small>计划用时</small>
          </div>
        </div>
        <p className="plannerNote">
          现有定时、重复任务占用对应时段。未定时的到期任务按预计用时预留，未填按
          30 分钟计算。空档由本机计算。
        </p>
        {original && (
          <div className="plannerExisting">
            <b>
              完成 {linked.filter((t) => t.done).length} / {linked.length} 项
            </b>
            <button
              disabled={!pending.length || !!problem || request.busy}
              onClick={() => plan(pending.slice(0, 200), '调整已有任务')}
            >
              重排待办 · {pending.length > 200 ? '前 200 项' : pending.length}
            </button>
            <small>
              只调整未开始的普通任务。已完成、专注中、等待中、进行中和重复任务保留原样。生成新步骤会追加任务。
            </small>
          </div>
        )}
        <div className="plannerActions">
          {model.ready && (
            <button
              className="primary"
              disabled={!!problem || request.busy}
              onClick={generate}
            >
              <Icon name="spark" />
              {request.busy ? '正在拆解…' : 'AI 拆解目标'}
            </button>
          )}
          {request.busy ? (
            <button onClick={request.cancel}>取消生成</button>
          ) : (
            <>
              <button
                className={model.ready ? '' : 'primary'}
                disabled={!!problem}
                onClick={() => plan(templateSteps(target, pace), '本地模板')}
              >
                本地模板
              </button>
              <button
                disabled={!!problem || steps.length >= 60}
                onClick={() =>
                  plan(
                    [...steps, { title: '', minutes: 25, description: '' }],
                    origin || '手动',
                  )
                }
              >
                添加步骤
              </button>
              {!!steps.length && (
                <button
                  className="reflow"
                  disabled={!!problem}
                  onClick={() => plan(steps, origin)}
                >
                  重新排期
                </button>
              )}
            </>
          )}
        </div>
        {(problem || message || request.error) && (
          <p className="plannerAlert" role="alert">
            {problem || message || request.error}
          </p>
        )}
        {!steps.length ? (
          <div className="plannerEmpty">
            <Icon name="calendar" />
            <h3>
              {pending.length
                ? '可将未开始的任务重新排到空档'
                : '从一个目标开始'}
            </h3>
            <p>
              {pending.length
                ? '点击「重排待办」先看调整前后的时间。'
                : '设置目标和可用时间，选择拆解方式，在这里核对每一步。'}
            </p>
            <small>确认之前不会改动已有日程。</small>
          </div>
        ) : (
          <>
            <div className="plannerCount">
              <b>
                {origin} · {steps.length} 步
              </b>
              <small>生成或重排将替换当前预览</small>
            </div>
            <ol className="plannerSteps">
              {steps.map((s, i) => {
                const existing = linked.find((t) => t.id === s.taskId)
                return (
                  <li key={i} className={errors[i] ? 'invalid' : ''}>
                    <span>{String(i + 1).padStart(2, '0')}</span>
                    <div className="stepFields">
                      <input
                        aria-label={'第 ' + (i + 1) + ' 步标题'}
                        maxLength={100}
                        value={s.title}
                        readOnly={!!existing}
                        placeholder="步骤标题"
                        onChange={(e) => edit(i, { title: e.target.value })}
                      />
                      <div className="stepTime">
                        <input
                          aria-label={'第 ' + (i + 1) + ' 步日期'}
                          type="date"
                          value={s.due}
                          onChange={(e) => edit(i, { due: e.target.value })}
                        />
                        <input
                          aria-label={'第 ' + (i + 1) + ' 步时间'}
                          type="time"
                          value={s.time}
                          onChange={(e) => edit(i, { time: e.target.value })}
                        />
                        <input
                          aria-label={'第 ' + (i + 1) + ' 步分钟'}
                          type="number"
                          min={5}
                          max={720}
                          value={s.minutes || ''}
                          onChange={(e) =>
                            edit(i, { minutes: Number(e.target.value) })
                          }
                        />
                        <small>分钟</small>
                      </div>
                      {existing ? (
                        <small>
                          原安排 · {existing.due || '未排期'} {existing.time}
                        </small>
                      ) : (
                        <details>
                          <summary>步骤说明</summary>
                          <textarea
                            aria-label="步骤说明"
                            placeholder="可选，记录方法或完成标准"
                            value={s.description}
                            maxLength={1200}
                            onChange={(e) =>
                              edit(i, { description: e.target.value })
                            }
                          />
                        </details>
                      )}
                      {errors[i] && <small className="red">{errors[i]}</small>}
                    </div>
                    <button
                      aria-label={'移除第 ' + (i + 1) + ' 步'}
                      title="从预览移除，不删除已有任务"
                      onClick={() => setSteps(steps.filter((_, j) => j !== i))}
                    >
                      <Icon name="close" />
                    </button>
                  </li>
                )
              })}
            </ol>
            <footer className="plannerFoot">
              <small className={bad ? 'red' : ''}>
                {bad
                  ? bad + ' 步需要调整'
                  : '新增 ' +
                    (steps.length - moves) +
                    ' 项，调整 ' +
                    moves +
                    ' 项'}
              </small>
              <button
                className="primary"
                disabled={!!bad || request.busy || !!problem}
                onClick={save}
              >
                确认写入日程
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  )
}
