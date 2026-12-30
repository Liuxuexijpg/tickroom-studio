import type { Assistant, AssistantCall, Answer, Proposal } from './agent.ts'
import type { Workspace } from './model.ts'
import { describeProposal, readForAssistant } from './agentWorkspace.ts'
import { same } from './cloud.ts'
import { dateKey } from './dates.ts'
import { newRef } from './continuity.ts'
export type Suggestion = {
  client: Assistant
  scope: string
  id: string
  at: number
  state: 'pending' | 'dismissed' | 'applied'
  proposal: Proposal
  preview: ReturnType<typeof describeProposal>
}
export function liveSuggestion(s: Suggestion, now = Date.now()) {
  return dateKey(new Date(s.at)) === dateKey(new Date(now))
}
const status = (row: Suggestion) => ({
  id: row.id,
  status: row.state,
  message:
    row.state === 'pending'
      ? '仅为建议，尚未写入。请本人在刻间的「助手建议」里确认。'
      : row.state === 'dismissed'
        ? '已忽略，未写入。'
        : '刻间已确认保存。',
})
export function askAssistant(
  w: Workspace,
  queue: Suggestion[],
  input: AssistantCall,
  now = Date.now(),
): { answer: Answer; rows: Suggestion[] } {
  const { client, scope, tool } = input
  const rows = queue.filter(
    (row) => liveSuggestion(row, now) && row.scope === scope,
  )
  const reply = (value: unknown) => ({
    answer: { ok: true as const, value },
    rows,
  })
  if (tool.name === 'get_proposal') {
    const row = rows.find((s) => s.client === client && s.id === tool.args.id)
    if (!row) throw Error('找不到本次连接的建议，请先核对原工作。')
    return reply(status(row))
  }
  if (
    tool.name === 'propose_delay' ||
    tool.name === 'propose_split' ||
    tool.name === 'propose_handoff' ||
    tool.name === 'propose_focus' ||
    tool.name === 'propose_project' ||
    tool.name === 'propose_task' ||
    tool.name === 'propose_work'
  ) {
    const preview = describeProposal(w, tool)
    const existing = rows.find(
      (s) =>
        s.state === 'pending' &&
        s.client === client &&
        same(s.proposal, tool) &&
        same(s.preview, preview),
    )
    if (existing) return reply(status(existing))
    if (
      rows.filter((s) => s.client === client && s.state === 'pending').length >=
      12
    )
      throw Error('请先在刻间确认已有建议。')
    const item: Suggestion = {
      at: now,
      id: newRef(),
      state: 'pending',
      client,
      scope,
      proposal: tool,
      preview,
    }
    if (rows.length >= 60)
      rows.splice(
        rows.findIndex((s) => s.state !== 'pending'),
        1,
      )
    rows.push(item)
    return reply(status(item))
  }
  return reply(readForAssistant(w, tool, now))
}
