import { useState } from 'react'
import { active, sourceName } from '../../domain/selectors'
import type { Workspace } from '../../domain/model'
import {
  notify,
  ui,
  setFocus,
  toggleFocus,
  toggleTask,
  useWorkspace,
} from '../../store/workspace'
import { chooseAction, type Choice } from './drafts'
import { Prompt } from './Prompt'

interface Scope {
  taskIds?: string[]
}
function actionChoices(w: Workspace, focus: boolean, scope: Scope): Choice[] {
  const projects = active(w)
  if (focus)
    return [...projects, ...w.topics].map(({ id, name }) => ({ id, name }))
  const archived = new Set(
    w.projects.filter((p) => p.archived).map((p) => p.id),
  )
  const allowed = scope.taskIds && new Set(scope.taskIds)
  return w.tasks
    .filter(
      (t) =>
        !t.done &&
        t.status !== 'waiting' &&
        !archived.has(t.source) &&
        (!allowed || allowed.has(t.id)),
    )
    .map((t) => ({ id: t.id, name: t.title, group: sourceName(w, t.source) }))
}
export function WorkAction({
  focus = false,
  initialOpen = false,
  prompt = '',
  ...scope
}: Scope & { focus?: boolean; initialOpen?: boolean; prompt?: string }) {
  const w = useWorkspace((s) => s.data)
  const choices = actionChoices(w, focus, scope)
  const [proposal, setProposal] = useState<ReturnType<
    typeof chooseAction
  > | null>(() => {
    if (!prompt) return null
    const exact = choices.filter((c) => prompt.includes(c.name))
    if (exact.length !== 1) return null
    const duration = prompt.match(/(\d+)\s*分/)
    const minutes = duration ? Number(duration[1]) : 25
    if (focus && minutes !== 25 && minutes !== 50) return null
    return { ...exact[0], minutes: focus ? minutes : 0 }
  })
  if (focus && ['running', 'paused'].includes(w.timer.phase)) return null
  if (!choices.length)
    return (
      <p className="help">
        {focus ? '请先创建项目或学习课题。' : '当前范围没有待完成任务。'}
      </p>
    )
  function apply() {
    if (!proposal) return
    const latest = useWorkspace.getState().data
    const current = actionChoices(latest, focus, scope).find(
      (c) => c.id === proposal.id,
    )
    setProposal(null)
    if (
      !current ||
      current.name !== proposal.name ||
      current.group !== proposal.group
    ) {
      notify('目标已变更，请重新匹配')
      return
    }
    if (focus) {
      if (['running', 'paused'].includes(latest.timer.phase)) {
        notify('已有一轮专注进行中')
        return
      }
      setFocus(current.id, proposal.minutes)
      toggleFocus(current.id)
      notify('已开始专注 · ' + current.name)
    } else {
      toggleTask(current.id)
      ui({ dialog: null })
    }
  }
  return (
    <>
      <Prompt
        label={focus ? 'AI 安排专注' : 'AI 匹配待完成任务'}
        initialOpen={initialOpen && !proposal}
        initialText={prompt}
        scope={focus ? '指令及候选项目、课题名称' : '指令、待办标题及其来源'}
        placeholder={
          focus
            ? '例如：为官网项目开始 25 分钟专注'
            : '例如：官网项目的首页评审已完成'
        }
        context={choices}
        reset={() => setProposal(null)}
        instruction={
          '根据指令从候选项中选择唯一匹配对象。只返回 JSON，id 为候选 id，无法唯一匹配时为 null。' +
          (focus
            ? '另返回 minutes，只支持 25 或 50，未指定使用 25，其他时长返回 null。'
            : '')
        }
        accept={(text) => setProposal(chooseAction(text, choices, focus))}
      />
      {proposal && (
        <div className="aiProposal" role="status">
          <strong>{proposal.name}</strong>
          <p>
            {focus
              ? proposal.minutes + ' 分钟专注'
              : proposal.group + ' · 将标记为已完成'}
          </p>
          <div className="actions">
            <button type="button" className="primary" onClick={apply}>
              {focus ? '确认开始' : '确认完成'}
            </button>
            <button type="button" onClick={() => setProposal(null)}>
              放弃
            </button>
          </div>
        </div>
      )}
    </>
  )
}
