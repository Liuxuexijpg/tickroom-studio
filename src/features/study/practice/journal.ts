import type { Journal, PracticeItem } from '../../../domain/practice'
import { practiceSchema } from '../../../domain/practice'
import { sizeOfWorkspace, workspaceLimit } from '../../../domain/compatibility'
import { same } from '../../../domain/cloud'
import { update, notify } from '../../../store/workspace'
import type { Workspace } from '../../../domain/model'
export function savePractice(change: (j: Journal, w: Workspace) => Journal) {
  let saved = false
  try {
    update((w) => {
      const j = change({ ...w.practice }, w)
      if (!practiceSchema.safeParse(j).success)
        throw Error('有些内容超出限制，请缩短后再试。')
      const data = { ...w, practice: j }
      if (sizeOfWorkspace(data).bytes > workspaceLimit)
        throw Error('工作区容量不足，请先导出备份、整理内容。')
      saved = true
      return data
    })
  } catch (e) {
    notify(e instanceof Error ? e.message : '无法保存练习。')
    return false
  }
  return saved
}
export function setItem(
  id: string,
  value: PracticeItem | undefined,
  was?: PracticeItem,
) {
  return savePractice((j) => {
    if (!same(j[id], was)) throw Error('这条记录已经变化，请刷新后重试。')
    if (value) j[id] = value
    else delete j[id]
    return j
  })
}
