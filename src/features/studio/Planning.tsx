import { ui, update, useWorkspace, navigate } from '../../store/workspace'
import { areas } from '../../domain/model'
export function Planning() {
  const goals = useWorkspace((s) => s.data.goals) || []
  return (
    <>
      <h3>长期目标</h3>
      <div className="actions">
        <button
          className="primary"
          onClick={() => ui({ dialog: { kind: 'goal' } })}
        >
          添加目标
        </button>
        <button onClick={() => navigate('agenda')}>总日程</button>
      </div>
      {goals.map((g) => (
        <section key={g.id} className="card">
          <h3>{g.name}</h3>
          <small>
            {areas[g.area || 'life']} · {g.due || '未排期'}
          </small>
          <label>
            准备进度 · {g.pct}%
            {g.achievedOn ||
            (!g.autoProgress && g.pct === 100 && g.achievedOn === undefined)
              ? ' · 已达成'
              : g.pct === 100
                ? ' · 待确认达成'
                : ''}
            <input
              type="range"
              min={0}
              max={100}
              value={g.pct}
              disabled={g.autoProgress}
              onChange={(e) => {
                const pct = Number(e.target.value)
                update((w) => ({
                  ...w,
                  goals: w.goals?.map((x) =>
                    x.id === g.id
                      ? { ...x, pct, achievedOn: x.achievedOn ?? '' }
                      : x,
                  ),
                }))
              }}
            />
          </label>
          <div className="actions">
            <button
              className="link blue"
              onClick={() => ui({ dialog: { kind: 'planner', goalId: g.id } })}
            >
              智能规划
            </button>
            <button
              className="link"
              onClick={() => ui({ dialog: { kind: 'goal', id: g.id } })}
            >
              编辑目标
            </button>
          </div>
        </section>
      ))}
    </>
  )
}
