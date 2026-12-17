import { projectFacts } from '../../domain/selectors'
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
function clip(text: string, limit: number) {
  const chars = Array.from(text)
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : text
}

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
  const position = 'translate(' + x + ' ' + y + ')'
  if (!p)
    return (
      <Hit
        label="空闲工位，新建项目"
        action={() => ui({ dialog: { kind: 'project' } })}
        transform={position}
        className="station"
      >
        <rect
          width="266"
          height="98"
          rx="13"
          fill={c.card}
          opacity=".6"
          stroke={c.sub}
          strokeDasharray="5 5"
        />
        <text x="133" y="54" textAnchor="middle" fill={c.sub} fontSize="15">
          ＋ 新建项目
        </text>
        <rect
          width="266"
          height="98"
          rx="13"
          stroke={c.sub}
          fill="none"
          className="hitEdge"
        />
      </Hit>
    )
  const gap = dayGap(nextDeliveryDate(p))
  const facts = projectFacts({ tasks }, p)
  const caption = p.block
    ? '项目阻塞'
    : gap < 0
      ? '交付逾期'
      : gap === 0
        ? '今天交付'
        : gap <= 3
          ? '交付剩 ' + gap + ' 天'
          : focused
            ? '专注中'
            : '推进中'
  const state =
    p.block || gap < 0
      ? '#e24c48'
      : gap <= 3
        ? '#e59619'
        : focused
          ? '#4775ea'
          : '#16ac83'
  const color = p.color
  return (
    <Hit
      label={p.name + '，' + caption + '，' + p.progress + '%'}
      action={() => ui({ drawer: { kind: 'project', id: p.id } })}
      transform={position}
      className="station"
    >
      <title>
        {p.name} · {p.block || caption}
      </title>
      <rect
        width="266"
        height="98"
        rx="13"
        fill={c.table}
        stroke={c.tableEdge}
        strokeWidth="1.5"
        filter="url(#furnitureShadow)"
      />
      <rect x="38" y="7" width="190" height="69" rx="8" fill="#333c50" />
      <rect
        x="43"
        y="12"
        width="180"
        height="59"
        rx="5"
        fill="url(#screen10)"
      />
      <text x="51" y="32" fontSize="15.5" fontWeight="700" fill="#f8fbff">
        {clip(p.name, 8)}
      </text>
      <text
        x="215"
        y="32"
        textAnchor="end"
        fontSize="15"
        fontWeight="700"
        fill="#fff"
        className="mono"
      >
        {p.progress}%
      </text>
      <text x="51" y="49" fontSize="12.5" fill="#c4cfe5">
        {clip(p.stages[p.stage], 5)} {p.stage + 1}/{p.stages.length}
      </text>
      <text x="215" y="49" textAnchor="end" fontSize="12" fill="#c4cfe5">
        {facts.stage === '暂无任务' ? '暂无任务' : '本段 ' + facts.stage}
      </text>
      <rect x="51" y="57" width="164" height="6" rx="3" fill="#3c465d" />
      <rect
        x="51"
        y="57"
        width={1.64 * p.progress}
        height="6"
        rx="3"
        fill={color}
      />
      <g transform="translate(8 19) rotate(-6)">
        <rect width="22" height="22" rx="2" fill="#ffdf76" stroke="#edc657" />
        <path d="M5 7h12M5 12h8" stroke="#bc8b26" strokeWidth="1.3" />
      </g>
      <circle
        cx="247"
        cy="16"
        r="6"
        fill={state}
        className={focused ? 'pulse' : ''}
      />
      <path d="M253 68q10 1 2 6" stroke="#fff" fill="none" strokeWidth="3" />
      <circle cx="246" cy="71" r="9" fill="#fff" stroke={c.tableEdge} />
      <circle cx="246" cy="71" r="6" fill="#936241" />
      <rect x="124" y="76" width="18" height="5" fill="#94a0b3" />
      <rect
        x="86"
        y="80"
        width="94"
        height="12"
        rx="3"
        fill="#f8fafc"
        stroke="#c5cbd6"
      />
      {[0, 1].map((i) => (
        <path
          key={i}
          d={'M91 ' + (84 + i * 4) + 'h84'}
          stroke="#dce2ea"
          strokeWidth="2.4"
          strokeDasharray="4 2"
        />
      ))}
      <rect
        x="192"
        y="80"
        width="10"
        height="13"
        rx="5"
        fill="#fbfcff"
        stroke="#c5cbd6"
      />
      <rect x="12" y="94" width="242" height="4" rx="2" fill={color} />
      <g transform="translate(118 114)">
        <ellipse cy="10" rx="24" ry="5" fill="#0b12201a" />
        <rect x="-20" y="-12" width="40" height="24" rx="11" fill="#536078" />
        <rect x="-17" y="-11" width="34" height="17" rx="8" fill="#6d7890" />
        <rect x="-22" y="5" width="44" height="9" rx="4.5" fill="#3e495e" />
        <path d="M-23 -6v8m46-8v8" stroke="#434e65" strokeWidth="4" />
      </g>
      <g transform="translate(161 104)">
        <rect
          width="101"
          height="22"
          rx="11"
          fill={c.card}
          stroke={c.cardLine}
        />
        <circle cx="13" cy="11" r="3.9" fill={state} />
        <text x="24" y="15.3" fontSize="12.5" fontWeight="600" fill={c.ink}>
          {caption}
        </text>
      </g>
      <rect
        width="266"
        height="98"
        rx="13"
        stroke={color}
        strokeWidth="2.6"
        fill="none"
        className="hitEdge"
      />
    </Hit>
  )
}

export function TicketTerminal({ tasks }: { tasks: Task[] }) {
  const c = usePalette()
  return (
    <g transform="translate(323 193)">
      <rect
        width="266"
        height="105"
        rx="11"
        fill={c.card}
        stroke={c.cardLine}
        filter="url(#smallShadow)"
      />
      <rect x="13" y="12" width="4" height="14" rx="2" fill="#6996ec" />
      <text x="25" y="24" fill={c.ink} fontSize="14" fontWeight="650">
        工作杂活 · {tasks.length}
      </text>
      <Hit
        label="新建工作杂活"
        action={() => ui({ dialog: { kind: 'task', source: 'work' } })}
      >
        <rect x="230" y="6" width="27" height="26" rx="6" fill={c.faint} />
        <path d="M237 19h13m-6.5-6.5v13" stroke={c.sub} strokeWidth="1.8" />
      </Hit>
      {tasks.slice(0, 3).map((t, i) => (
        <Hit
          key={t.id}
          label={'编辑 ' + t.title}
          action={() => ui({ dialog: { kind: 'task', id: t.id } })}
          transform={'translate(0 ' + i * 22 + ')'}
        >
          <rect x="8" y="34" width="250" height="22" fill="transparent" />
          <circle
            cx="17"
            cy="45"
            r="3"
            fill={
              { high: '#ec675e', medium: '#eab141', low: c.sub }[t.priority]
            }
          />
          <text x="28" y="49" fontSize="13" fill={c.ink}>
            {clip(t.title, 14)}
          </text>
          <text x="251" y="49" textAnchor="end" fontSize="12" fill={c.sub}>
            {{ high: '高', medium: '中', low: '低' }[t.priority]}优先
          </text>
        </Hit>
      ))}
      {!tasks.length && (
        <text x="15" y="58" fill={c.sub} fontSize="13">
          暂无待办
        </text>
      )}
    </g>
  )
}
