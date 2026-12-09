import { useEffect, useState, type ReactNode } from 'react'
import {
  useWorkspace,
  useUI,
  ui,
  toggleTask,
  toggleFocus,
  endFocus,
  setFocus,
} from '../../store/workspace'
import { rooms, goals, type Room, type Workspace } from '../../domain/model'
import {
  active,
  projectOrder,
  taskOrder,
  sources,
  deliveries,
} from '../../domain/selectors'
import { clock, duration, dateKey, weekStart } from '../../domain/dates'
import { remaining, minutesFor, rounds } from '../../domain/focus'
import { usePalette, accents } from './palette'
import { SceneDefs, Avatar, Cat, LoungeFurniture, StudyDesk } from './Artwork'
import { Hit, Workstation, TicketTerminal } from './Hardware'
const layout: Record<Room, [number, number, number, number, string]> = {
  work: [12, 15, 619, 318, 'A-01 · WORK'],
  focus: [642, 15, 346, 207, 'A-02 · FOCUS'],
  study: [12, 345, 304, 146, 'B-01 · STUDY'],
  plan: [327, 345, 304, 146, 'B-02 · PLAN'],
  life: [642, 234, 346, 257, 'B-03 · LOUNGE'],
}
export function areaTimes(w: Workspace) {
  const sample =
    dateKey(weekStart(new Date(w.seedDay + 'T12:00:00'))) ===
    dateKey(weekStart(new Date()))
  return {
    work: w.projects.reduce(
      (a, p) => a + minutesFor(w, p.id, true),
      sample ? 90 : 0,
    ),
    study: w.topics.reduce((a, p) => a + minutesFor(w, p.id, true), 0),
    plan: sample ? 60 : 0,
    life: sample ? 240 : 0,
  }
}
function Suite({
  room,
  meta,
  pct,
  children,
}: {
  room: Room
  meta?: string
  pct?: number
  children: ReactNode
}) {
  const w = useWorkspace((s) => s.data),
    mode = useUI((s) => s.mode),
    c = usePalette(),
    [x, y, width, h, code] = layout[room],
    color = accents[room],
    tagWidth = room === 'focus' || pct !== undefined ? 120 : 84
  const hours = areaTimes(w),
    label =
      mode === 'week'
        ? duration(room === 'focus' ? hours.work + hours.study : hours[room])
        : meta
  return (
    <Hit
      label={rooms[room] + '详情'}
      className="suite"
      transform={`translate(${x} ${y})`}
      action={() => ui({ drawer: { kind: 'room', id: room }, wander: room })}
    >
      <rect
        width={width}
        height={h}
        fill={c.floor[room]}
        stroke={c.wall}
        strokeWidth="2.4"
      />
      <rect width={width} height={h} fill="url(#grid10)" />
      {mode !== 'today' && (
        <rect
          width={width}
          height={h}
          fill={mode === 'night' ? c.night + '2e' : color + '22'}
        />
      )}{' '}
      {children}
      <g transform="translate(12 10)">
        <rect
          width={tagWidth}
          height="26"
          rx="3"
          fill={c.card}
          stroke={c.cardLine}
          filter="url(#smallShadow)"
        />
        <rect width="26" height="26" rx="3" fill={color} />
        <text
          x="13"
          y="18"
          textAnchor="middle"
          fill="white"
          fontSize="11"
          className="mono"
        >
          {String(Object.keys(layout).indexOf(room) + 1).padStart(2, '0')}
        </text>
        <text x="35" y="18" fontSize="13" fontWeight="700" fill={c.ink}>
          {rooms[room]}
        </text>
        {pct !== undefined && (
          <>
            <text
              x="81"
              y="18"
              fontSize="12"
              fontWeight="700"
              fill={color}
              className="mono"
            >
              {pct}%
            </text>
            <rect
              x="26"
              y="24"
              width={((tagWidth - 26) * pct) / 100}
              height="2"
              fill={color}
            />
          </>
        )}
        {label && (
          <g transform={`translate(${tagWidth + 5} 2)`}>
            <rect
              width={label.length * 9 + 14}
              height="22"
              rx="3"
              fill={c.card}
              stroke={c.cardLine}
            />
            <text x="7" y="15" fontSize="11" fill={c.sub}>
              {label}
            </text>
          </g>
        )}
      </g>
      <path
        d={`M0 14V0h14M${width - 14} 0h14v14M${width} ${h - 14}v14h-14M14 ${h}H0v-14`}
        stroke={color}
        strokeWidth="2.6"
        fill="none"
        strokeLinecap="square"
      />
      <text
        x={width - 9}
        y={h - 8}
        textAnchor="end"
        fontSize="9"
        letterSpacing="1"
        fill={c.sub}
        className="mono"
      >
        {code}
      </text>
      <rect
        x="1.5"
        y="1.5"
        width={width - 3}
        height={h - 3}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        className="hitEdge"
      />
    </Hit>
  )
}
export function FocusControls() {
  const w = useWorkspace((s) => s.data),
    t = w.timer,
    busy = t.phase === 'paused' || t.phase === 'running'
  return (
    <div
      className="focusConsole"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <label>
        专注项目
        <select
          disabled={busy}
          value={t.source}
          onChange={(e) => setFocus(e.target.value, t.minutes)}
        >
          {[
            ['工作项目', active(w)],
            ['学习课题', w.topics],
          ].map(([name, rows]) => (
            <optgroup key={String(name)} label={String(name)}>
              {(rows as { id: string; name: string }[]).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="lengths">
        {[25, 50].map((m) => (
          <button
            key={m}
            disabled={busy}
            className={t.minutes === m ? 'on' : ''}
            onClick={() => setFocus(t.source, m)}
          >
            {m} 分钟
          </button>
        ))}
      </div>
      <div className="startRow">
        <button className="primary" onClick={() => toggleFocus()}>
          {t.phase === 'running'
            ? '暂停'
            : t.phase === 'paused'
              ? '继续'
              : '开始专注'}
        </button>
        {busy && <button onClick={endFocus}>结束</button>}
      </div>
    </div>
  )
}
function Dial({ now }: { now: number }) {
  const w = useWorkspace((s) => s.data),
    t = w.timer,
    left = remaining(t, now),
    p = sources(w).find((p) => p.id === t.source)
  return (
    <>
      <Hit
        label="开始或暂停专注"
        action={() => toggleFocus()}
        transform="translate(83 112)"
      >
        <rect
          x="-62"
          y="-62"
          width="124"
          height="124"
          rx="14"
          fill="#1a1f2a"
          stroke="#2e3544"
          filter="url(#furnitureShadow)"
        />
        <rect
          x="-58"
          y="-58"
          width="116"
          height="116"
          rx="11"
          fill="none"
          stroke="#ffffff12"
        />
        {[
          [-52, -52],
          [52, -52],
          [-52, 52],
          [52, 52],
        ].map(([x, y]) => (
          <circle key={x + ',' + y} cx={x} cy={y} r="1.8" fill="#3a4252" />
        ))}
        <circle r="52" fill="#0b1020" />
        {Array.from({ length: 60 }, (_, i) => (
          <path
            key={i}
            d={'M0 -47v' + (i % 5 === 0 ? 5 : 2)}
            transform={`rotate(${i * 6})`}
            stroke={i % 5 === 0 ? '#94a3b8' : '#334155'}
            strokeWidth="1.2"
          />
        ))}
        <circle
          r="52"
          fill="none"
          stroke={p?.color || '#a78bfa'}
          strokeWidth="3.5"
          pathLength="100"
          strokeDasharray={100 * (1 - left / t.minutes / 60) + ' 100'}
          transform="rotate(-90)"
          filter="url(#glow10)"
        />
        <g textAnchor="middle" fill="#94a3b8">
          <text y="-19" fontSize="9.5">
            {
              {
                running: 'FOCUS · 专注中',
                idle: 'READY · 准备',
                paused: 'PAUSED · 暂停',
                done: 'DONE · 完成',
              }[t.phase]
            }
          </text>
          <text
            y="10"
            fontSize="28"
            fontWeight="700"
            fill="#f8fafc"
            className="mono"
          >
            {clock(left)}
          </text>
          <text y="29" fontSize="10.5">
            {p?.name.slice(0, 9)}
          </text>
        </g>
        <circle
          cy="-36"
          r="2"
          fill={t.phase === 'running' ? '#22c55e' : '#475569'}
        />
      </Hit>
      <foreignObject x="160" y="56" width="168" height="126">
        <FocusControls />
      </foreignObject>
      <text
        x="83"
        y="195"
        textAnchor="middle"
        className="muted mono"
        fontSize="11.5"
      >
        今日 {rounds(w, now)} 轮
      </text>
    </>
  )
}
function Board({ w }: { w: Workspace }) {
  const c = usePalette(),
    d = new Date()
  return (
    <>
      <g transform="translate(16 45)">
        <rect
          width="199"
          height="77"
          rx="4"
          fill={c.card}
          stroke={c.cardLine}
        />
        <text x="10" y="15" fill={c.sub} fontSize="10" className="mono">
          OKR · 年度目标
        </text>
        {goals.map((g, i) => (
          <g key={g.name} transform={`translate(0 ${17 * i})`}>
            <text x="10" y="37" fontSize="11.5" fill={c.ink}>
              {g.name}
            </text>
            <rect x="88" y="31" width="60" height="4" rx="2" fill={c.faint} />
            <rect
              x="88"
              y="31"
              width={g.pct * 0.6}
              height="4"
              rx="2"
              fill="#10b981"
            />
            <text
              x="189"
              y="37"
              textAnchor="end"
              fontSize="11.5"
              fill="#10b981"
              className="mono"
            >
              {g.pct}%
            </text>
          </g>
        ))}
      </g>
      <g transform="translate(232 48)">
        <rect width="56" height="66" rx="5" fill="#1a1f2a" />
        <rect width="56" height="15" rx="3" fill="#10b981" />
        <g textAnchor="middle" className="mono">
          <text x="28" y="11" fontSize="9.5">
            {d.getMonth() + 1} 月
          </text>
          <text x="28" y="42" fill="#ecfdf5" fontSize="24">
            {String(d.getDate()).padStart(2, '0')}
          </text>
          <text x="28" y="58" fill="#6ee7b7" fontSize="8.5">
            {deliveries(w).length} 项交付
          </text>
        </g>
      </g>
    </>
  )
}
export function FloorPlan({ now }: { now: number }) {
  const w = useWorkspace((s) => s.data),
    { mode, wander, drawer } = useUI(),
    c = usePalette(),
    projects = active(w).sort(projectOrder),
    [group, setGroup] = useState(0),
    max = Math.max(0, Math.ceil(projects.length / 3) - 1),
    page = Math.min(group, max),
    seats = projects.slice(page * 3, page * 3 + 3),
    busy = ['running', 'paused'].includes(w.timer.phase),
    life = w.tasks.filter((t) => t.area === 'life' && !t.done)
  useEffect(() => {
    if (busy || mode === 'night' || drawer) return
    let step = 0
    const id = setInterval(() => {
      if (!document.hidden)
        ui({ wander: (['plan', 'study', 'life', 'work'] as const)[step++ % 4] })
    }, 22000)
    return () => clearInterval(id)
  }, [busy, mode, drawer])
  const selected = projects.findIndex((p) => p.id === w.timer.source)
  useEffect(() => {
    if (busy && selected >= 0) setGroup(Math.floor(selected / 3))
  }, [busy, selected])
  const point =
      mode === 'night'
        ? [854, 386]
        : busy
          ? w.topics.some((s) => s.id === w.timer.source)
            ? [196, 482]
            : [
                [162, 175],
                [458, 175],
                [162, 317],
              ][seats.findIndex((s) => s.id === w.timer.source)] || [312, 184]
          : {
              work: [315, 192],
              plan: [548, 483],
              study: [196, 482],
              focus: [946, 211],
              life: [821, 459],
            }[wander] || [315, 192],
    cat =
      mode === 'night'
        ? [888, 388]
        : busy
          ? [point[0] + 42, point[1] + 7]
          : [911, 433]
  return (
    <svg
      className="art"
      viewBox="0 0 1000 510"
      role="group"
      aria-label="项目工位工作室平面图"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <SceneDefs />
      <defs>
        <pattern id="hazard" width="8" height="8" patternUnits="userSpaceOnUse">
          <rect width="8" height="8" fill="#0b0f17" />
          <path
            d="M-2 2l4-4M0 8l8-8m-2 10 4-4"
            stroke="#fbbf24"
            strokeWidth="3"
          />
        </pattern>
      </defs>
      <rect
        x="5"
        y="8"
        width="990"
        height="492"
        rx="2"
        fill={c.plate}
        stroke={c.plateLine}
        filter="url(#furnitureShadow)"
      />
      <path
        d="M1 15V3h12M987 3h12v12M999 495v12h-12M13 507H1v-12"
        stroke={c.sub}
        fill="none"
      />
      <Suite
        room="work"
        meta={projects.length + ' 个项目'}
        pct={
          projects.length
            ? Math.round(
                projects.reduce((s, p) => s + p.progress, 0) / projects.length,
              )
            : undefined
        }
      >
        <rect
          x="17"
          y="44"
          width="582"
          height="268"
          fill="none"
          stroke={c.deskLine}
          strokeDasharray="2 4"
        />
        <rect x="303" y="48" width="10" height="258" fill={c.faint} />
        {Array.from({ length: 26 }, (_, i) => (
          <path key={i} d={`M305 ${52 + i * 10}h6`} stroke={c.deskLine} />
        ))}
        <path
          d="M27 172h266m30 0h266"
          stroke="#38bdf8"
          strokeDasharray="10 6"
          opacity=".55"
        />
        {Array.from({ length: 29 }, (_, i) => (
          <path
            key={i}
            d={`M${20 + i * 20} 312v${i % 5 === 0 ? -7 : -3}`}
            stroke={c.sub}
          />
        ))}
        <text x="22" y="307" fill={c.sub} fontSize="8.5" className="mono">
          ZONE A · {projects.length} PROJECTS
        </text>
        {[
          [27, 51],
          [323, 51],
          [27, 193],
        ].map(([x, y], i) => (
          <Workstation
            key={seats[i]?.id || i}
            project={seats[i]}
            x={x}
            y={y}
            tasks={w.tasks.filter((t) => t.source === seats[i]?.id)}
            focused={busy && w.timer.source === seats[i]?.id}
          />
        ))}
        <TicketTerminal
          tasks={w.tasks
            .filter((t) => t.source === 'work' && !t.done)
            .sort(taskOrder)}
        />
        {max > 0 && (
          <foreignObject x="474" y="7" width="130" height="30">
            <div className="pager" onClick={(e) => e.stopPropagation()}>
              <button
                aria-label="上一组工位"
                disabled={!page}
                onClick={() => setGroup(page - 1)}
              >
                ‹
              </button>
              {page + 1}/{max + 1}
              <button
                aria-label="下一组工位"
                disabled={page === max}
                onClick={() => setGroup(page + 1)}
              >
                ›
              </button>
            </div>
          </foreignObject>
        )}
      </Suite>
      <Suite
        room="focus"
        pct={Math.min(100, Math.round((rounds(w, now) / 6) * 100))}
      >
        <Dial now={now} />
      </Suite>
      <Suite room="study" meta={w.topics.length + ' 个课题'}>
        <StudyDesk
          topic={w.topics[0]}
          hours={duration(minutesFor(w, w.topics[0].id, true, now))}
        />
      </Suite>
      <Suite room="plan" meta="3 个目标" pct={45}>
        <Board w={w} />
      </Suite>
      <Suite room="life">
        <LoungeFurniture night={mode === 'night'} />
        <g transform="translate(18 53)">
          <rect
            width="105"
            height="62"
            rx="4"
            fill={c.card}
            stroke={c.cardLine}
          />
          <rect x="1" y="1" width="103" height="3" fill="#ef5a5a" />
          <text x="9" y="19" fontSize="12.5" fontWeight="700" fill={c.ink}>
            生活清单
          </text>
          {life.slice(0, 2).map((t, i) => (
            <Hit
              key={t.id}
              label={'完成 ' + t.title}
              action={() => toggleTask(t.id)}
              transform={`translate(0 ${i * 17})`}
            >
              <rect x="4" y="23" width="95" height="17" fill="transparent" />
              <rect
                x="9"
                y="27"
                width="8"
                height="8"
                fill="none"
                stroke="#ef5a5a"
              />
              <text x="22" y="34" fontSize="11" fill={c.ink}>
                {t.title.slice(0, 7)}
              </text>
            </Hit>
          ))}
          {!life.length && (
            <text x="9" y="40" fill={c.sub} fontSize="11">
              已全部完成
            </text>
          )}
        </g>
      </Suite>
      {[
        [70, 333, 120],
        [400, 333, 113],
        [680, 222, 89],
      ].map(([x, y, width]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <rect y="-2" width={width} height="16" fill={c.plate} />
          <path d={`M0-2v16m${width} -16v16`} stroke={c.wall} strokeWidth="3" />
          <path
            d={`M4 6h${width - 8}`}
            stroke="#38bdf8"
            strokeDasharray="6 4"
          />
        </g>
      ))}
      <g
        className="character"
        style={{ transform: `translate(${point[0]}px,${point[1]}px)` }}
      >
        <g transform="scale(.82)">
          <Avatar
            shirt={w.shirt}
            seated={busy || mode === 'night'}
            paused={w.timer.phase === 'paused'}
          />
        </g>
      </g>
      <g
        className="character"
        style={{ transform: `translate(${cat[0]}px,${cat[1]}px)` }}
      >
        <Cat />
      </g>
    </svg>
  )
}
