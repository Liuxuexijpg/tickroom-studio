import type { ReactNode } from 'react'
import type { Project, Task } from '../../domain/model'
import { nextDeliveryDate } from '../../domain/workflow'
import { dayGap } from '../../domain/dates'
import { usePalette } from './palette'
import { ui } from '../../store/workspace'
export function Hit({
  label,
  action,
  children,
  transform,
  className,
}: {
  label: string
  action: () => void
  children: ReactNode
  transform?: string
  className?: string
}) {
  return (
    <g
      transform={transform}
      role="button"
      tabIndex={0}
      aria-label={label}
      className={className}
      onClick={(e) => {
        e.stopPropagation()
        action()
      }}
      onKeyDown={(e) => {
        if (
          e.target === e.currentTarget &&
          (e.key === 'Enter' || e.key === ' ')
        ) {
          e.preventDefault()
          e.stopPropagation()
          action()
        }
      }}
    >
      {children}
    </g>
  )
}
function bevel(x: number, y: number, w: number, h: number, k: number) {
  return `M${x + k} ${y}h${w - 2 * k}l${k} ${k}v${h - 2 * k}l-${k} ${k}h-${w - 2 * k}l-${k} -${k}v-${h - 2 * k}z`
}
const rep = (n: number, fn: (i: number) => ReactNode) =>
  Array.from({ length: n }, (_, i) => <g key={i}>{fn(i)}</g>)
