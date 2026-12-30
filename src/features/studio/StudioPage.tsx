import { ModeSwitch } from '../worklog/DayDesk'
import { DesktopStart } from '../notes/StoragePanel'
import { FloorPlan } from './FloorPlan'
import { useWorkspace, useUI, ui } from '../../store/workspace'
import { projectOrder } from '../../domain/selectors'
import { ProjectSummary } from './ProjectSummary'
import { Icon } from '../../components/Icon'
import type { Mode } from '../../domain/model'
export function StudioPage({ now }: { now: number }) {
  const ps = useWorkspace((s) => s.data.projects)
      .filter((p) => !p.archived)
      .sort(projectOrder),
    { mode, large } = useUI()
  return (
    <>
      <section className={'space ' + (large ? 'enlarged' : '')}>
        <div className="mapHead">
          <h1>工作室</h1>
          <ModeSwitch />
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
                  onClick={() =>
                    ui({ mode: k, drawer: null, large: k === 'today' && large })
                  }
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <button
            className="btn"
            aria-label={large ? '收起工位图' : '放大工位图'}
            aria-expanded={large}
            onClick={() => ui({ large: !large })}
          >
            <Icon name={large ? 'close' : 'expand'} />
            <span>{large ? '收起' : '放大'}</span>
          </button>
        </div>
        {!large && <DesktopStart />}
        <div className="sceneScroll">
          <FloorPlan now={now} />
        </div>
      </section>
      <ProjectSummary projects={ps} />
    </>
  )
}
