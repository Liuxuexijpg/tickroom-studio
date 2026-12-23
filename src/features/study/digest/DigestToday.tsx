import { useEffect, useState } from 'react'
import { api, cloud, useCloud } from '../../../store/cloud'
import { openStudyDigest, useWorkspace } from '../../../store/workspace'
import { Icon } from '../../../components/Icon'
type Recent = {
  today: string
  latest?: { day: string; name: string; count: number }
}
export function DigestToday() {
  const account = useCloud((s) => s.account),
    identity = useCloud((s) => s.identity)
  const preview = useWorkspace((s) => !!s.preview)
  const [data, show] = useState<Recent>()
  const allowed = cloud && account === 1 && !preview
  useEffect(() => {
    show(undefined)
    if (!allowed) return
    let active = true
    async function refresh() {
      if (document.hidden) return
      try {
        const response = await api<Recent>('digests/today')
        if (active) show(response)
      } catch {
        /* optional shortcut while offline */
      }
    }
    void refresh()
    const tick = setInterval(refresh, 180000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(tick)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [allowed, identity])
  if (!allowed || !data?.latest) return null
  const latest = data.latest
  return (
    <button className="digestToday" onClick={openStudyDigest}>
      <Icon name="book" />
      <span>
        <b>学习日报</b>
        <small>
          {latest.day === data.today ? '今天' : latest.day.slice(5)} ·{' '}
          {latest.count} 条
        </small>
      </span>
      <Icon name="chev" />
    </button>
  )
}
