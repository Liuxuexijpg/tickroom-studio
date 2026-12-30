import { create } from 'zustand'
import { idleOverlap, subtractIdle, type IdleRange } from '../../domain/idle'
import { same } from '../../domain/cloud'
import { useWorkspace, notify } from '../../store/workspace'
import { useConfirmedAction } from './commit'
const useIdle = create<{ ranges: IdleRange[] }>(() => ({ ranges: [] }))
export function resetIdle() {
  useIdle.setState({ ranges: [] })
}
export function offerIdle(range: IdleRange) {
  if (!idleOverlap(useWorkspace.getState().data, range)) return
  useIdle.setState((s) => ({
    ranges: s.ranges.some((r) => r.from === range.from)
      ? s.ranges
      : [...s.ranges, range].slice(-6),
  }))
}
function dismiss(range: IdleRange) {
  useIdle.setState((s) => ({ ranges: s.ranges.filter((r) => r !== range) }))
}
export function IdleReview() {
  const w = useWorkspace((s) => s.data)
  const ranges = useIdle((s) => s.ranges)
  const range = ranges.find((r) => idleOverlap(w, r) > 0)
  if (!range) return null
  return <IdleChoice range={range} key={range.from} />
}
function IdleChoice({ range }: { range: IdleRange }) {
  const w = useWorkspace((s) => s.data)
  const job = useConfirmedAction()
  const seconds = idleOverlap(w, range)
  const time = (at: number) =>
    new Date(at).toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  return (
    <section className="idleReview" role="status">
      <div>
        <b>
          专注期间有 {Math.floor(seconds / 60)} 分 {seconds % 60} 秒未操作电脑
        </b>
        <small>
          {time(range.from)} 至 {time(range.to)} ·
          阅读或开会可以保留。扣除只影响重叠时间，当前轮若受影响会暂停。
        </small>
      </div>
      <div className="noteTools">
        <button disabled={job.sending} onClick={() => dismiss(range)}>
          保留用时
        </button>
        <button
          className="blue"
          disabled={job.sending}
          onClick={() =>
            void job.submit(
              (wanted) => {
                const next = subtractIdle(wanted, w, range)
                return {
                  data: next,
                  matches: (s) =>
                    same(next.sessions, s.sessions) &&
                    same(next.timer, s.timer),
                }
              },
              () => {
                dismiss(range)
                notify('已扣除专注重叠时间')
              },
            )
          }
        >
          扣除空闲
        </button>
      </div>
      {job.error && <p className="red">{job.error}</p>}
    </section>
  )
}
