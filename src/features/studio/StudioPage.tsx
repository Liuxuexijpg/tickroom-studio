import { FloorPlan } from './FloorPlan'
import { useWorkspace, useUI, ui, navigate } from '../../store/workspace'
import { projectOrder } from '../../domain/selectors'
import { ProjectTable } from '../work/WorkPages'
import { Icon } from '../../components/Icon'
import { Panel, Action } from '../../components/Common'
import type { Mode } from '../../domain/model'
export function StudioPage({ now }: { now: number }) {
  const ps = useWorkspace((s) => s.data.projects)
      .filter((p) => !p.archived)
      .sort(projectOrder),
    { mode, large } = useUI(),
    d = new Date(now)
  return (
    <>
      <section className={'space ' + (large ? 'enlarged' : '')}>
        <div className="mapHead">
          <h2>工位总览</h2>
          <small>
            {d.getMonth() + 1} 月 {d.getDate()} 日 · 星期
            {'日一二三四五六'[d.getDay()]} · {ps.length} 个在办项目
          </small>
          <div className="legend">
            <span className="green">●</span> 推进中　
            <span className="red">●</span> 阻塞
          </div>
          <button
            className="btn"
            aria-expanded={large}
            onClick={() => ui({ large: !large })}
          >
            <Icon name={large ? 'close' : 'expand'} />
            {large ? '收起' : '放大'}
          </button>
        </div>
        <div className="sceneScroll">
          <FloorPlan now={now} />
        </div>
        <div className="modeDock">
          <div className="seg">
            {(
              [
                ['today', '今日'],
                ['week', '本周'],
                ['night', '晚间复盘'],
              ] as [Mode, string][]
            ).map(([k, n]) => (
              <button
                key={k}
                aria-pressed={mode === k}
                className={mode === k ? 'selected' : ''}
                onClick={() => ui({ mode: k, drawer: null })}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      </section>
      <Panel
        className="homeProjects"
        title={'项目进展　' + ps.length}
        action={<Action click={() => navigate('projects')}>项目管理</Action>}
      >
        <ProjectTable projects={ps.slice(0, 5)} />
      </Panel>
    </>
  )
}
