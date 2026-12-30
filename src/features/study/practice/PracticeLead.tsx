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
  const review = stats.due.some((l) => l.id === next.id)
  return (
    <button
      className={'practiceLead' + (done ? ' learned' : '')}
      onClick={() => openPractice()}
    >
      <i>
        <Icon name={done ? 'check' : 'study'} />
      </i>
      <span>
        <strong>
          {done
            ? '今天学过了'
            : stats.returning
              ? '回来答一道 · 约 1 分钟'
              : review
                ? '回忆一道 · 约 1 分钟'
                : '只答一道 · 约 1 分钟'}
        </strong>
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
