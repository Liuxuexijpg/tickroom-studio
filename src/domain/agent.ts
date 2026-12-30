import { z } from 'zod'
import { stepSchema } from './steps.ts'

// This is the complete public tool boundary. No paths, SQL, URLs, model configuration or arbitrary patch input.
export const assistant = z.enum(['codex', 'workbuddy'])
export type Assistant = z.infer<typeof assistant>
export const assistantNames = { codex: 'Codex', workbuddy: 'WorkBuddy' }
const id = z.string().min(1).max(180)
const text = (limit: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(limit)
    .regex(/^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/)
const page = { offset: z.int().min(0).max(100000).optional() }
const schema = {
  get_risks: z.strictObject({ projectId: id.optional(), ...page }),
  propose_delay: z.strictObject({
    projectId: id,
    stageId: id,
    days: z.int().min(1).max(365),
    related: z.boolean().optional(),
  }),
  propose_split: z.strictObject({
    taskId: id,
    steps: z.array(stepSchema).min(1).max(8),
  }),
  propose_handoff: z.strictObject({
    projectId: id,
    done: text(300).optional(),
    pending: text(180).optional(),
    next: text(280).optional(),
    taskId: id.optional(),
  }),
  get_today: z.strictObject({ ...page }),
  list_projects: z.strictObject({ ...page }),
  get_project: z.strictObject({ projectId: id, ...page }),
  get_weekly_report: z.strictObject({ ...page }),
  get_proposal: z.strictObject({ id: z.string().regex(/^[a-f0-9]{32}$/) }),
  propose_task: z.strictObject({
    projectId: id.optional(),
    title: text(100),
    due: z.iso.date().optional(),
    priority: z.enum(['high', 'medium', 'low']).optional(),
  }),
  propose_work: z.strictObject({
    projectId: id.optional(),
    taskId: id.optional(),
    title: text(100),
    summary: text(500),
    mark: z.enum(['doing', 'done']),
    minutes: z.int().min(1).max(1440).optional(),
  }),
  propose_project: z.strictObject({
    projectId: id,
    progress: z.int().min(0).max(100).optional(),
    block: text(300).optional(),
    clearBlock: z.boolean().optional(),
    stoppedAt: text(500).optional(),
    next: text(280).optional(),
    taskId: id.optional(),
  }),
  propose_focus: z.strictObject({
    taskId: id,
    minutes: z.int().min(5).max(120),
  }),
}
export type Tool = keyof typeof schema
export type ToolRequest = {
  [T in Tool]: { name: T; args: z.infer<(typeof schema)[T]> }
}[Tool]
export type Proposal = Extract<ToolRequest, { name: `propose_${string}` }>
export const descriptions: Record<Tool, string> = {
  get_risks:
    '列出逾期或受阻的工作项目、阶段、节点，以及到期未完成、连续顺延的任务。可按项目筛选，offset 翻页。',
  propose_delay:
    '建议延长当前或后续阶段 1 到 365 个自然日并顺延之后已排期的阶段。related 默认 true，同时移动未验收节点和未完成单次任务，false 只调阶段。项目交付日保持不变。需本人核对全部日期。',
  propose_split:
    '把未完成的单次工作任务拆为 1 到 8 个步骤。逐项传入 title 和 minutes（预计 5 至 120 分钟）。保留原任务，不标完成。需本人确认。',
  propose_handoff:
    '收工时根据已核实进展、遗留问题和下次动作建议更新项目现场。未填 done 时只引用刻间已记录的最近工作。需本人确认。',
  get_today:
    '查看当前授权工作区的今日、逾期、进行中和到点跟进的工作任务。offset 分页。',
  list_projects: '返回在办工作项目、进度和当前阶段。后续操作请使用实际 ID。',
  get_project:
    '查看指定项目的工作任务、验收状态和工作现场。工作杂活的 projectId 为 work。仅返回授权的工作摘要。',
  get_weekly_report:
    '根据本周一至今的完成项和进展生成周报草稿与素材。offset 分页，有下一页请读取后合并。不会写入档案。',
  get_proposal: '用建议 id 查询此窗口内的确认状态。仅 applied 表示已确认保存。',
  propose_task:
    '建议创建工作任务。可选项目、截止日 YYYY-MM-DD、优先级。不填项目时归工作杂活。需用户确认。',
  propose_work:
    '建议记录刚做的工作。关联已有工作请传 taskId 及对应项目 ID。只有已知完成时用 done，不能推断工时。需用户确认。',
  propose_project:
    '建议更新在办项目的进度、阻塞、工作现场 stoppedAt 及下一步 next。不能改验收或签收。需用户确认。',
  propose_focus:
    '建议为一项可执行的工作任务开始专注。确认后才开始，不打断现有计时。',
}
export function toolList() {
  return (Object.keys(schema) as Tool[]).map((name) => {
    const inputSchema = z.toJSONSchema(schema[name], { target: 'draft-7' })
    delete inputSchema.$schema
    return {
      name,
      description: descriptions[name],
      inputSchema,
      annotations: {
        readOnlyHint: !name.startsWith('propose_'),
        destructiveHint: false,
        openWorldHint: false,
      },
    }
  })
}
export function parseTool(name: unknown, args: unknown): ToolRequest {
  if (typeof name !== 'string' || !Object.hasOwn(schema, name))
    throw Error('该工具不在允许范围内。')
  const checked = schema[name as Tool].safeParse(args)
  if (!checked.success)
    throw Error('参数不正确，请核对字段、日期、编号和长度。')
  return { name, args: checked.data } as ToolRequest
}
export type AssistantCall = {
  client: Assistant
  tool: ToolRequest
  scope: string
}
export type Answer = { ok: true; value: unknown } | { ok: false; error: string }