export function Workstation({
  project: p,
  x,
  y,
  tasks,
  focused,
}: {
  project?: Project
  x: number
  y: number
  tasks: Task[]
  focused: boolean
}) {
  const c = usePalette()
  if (!p)
    return (
      <g transform={`translate(${x} ${y})`}>
        <path
          d={bevel(0, 0, 266, 94, 10)}
          fill="none"
          stroke={c.deskLine}
          strokeDasharray="5 4"
        />
        <text x="133" y="47" textAnchor="middle" fill={c.sub}>
          VACANT
        </text>
        <text x="133" y="63" textAnchor="middle" fontSize="11" fill={c.sub}>
          空闲工位
        </text>
      </g>
    )
  const gap = dayGap(nextDeliveryDate(p)),
    near = gap <= 3,
    led = p.block ? '#ef4444' : focused ? '#38bdf8' : '#22c55e',
    state = p.block ? '#ef4444' : near ? '#f59e0b' : '#10b981',
    color = p.color,
    caption = p.block
      ? '等待协作'
      : near
        ? gap <= 0
          ? '交付到期'
          : '交付剩 ' + gap + ' 天'
        : '推进中'
  return (
    <Hit
      label={p.name + '，' + caption + '，' + p.progress + '%'}
      action={() => ui({ drawer: { kind: 'project', id: p.id } })}
      transform={`translate(${x} ${y})`}
      className="station"
    >
      <title>
        {p.name} · {p.block || caption}
      </title>
      <path
        d={bevel(0, 0, 266, 94, 10)}
        fill={c.desk}
        stroke={c.wall}
        strokeWidth="1.8"
        filter="url(#furnitureShadow)"
      />
      <path
        d={bevel(4, 4, 258, 86, 7)}
        fill="none"
        stroke={c.deskLine}
        strokeWidth=".8"
      />
      <rect
        x="10"
        y="85"
        width="246"
        height="5"
        fill={p.block ? 'url(#hazard)' : c.wall}
      />
      {!p.block && (
        <rect x="10" y="85" width={2.46 * p.progress} height="5" fill={color} />
      )}
      <path d="M0 22h5m-5 8h5m256-8h5m-5 8h5" stroke={color} strokeWidth="2" />
      <path
        d={bevel(10, 7, 200, 64, 6)}
        fill="#0d1118"
        stroke="#30384a"
        strokeWidth="1.4"
      />
      <path d={bevel(14, 11, 192, 56, 4)} fill="url(#screen10)" />
      {rep(9, (i) => (
        <rect x="14" y={15 + i * 6} width="192" height=".6" fill="#ffffff07" />
      ))}
      <path d="M14 12h40m4 0h8" stroke={color} strokeWidth="2" />
      <text x="21" y="30" fontSize="15.5" fontWeight="700" fill="#f5f7ff">
        {p.name.length > 9 ? p.name.slice(0, 8) + '…' : p.name}
      </text>
      <text
        x="199"
        y="30"
        textAnchor="end"
        className="mono"
        fontSize="15.5"
        fontWeight="700"
        fill={p.block ? '#ff5d5d' : color}
      >
        {p.block ? 'BLOCK' : p.progress + '%'}
      </text>
      <text x="21" y="45" fontSize="10.5" className="mono" fill="#8d9abb">
        <title>{p.stages[p.stage]}</title>STG {p.stage + 1}/{p.stages.length} ·{' '}
        {p.stages[p.stage].length > 5
          ? p.stages[p.stage].slice(0, 4) + '…'
          : p.stages[p.stage]}{' '}
        · TSK {tasks.filter((t) => t.done).length}/{tasks.length}
      </text>
      {rep(20, (i) => (
        <rect
          x={21 + i * 8.9}
          y="53"
          width="7"
          height="6"
          rx=".6"
          fill={i < Math.round(p.progress / 5) ? color : '#1c2438'}
        />
      ))}
      <text
        x="199"
        y="64"
        textAnchor="end"
        fill="#56627f"
        fontSize="8.5"
        className="mono"
      >
        #{p.id.slice(0, 5).toUpperCase()}
      </text>
      <path
        d={bevel(216, 7, 42, 64, 5)}
        fill={c.dev}
        stroke={c.wall}
        strokeWidth="1.4"
      />
      <text
        x="237"
        y="19"
        textAnchor="middle"
        fill="#7a8699"
        fontSize="7.5"
        className="mono"
      >
        SYS
      </text>
      <rect x="222" y="23" width="30" height="8" fill="#05070b" />
      <rect
        x="224"
        y="25"
        width={26 * (p.block ? 0.25 : Math.max(0.15, p.progress / 100))}
        height="4"
        fill={led}
      />
      {rep(4, (i) => (
        <>
          <rect
            x="222"
            y={36 + i * 6}
            width="30"
            height="3.4"
            fill={c.devSoft}
          />
          <circle
            cx="249"
            cy={37.7 + i * 6}
            r="1.3"
            fill={i === 0 ? led : '#475569'}
          />
        </>
      ))}
      <circle
        cx="237"
        cy="63"
        r="3.4"
        fill={led}
        className={p.block ? 'pulse' : ''}
        filter="url(#glow10)"
      />
      <path d={bevel(64, 75, 104, 9, 2)} fill={c.kb} stroke={c.wall} />
      {rep(16, (i) => (
        <rect
          x={67 + i * 6.15}
          y="77.5"
          width="4.4"
          height="4"
          fill={c.kbLine}
        />
      ))}
      <path d={bevel(176, 74, 30, 11, 2)} fill={c.dev} stroke={c.wall} />
      <path d="M180 78h22m-22 3h14" stroke={color} />
      <g transform="translate(118 109)">
        <ellipse cy="15" rx="22" ry="3.5" fill="#0b122020" />
        <path
          d="M0 6l-15 9M0 6l15 9M0 6v12"
          stroke={c.wall}
          strokeWidth="2.4"
        />
        <path d={bevel(-17, -10, 34, 20, 5)} fill={c.dev} stroke={c.wall} />
        <path d={bevel(-12, -6, 24, 12, 3)} fill={c.devSoft} />
        <rect x="-2" y="-5" width="4" height="10" fill={color} />
        <path d={bevel(-18, 9, 36, 9, 3)} fill={c.dev} stroke={c.wall} />
        <path d="M-21-6v16m41-16v16" stroke={c.wall} strokeWidth="5" />
      </g>
      <g transform="translate(165 98)">
        <path d={bevel(0, 0, 96, 18, 4)} fill={c.card} stroke={state} />
        <rect x="9" y="6" width="6" height="6" fill={state} />
        <text x="20" y="13" fontSize="11" fontWeight="700" fill={state}>
          {caption}
        </text>
      </g>
      <path
        className="hitEdge"
        d={bevel(0, 0, 266, 94, 10)}
        fill="none"
        stroke={color}
        strokeWidth="2.6"
      />
    </Hit>
  )
}
export function TicketTerminal({ tasks }: { tasks: Task[] }) {
  const c = usePalette()
  return (
    <g transform="translate(323 193)">
      <path
        d={bevel(0, 0, 266, 87, 10)}
        fill={c.desk}
        stroke={c.wall}
        strokeWidth="1.8"
      />
      <path d={bevel(6, 6, 254, 75, 6)} fill="#0d1118" stroke="#30384a" />
      <rect x="6" y="6" width="254" height="17" fill="#151b26" />
      <text x="14" y="18" fontSize="10" className="mono" fill="#38bdf8">
        &gt; TICKETS
      </text>
      <text x="86" y="18" fontSize="10.5" fill="#cbd5e1">
        工作杂活
      </text>
      <text
        x="252"
        y="18"
        textAnchor="end"
        fontSize="9.5"
        fill="#7a8699"
        className="mono"
      >
        {String(tasks.length).padStart(2, '0')} OPEN
      </text>
      {tasks.slice(0, 3).map((t, i) => (
        <Hit
          key={t.id}
          label={'编辑 ' + t.title}
          action={() => ui({ dialog: { kind: 'task', id: t.id } })}
          transform={`translate(0 ${i * 18})`}
        >
          <rect x="8" y="24" width="250" height="17" fill="transparent" />
          <rect
            x="13"
            y="29"
            width="3"
            height="8"
            fill={t.priority === 'high' ? '#ef4444' : '#eab308'}
          />
          <text x="22" y="37" fontSize="9.5" className="mono" fill="#64748b">
            #{t.id.slice(-3).padStart(3, '0')}
          </text>
          <text x="54" y="37" fontSize="11.5" fill="#e2e8f0">
            {t.title.slice(0, 14)}
          </text>
          <text x="250" y="37" textAnchor="end" fontSize="9.5" fill="#f59e0b">
            {{ high: '高', medium: '中', low: '低' }[t.priority]}级
          </text>
        </Hit>
      ))}
      {!tasks.length && (
        <text x="14" y="46" fill="#22c55e" fontSize="11">
          ALL CLEAR · 已全部完成
        </text>
      )}
      <rect
        x="14"
        y="74"
        width="6"
        height="1.5"
        fill="#38bdf8"
        className="pulse"
      />
    </g>
  )
}
