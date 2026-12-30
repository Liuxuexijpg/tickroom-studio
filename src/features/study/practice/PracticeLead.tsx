import { useMemo } from 'react'
import { Icon } from '../../../components/Icon'
import {
  nextLesson,
  practiceStats,
  courseNames,
} from '../../../domain/practice'
import { openPractice, useWorkspace } from '../../../store/workspace'
export function PracticeLead({ today }: { today: string }) {
  const j = useWorkspace((s) => s.data.practice)
  const stats = useMemo(() => practiceStats(j, today), [j, today])
  const next = nextLesson(stats)
  if (!stats.settings.home || !next) return null
  const done = stats.todayDone
  return (
    <button
      className={'practiceLead' + (done ? ' learned' : '')}
      onClick={() => openPractice()}
    >
      <i>
        <Icon name={done ? 'check' : 'study'} />
      </i>
      <span>
        <strong>{done ? '今天学过了' : '只答一道 · 约 1 分钟'}</strong>
        <small>
          {done
            ? '回看今天的练习'
            : courseNames[next.course] + ' · ' + next.title}
        </small>
      </span>
      <Icon name="chev" />
    </button>
  )
}
