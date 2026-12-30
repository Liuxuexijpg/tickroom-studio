import { useRef, useState, type FormEvent } from 'react'
import { ExperienceIntro } from './Experience'
import type { Experience } from '../../domain/model'
import { reschedule, receipt, commitment } from '../../domain/delivery'
import { same } from '../../domain/cloud'
import { active } from '../../domain/selectors'
import { dateKey } from '../../domain/dates'
import type { Project } from '../../domain/model'
import {
  workflows,
  projectStages,
  saveProject,
  stageSuggestion,
  type StageRow,
} from '../../domain/workflow'
import {
  useWorkspace,
  update,
  ui,
  notify,
  confirmWrite,
} from '../../store/workspace'
import { Prompt } from '../ai/Prompt'
import { projectDraft } from '../ai/drafts'

const colors = [
  '#5b8cff',
  '#22c39a',
  '#ff8a4c',
  '#9771e8',
  '#e7698d',
  '#2ca9cb',
  '#da9c32',
]
function nextColor() {
  const used = active(useWorkspace.getState().data)
  const count = (color: string) => used.filter((p) => p.color === color).length
  return [...colors].sort((a, b) => count(a) - count(b))[0]
}
const newStage = (name: string): StageRow => ({ id: crypto.randomUUID(), name })
export function ProjectEditor({
  id,
  ai,
  prompt,
}: {
  id?: string
  ai?: boolean
  prompt?: string
}) {
  const project = useWorkspace((s) => s.data.projects.find((p) => p.id === id))
  const [original] = useState(project)
  const [experience, setExperience] = useState<Experience>(
    project?.experience || {},
  )
  const [color, setColor] = useState(() => project?.color || nextColor())
  const [start, setStart] = useState(project?.start || dateKey())
  const [name, setName] = useState(project?.name || '')
  const [delivery, setDelivery] = useState(project?.delivery || '')
  const [due, setDue] = useState(project?.due || '')
  const tasks = useWorkspace((s) => s.data.tasks)
  const changing =
    !!project &&
    (!!project.due || !!project.dueChanges?.length) &&
    due !== project.due
  const signed = project && receipt(project)
  const templates = useWorkspace((s) => s.data.templates)
  const customTemplates = Object.entries(templates || {}).map(
    ([id, definition]) => ({ ...definition, id }),
  )
  const [template, setTemplate] = useState(id ? 'existing' : 'contract')
  const [stages, setStages] = useState<StageRow[]>(() =>
    project ? projectStages(project) : workflows[0].stages.map(newStage),
  )
  const [current, setCurrent] = useState(stages[project?.stage || 0].id)
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState('')
  const dueRef = useRef<HTMLInputElement>(null),
    deliveryRef = useRef<HTMLInputElement>(null)
  const currentName = stages.find((s) => s.id === current)?.name || ''
  function applyTemplate(key: string) {
    const selected = [...workflows, ...customTemplates].find(
      (w) => w.id === key,
    )
    if (!selected) return
    const next = selected.stages.map(
      (name) => stages.find((s) => s.name === name) || newStage(name),
    )
    setTemplate(key)
    setStages(next)
    setError('')
    if (!next.some((s) => s.id === current)) setCurrent(next[0].id)
    setExpanded(key === 'custom')
  }
  function changeStages(next: StageRow[]) {
    setStages(next)
    setTemplate('edited')
    setError('')
    if (!next.some((s) => s.id === current)) {
      const oldIndex = stages.findIndex((s) => s.id === current)
      setCurrent(next[Math.min(oldIndex, next.length - 1)]?.id || '')
    }
  }
  function move(index: number, offset: number) {
    const next = [...stages]
    ;[next[index], next[index + offset]] = [next[index + offset], next[index]]
    changeStages(next)
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const value = (key: string) => String(form.get(key) || '').trim()
    const names = stages.map((s) => s.name.trim())
    if (names.some((n) => !n) || new Set(names).size !== names.length) {
      setExpanded(true)
      setError('请为每个阶段填写不同的名称。')
      return
    }
    if (!!value('due') !== !!value('delivery')) {
      const input = value('due') ? deliveryRef.current : dueRef.current
      input?.setCustomValidity('请同时填写交付物和交付日期')
      input?.reportValidity()
      return
    }
    if (id && (!project || !same(original, project) || project.archived))
      return notify('项目已更改，请先核对最新版')
    if (
      project &&
      signed &&
      (delivery.trim() !== project.delivery || project.due !== due)
    )
      return notify('请先在项目详情撤销签收，再更改交付物或日期')
    if (changing && !value('reason')) return notify('请说明交付调整原因')
    const next: Project = {
      ...project,
      dueChanges: project
        ? reschedule(project, due, value('reason'))
        : undefined,
      experience: Object.values(experience).some(Boolean)
        ? experience
        : undefined,
      id: id || crypto.randomUUID(),
      name: value('name'),
      stages: names,
      stageIds: stages.map((s) => s.id),
      stage: stages.findIndex((s) => s.id === current),
      color,
      progress: Number(value('progress')),
      start: value('start'),
      block: value('block'),
      delivery: value('delivery'),
      due: value('due'),
      archived: project?.archived ?? false,
    }
    update((w) => saveProject(w, next, !!id))
    ui({ dialog: null, drawer: { kind: 'project', id: next.id } })
    void confirmWrite((w) =>
      w.projects.some(
        (p) => p.id === next.id && p.name === next.name && p.due === next.due,
      ),
    ).then(
      () => notify('项目已保存'),
      (e: Error) => notify(e.message),
    )
  }
  function archive() {
    if (!project) return
    const w = useWorkspace.getState().data
    if (
      w.timer.source === id &&
      ['running', 'paused'].includes(w.timer.phase)
    ) {
      notify('请先结束该项目的专注')
      return
    }
    update((w) => ({
      ...w,
      projects: w.projects.map((p) =>
        p.id === id ? { ...p, archived: true, pinned: undefined } : p,
      ),
      timer:
        w.timer.source === id
          ? {
              ...w.timer,
              source:
                active(w).find((p) => p.id !== id)?.id ||
                w.topics[0]?.id ||
                'work',
            }
          : w.timer,
    }))
    ui({ drawer: null, dialog: null })
    notify('已归档，可在已归档列表中恢复')
  }
  return (
    <form
      onSubmit={save}
      onInput={() => {
        dueRef.current?.setCustomValidity('')
        deliveryRef.current?.setCustomValidity('')
      }}
    >
      {!id && (
        <Prompt
          label="AI 起草项目"
          initialOpen={ai}
          initialText={prompt}
          scope="指令、当前日期及已选流程"
          placeholder="例如：为医院设备巡检系统制定从投标到分期验收的项目流程"
          instruction="根据指令起草软件项目。仅返回 JSON 对象，字段 name、stages（阶段名称数组）、delivery、due。以选定流程为参考。交付计划需要同时提供交付物和 YYYY-MM-DD 日期，未约定完整计划时两项都留空。"
          context={{ today: dateKey(), stages: stages.map((s) => s.name) }}
          accept={(text) => {
            const draft = projectDraft(text)
            const rows = draft.stages.map(newStage)
            setName(draft.name)
            setDelivery(draft.delivery)
            setDue(draft.due)
            changeStages(rows)
            setCurrent(rows[0].id)
            setExpanded(true)
            dueRef.current?.setCustomValidity('')
            deliveryRef.current?.setCustomValidity('')
            notify('草稿已填入，可调整后保存')
          }}
        />
      )}
      <label>
        项目名称
        <input
          name="name"
          required
          pattern={'.*\\S.*'}
          maxLength={36}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
      </label>
      <ExperienceIntro value={experience} change={setExperience} />
      <div className="colorChoices" role="group" aria-label="项目颜色">
        项目颜色
        {[
          ...new Set(
            [...colors, project?.color].filter((c): c is string => !!c),
          ),
        ].map((c, i) => (
          <button
            type="button"
            key={c}
            style={{ backgroundColor: c }}
            aria-label={
              [
                '蓝色',
                '绿色',
                '橙色',
                '紫色',
                '粉色',
                '青色',
                '金色',
                '原有颜色',
              ][i]
            }
            aria-pressed={color === c}
            onClick={() => setColor(c)}
          />
        ))}
      </div>
      <div className="two">
        <label>
          流程模板
          <select
            value={template}
            onChange={(e) => applyTemplate(e.target.value)}
          >
            {['existing', 'edited'].includes(template) && (
              <option value={template}>
                {template === 'existing' ? '当前项目流程' : '已自定义流程'}
              </option>
            )}
            {!!customTemplates.length && (
              <optgroup label="我的模板">
                {customTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            )}
            {workflows.map((w) => (
              <option value={w.id} key={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          当前阶段
          <select value={current} onChange={(e) => setCurrent(e.target.value)}>
            {stages.map((s, i) => (
              <option key={s.id} value={s.id}>
                {i + 1}. {s.name || '新阶段'}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flowBox">
        <button
          type="button"
          className="flowToggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <b>阶段设置</b>
          <span>
            {stages.length} 个阶段　{expanded ? '收起 ▴' : '展开 ▾'}
          </span>
        </button>
        {expanded ? (
          <>
            <div className="stageList">
              {stages.map((s, i) => (
                <div className="stageEdit" key={s.id}>
                  <small>{String(i + 1).padStart(2, '0')}</small>
                  <input
                    aria-label={'阶段 ' + (i + 1) + ' 名称'}
                    value={s.name}
                    maxLength={32}
                    onChange={(e) =>
                      changeStages(
                        stages.map((row) =>
                          row.id === s.id
                            ? { ...row, name: e.target.value }
                            : row,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    aria-label={'上移阶段 ' + (i + 1)}
                    disabled={!i}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label={'下移阶段 ' + (i + 1)}
                    disabled={i === stages.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    aria-label={'移除阶段 ' + (i + 1)}
                    disabled={stages.length === 1}
                    onClick={() =>
                      changeStages(stages.filter((row) => row.id !== s.id))
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="link blue"
              onClick={() => changeStages([...stages, newStage('')])}
            >
              ＋ 添加阶段
            </button>
          </>
        ) : (
          <p className="flowHint">
            {stageSuggestion(currentName) ||
              stages.map((s) => s.name).join(' → ')}
          </p>
        )}
        {error && (
          <p role="alert" className="red">
            {error}
          </p>
        )}
      </div>
      <div className="two">
        <label>
          项目开始日
          <input
            name="start"
            type="date"
            required
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          手填总进度（%）
          <input
            name="progress"
            type="number"
            min="0"
            max="100"
            required
            defaultValue={project?.progress || 0}
          />
        </label>
      </div>
      <label>
        阻塞原因
        <input
          name="block"
          maxLength={100}
          defaultValue={project?.block}
          placeholder="无阻塞时留空"
        />
      </label>
      <div className="two">
        <label>
          项目交付物
          <input
            name="delivery"
            readOnly={!!signed}
            ref={deliveryRef}
            maxLength={50}
            value={delivery}
            onChange={(e) => setDelivery(e.target.value)}
          />
        </label>
        <label>
          交付日期
          <input
            type="date"
            name="due"
            readOnly={!!signed}
            ref={dueRef}
            min={start}
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
      </div>
      {signed && <small>已签收。如需调整，请先在项目详情撤销签收。</small>}
      {changing && (
        <div className="replanBox">
          <b>
            原定 {commitment(project)} · 计划 {project.due || '未安排'} →{' '}
            {due || '未安排'}
          </b>
          <p>仅调整交付日，阶段、任务和验收日期保持不变。</p>
          {due && (
            <small>
              新日期之后仍有{' '}
              {
                tasks.filter((t) => t.source === id && !t.done && t.due > due)
                  .length
              }{' '}
              个未完成任务、
              {project.milestones?.filter(
                (m) => m.result !== 'accepted' && (m.followUp || m.due) > due,
              ).length || 0}{' '}
              个待验收节点、
              {
                Object.values(project.stagePlans || {}).filter(
                  (plan) => plan.end > due,
                ).length
              }{' '}
              个手动排期阶段。
            </small>
          )}
          <label>
            调整原因
            <input
              name="reason"
              required
              maxLength={500}
              placeholder="例如客户变更了验收窗口"
            />
          </label>
        </div>
      )}
      <div className="actions">
        <button className="primary" type="submit">
          保存项目
        </button>
        <button type="button" onClick={() => ui({ dialog: null })}>
          取消
        </button>
        {project && (
          <button type="button" onClick={archive}>
            归档项目
          </button>
        )}
      </div>
    </form>
  )
}
