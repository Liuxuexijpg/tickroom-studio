import {
  repeats,
  type Repeat,
  itemTypes,
  type ItemType,
  type Priority,
} from '../../domain/model.ts'

const invalid = () => new Error('模型返回的草稿格式无效，请补充描述后重试。')
export function readObject(text: string): Record<string, unknown> {
  const json = text
    .trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
    .replace(/\s*\x60\x60\x60$/, '')
  try {
    const value = JSON.parse(json)
    if (typeof value === 'object' && value !== null && !Array.isArray(value))
      return value
  } catch {
    /* Invalid model output is shown as a retryable form error. */
  }
  throw invalid()
}
function stringField(value: unknown, limit: number) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}
function dateField(value: unknown) {
  if (value === '' || value == null) return ''
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw invalid()
  const date = new Date(value + 'T00:00:00Z')
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw invalid()
  return value
}
export function projectDraft(text: string) {
  const data = readObject(text)
  const name = stringField(data.name, 36)
  const stages = Array.isArray(data.stages)
    ? [...new Set(data.stages.map((v) => stringField(v, 32)).filter(Boolean))]
    : []
  if (!name || !stages.length || stages.length > 32) throw invalid()
  return {
    name,
    stages,
    delivery: stringField(data.delivery, 50),
    due: dateField(data.due),
  }
}
export function taskDraft(text: string) {
  const data = readObject(text)
  const title = stringField(data.title, 100)
  if (!title) throw invalid()
  const waiting =
    data.waiting === true
      ? {
          contact: stringField(data.contact, 120),
          material: stringField(data.material, 800),
          followUp: dateField(data.followUp) || undefined,
        }
      : undefined
  const time = data.time ?? ''
  const repeat = data.repeat ?? ''
  if (
    typeof time !== 'string' ||
    (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) ||
    typeof repeat !== 'string' ||
    (repeat && !Object.hasOwn(repeats, repeat))
  )
    throw invalid()
  return {
    title,
    ...(waiting && { waiting }),
    time,
    repeat: repeat as Repeat | '',
    description: stringField(data.description, 2500),
    due: dateField(data.due),
    priority: (['high', 'low'].includes(String(data.priority))
      ? data.priority
      : 'medium') as Priority,
    itemType: (typeof data.itemType === 'string' &&
    Object.hasOwn(itemTypes, data.itemType)
      ? data.itemType
      : 'task') as ItemType,
  }
}
export interface Choice {
  id: string
  name: string
  group?: string
}
export function studyDraft(result: string) {
  const { steps } = readObject(result)
  if (!Array.isArray(steps) || !steps.length || steps.length > 12)
    throw invalid()
  return steps.map((step) => {
    const title = stringField(step?.title, 100)
    if (!title) throw invalid()
    return { title, due: dateField(step.due) }
  })
}
export function chooseAction(text: string, choices: Choice[], focus: boolean) {
  const result = readObject(text)
  const choice = choices.find((c) => c.id === result.id)
  if (!choice) throw new Error('未找到唯一匹配项，请补充项目名或完整任务名。')
  if (focus && result.minutes !== 25 && result.minutes !== 50)
    throw new Error('专注时长支持 25 或 50 分钟，请指定其中一种。')
  return { ...choice, minutes: focus ? Number(result.minutes) : 0 }
}
