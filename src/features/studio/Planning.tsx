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
            完成进度 · {g.pct}%
            <input
              type="range"
              min={0}
              max={100}
              value={g.pct}
              onChange={(e) => {
                const pct = Number(e.target.value)
                update((w) => ({
                  ...w,
                  goals: w.goals?.map((x) =>
                    x.id === g.id ? { ...x, pct } : x,
                  ),
                }))
              }}
            />
          </label>
          <button
            className="link"
            onClick={() => ui({ dialog: { kind: 'goal', id: g.id } })}
          >
            编辑目标
          </button>
        </section>
      ))}
    </>
  )
}
