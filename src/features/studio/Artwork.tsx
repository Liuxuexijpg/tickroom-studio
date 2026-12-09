import { usePalette } from './palette'
import type { Topic } from '../../domain/model'
export function SceneDefs() {
  const c = usePalette()
  return (
    <defs>
      <linearGradient id="screen10" x2="1" y2="1">
        <stop stopColor="#141b33" />
        <stop offset="1" stopColor="#0a0f1f" />
      </linearGradient>
      <pattern id="grid10" width="20" height="20" patternUnits="userSpaceOnUse">
        <path
          d="M20 0H0v20"
          fill="none"
          stroke={c.grid}
          strokeWidth=".6"
          opacity={c.gridOp}
        />
      </pattern>
      <pattern id="rug10" width="8" height="8" patternUnits="userSpaceOnUse">
        <path d="M0 8 8 0" stroke={c.sub} opacity=".2" strokeWidth="1" />
      </pattern>
      <radialGradient id="warm10">
        <stop stopColor="#ffd58a" stopOpacity=".75" />
        <stop offset="1" stopColor="#ffd58a" stopOpacity="0" />
      </radialGradient>
      <filter id="furnitureShadow" x="-30%" y="-40%" width="175%" height="205%">
        <feDropShadow
          dx="0"
          dy="3"
          stdDeviation="2.5"
          floodColor="#0b1220"
          floodOpacity={c.shadow}
        />
      </filter>
      <filter id="smallShadow" x="-25%" y="-35%" width="165%" height="195%">
        <feDropShadow
          dx="0"
          dy="1.5"
          stdDeviation="1.2"
          floodColor="#0b1220"
          floodOpacity={c.shadow}
        />
      </filter>
      <filter id="glow10" x="-80%" y="-80%" width="260%" height="260%">
        <feGaussianBlur stdDeviation="2" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  )
}
export function StudyDesk({ topic, hours }: { topic: Topic; hours: string }) {
  const c = usePalette()
  return (
    <>
      <g transform="translate(16 46) scale(1)">
        <g filter="url(#furnitureShadow)">
          <rect
            x="0"
            y="0"
            width="56"
            height="82"
            rx="3"
            fill={c.dev}
            stroke={c.devLine}
            strokeWidth="1.2"
          />
        </g>
        <rect
          x="5"
          y="6"
          width="46"
          height="9"
          rx="1.5"
          fill={c.devSoft}
          stroke={c.devLine}
          strokeWidth="0.6"
        />
        <circle
          cx="11"
          cy="10.5"
          r="1.7"
          fill="#38bdf8"
          stroke="none"
          strokeWidth="0"
        />
        <path d="M24 10.5h22" fill="none" stroke={c.devLine} strokeWidth="1" />
        <rect
          x="5"
          y="18"
          width="46"
          height="9"
          rx="1.5"
          fill={c.devSoft}
          stroke={c.devLine}
          strokeWidth="0.6"
        />
        <circle
          cx="11"
          cy="22.5"
          r="1.7"
          fill="#22c55e"
          stroke="none"
          strokeWidth="0"
          className="pulse"
        />
        <path d="M24 22.5h22" fill="none" stroke={c.devLine} strokeWidth="1" />
        <rect
          x="5"
          y="30"
          width="46"
          height="9"
          rx="1.5"
          fill={c.devSoft}
          stroke={c.devLine}
          strokeWidth="0.6"
        />
        <circle
          cx="11"
          cy="34.5"
          r="1.7"
          fill="#22c55e"
          stroke="none"
          strokeWidth="0"
        />
        <circle
          cx="17"
          cy="34.5"
          r="1.7"
          fill="#f59e0b"
          stroke="none"
          strokeWidth="1.5"
        />
        <path d="M24 34.5h22" fill="none" stroke={c.devLine} strokeWidth="1" />
        <rect
          x="5"
          y="42"
          width="46"
          height="9"
          rx="1.5"
          fill={c.devSoft}
          stroke={c.devLine}
          strokeWidth="0.6"
        />
        <circle
          cx="11"
          cy="46.5"
          r="1.7"
          fill="#38bdf8"
          stroke="none"
          strokeWidth="0"
          className="pulse"
        />
        <path d="M24 46.5h22" fill="none" stroke={c.devLine} strokeWidth="1" />
        <rect
          x="5"
          y="54"
          width="46"
          height="9"
          rx="1.5"
          fill={c.devSoft}
          stroke={c.devLine}
          strokeWidth="0.6"
        />
        <circle
          cx="11"
          cy="58.5"
          r="1.7"
          fill="#22c55e"
          stroke="none"
          strokeWidth="0"
        />
        <path d="M24 58.5h22" fill="none" stroke={c.devLine} strokeWidth="1" />
        <rect
          x="5"
          y="66"
          width="46"
          height="9"
          rx="1.5"
          fill={c.devSoft}
          stroke={c.devLine}
          strokeWidth="0.6"
        />
        <circle
          cx="11"
          cy="70.5"
          r="1.7"
          fill="#22c55e"
          stroke="none"
          strokeWidth="0"
          className="pulse"
        />
        <path d="M24 70.5h22" fill="none" stroke={c.devLine} strokeWidth="1" />
        <text
          x="28"
          y="80"
          fontSize="7.5"
          fill="#64748b"
          fontWeight="700"
          textAnchor="middle"
          className="digits10"
        >
          NAS
        </text>
      </g>
      <g transform="translate(89 49) scale(1)">
        <g filter="url(#furnitureShadow)">
          <rect
            x="0"
            y="0"
            width="195"
            height="62"
            rx="4"
            fill={c.desk}
            stroke={c.deskLine}
            strokeWidth="1.2"
          />
        </g>
        <rect
          x="1"
          y="56"
          width="193"
          height="5"
          rx="0"
          fill={c.deskEdge}
          stroke="none"
          strokeWidth="1.6"
        />
        <g filter="url(#smallShadow)">
          <rect
            x="8"
            y="5"
            width="158"
            height="42"
            rx="4"
            fill="#1a1f2a"
            stroke="#2e3544"
            strokeWidth="1"
          />
        </g>
        <rect
          x="11"
          y="8"
          width="152"
          height="36"
          rx="2"
          fill="url(#screen10)"
          stroke="none"
          strokeWidth="1.6"
        />
        <rect
          x="11"
          y="8"
          width="152"
          height="1.4"
          rx="0"
          fill="#7c5cff"
          stroke="none"
          strokeWidth="1.6"
        />
        <text
          x="18"
          y="24"
          fontSize="13.5"
          fill="#f5f7ff"
          fontWeight="700"
          textAnchor="start"
        >
          {topic.name}
        </text>
        <text
          x="18"
          y="38"
          fontSize="10.5"
          fill="#b4a6ff"
          fontWeight="520"
          textAnchor="start"
        >
          {'[[' + (topic.notes[0] || '学习笔记') + ']] · ' + hours}
        </text>
        <rect
          x="60"
          y="50"
          width="48"
          height="4"
          rx="1.5"
          fill={c.kb}
          stroke={c.kbLine}
          strokeWidth="0.6"
        />
        <rect
          x="172"
          y="10"
          width="16"
          height="25"
          rx="2.5"
          fill={c.dev}
          stroke="none"
          strokeWidth="1.6"
        />
        <rect
          x="174"
          y="12"
          width="12"
          height="21"
          rx="1.5"
          fill="#1e293b"
          stroke="none"
          strokeWidth="1.6"
        />
      </g>
      <g transform="translate(184 122) scale(1)">
        <circle
          cx="0"
          cy="0"
          r="10"
          fill={c.dev}
          stroke={c.devLine}
          strokeWidth="1"
        />
        <circle
          cx="0"
          cy="0"
          r="4"
          fill="#7c5cff"
          stroke="none"
          strokeWidth="1.5"
        />
      </g>
    </>
  )
}
export function LoungeFurniture({ night }: { night: boolean }) {
  const c = usePalette()
  return (
    <>
      <g transform="translate(155 18) scale(1)">
        <g filter="url(#smallShadow)">
          <rect
            x="0"
            y="0"
            width="115"
            height="46"
            rx="3"
            fill={c.dev}
            stroke={c.devLine}
            strokeWidth="1"
          />
        </g>
        <rect
          x="4"
          y="4"
          width="107"
          height="38"
          rx="1"
          fill={night ? '#0b1530' : c.sky}
          stroke="none"
          strokeWidth="1.6"
        />
        <circle
          cx={night ? 90 : 86}
          cy="13"
          r={night ? 5 : 6}
          fill={night ? '#fde68a' : '#fff7cc'}
          stroke="none"
          strokeWidth="1.5"
        />
        <path
          d="M4 36q18-14 35-7t37-3q21-10 35-2v18H4z"
          fill={c.hill}
          stroke="none"
          strokeWidth="1.6"
        />
        <path
          d="M14 42v-12h6v-6h5v18M78 42v-15h7v15"
          fill="none"
          stroke="#ffffff55"
          strokeWidth="1"
        />
        <rect
          x="56"
          y="4"
          width="3"
          height="38"
          rx="0"
          fill={c.dev}
          stroke="none"
          strokeWidth="1.6"
        />
      </g>
      <rect
        x="74"
        y="140"
        width="218"
        height="61"
        rx="4"
        fill={c.rug}
        stroke={c.cardLine}
        strokeWidth="1"
      />
      <rect
        x="78"
        y="144"
        width="210"
        height="53"
        rx="2"
        fill="url(#rug10)"
        stroke="none"
        strokeWidth="1.6"
      />
      <g transform="translate(128 103) scale(1)">
        <g filter="url(#furnitureShadow)">
          <rect
            x="0"
            y="4"
            width="151"
            height="64"
            rx="8"
            fill={c.sofa}
            stroke={c.devLine}
            strokeWidth="1.2"
          />
        </g>
        <rect
          x="4"
          y="-2"
          width="143"
          height="22"
          rx="7"
          fill={c.sofaSoft}
          stroke={c.devLine}
          strokeWidth="1"
        />
        <rect
          x="12"
          y="18"
          width="62"
          height="36"
          rx="6"
          fill={c.sofaSoft}
          stroke={c.devLine}
          strokeWidth="0.8"
        />
        <rect
          x="77"
          y="18"
          width="62"
          height="36"
          rx="6"
          fill={c.sofaSoft}
          stroke={c.devLine}
          strokeWidth="0.8"
        />
        <rect
          x="-3"
          y="10"
          width="14"
          height="50"
          rx="5"
          fill={c.sofa}
          stroke={c.devLine}
          strokeWidth="1"
        />
        <rect
          x="140"
          y="10"
          width="14"
          height="50"
          rx="5"
          fill={c.sofa}
          stroke={c.devLine}
          strokeWidth="1"
        />
        <path
          d="M19 10l22-3 4 21-23 4z"
          fill="#ef5a5a"
          stroke="none"
          strokeWidth="1.6"
        />
        <path
          d="M106 9l22 4-4 18-22-4z"
          fill="#38bdf8"
          stroke="none"
          strokeWidth="1.6"
        />
      </g>
      <g transform="translate(103 167) scale(1)">
        <g filter="url(#furnitureShadow)">
          <rect
            x="-26"
            y="-14"
            width="52"
            height="28"
            rx="4"
            fill={c.desk}
            stroke={c.deskLine}
            strokeWidth="1.2"
          />
        </g>
        <g transform="translate(-1 -1) scale(0.7)">
          <ellipse
            cx="0"
            cy="2"
            rx="10"
            ry="4"
            fill="#0b122020"
            stroke="none"
            strokeWidth="1.5"
          />
          <path
            d="M6-4q8-3 7 2 0 4-7 3"
            fill="none"
            stroke={c.sub}
            strokeWidth="2"
          />
          <path
            d="M-7-6h14l-1 9q-6 4-12 0z"
            fill={c.card}
            stroke={c.deskLine}
            strokeWidth="1"
          />
          <ellipse
            cx="0"
            cy="-6"
            rx="7"
            ry="2.5"
            fill="#6b4a33"
            stroke="none"
            strokeWidth="1.5"
          />
        </g>
      </g>
      <g transform="translate(306 130) scale(1)">
        <circle
          cx="0"
          cy="0"
          r="10"
          fill={c.dev}
          stroke={c.devLine}
          strokeWidth="1"
        />
        <path
          d="M0 0v-48q0-14-16-16"
          fill="none"
          stroke={c.devLine}
          strokeWidth="3"
        />
        <rect
          x="-28"
          y="-70"
          width="20"
          height="7"
          rx="3"
          fill="#fbbf24"
          stroke="none"
          strokeWidth="0"
        />
        <rect
          x="-26"
          y="-64"
          width="16"
          height="2"
          rx="1"
          fill="#fde68a"
          stroke="none"
          strokeWidth="1.6"
        />
      </g>
      <g transform="translate(250 226) scale(1)">
        <ellipse
          cx="0"
          cy="3"
          rx="13"
          ry="3"
          fill="#0b122022"
          stroke="none"
          strokeWidth="1.5"
        />
        <circle
          cx="0"
          cy="0"
          r="12"
          fill={c.dev}
          stroke={c.devLine}
          strokeWidth="1.2"
        />
        <circle
          cx="0"
          cy="0"
          r="7"
          fill={c.devSoft}
          stroke="none"
          strokeWidth="1.5"
        />
        <circle
          cx="0"
          cy="-7"
          r="1.8"
          fill="#38bdf8"
          stroke="none"
          strokeWidth="0"
          className="pulse"
        />
      </g>
      <g transform="translate(36 191) scale(0.72)">
        <ellipse
          cx="2"
          cy="10"
          rx="16"
          ry="4"
          fill="#0b122020"
          stroke="none"
          strokeWidth="1.5"
        />
        <g filter="url(#smallShadow)">
          <rect
            x="-11"
            y="-8"
            width="22"
            height="18"
            rx="3"
            fill={c.dev}
            stroke={c.devLine}
            strokeWidth="1"
          />
        </g>
        <rect
          x="-11"
          y="-8"
          width="22"
          height="3"
          rx="1"
          fill={c.devSoft}
          stroke="none"
          strokeWidth="1.6"
        />
        <path
          d="M0-6l-2-22m2 18 12-12m-12 10-11-8"
          fill="none"
          stroke={c.plantD}
          strokeWidth="2.2"
        />
        <ellipse
          cx="-9"
          cy="-18"
          rx="10"
          ry="13"
          fill={c.plant}
          stroke="none"
          strokeWidth="1.5"
        />
        <ellipse
          cx="5"
          cy="-28"
          rx="9"
          ry="13"
          fill={c.plantD}
          stroke="none"
          strokeWidth="1.5"
        />
        <ellipse
          cx="13"
          cy="-16"
          rx="9"
          ry="11"
          fill={c.plant}
          stroke="none"
          strokeWidth="1.5"
        />
      </g>
      {night && <circle cx="288" cy="70" r="48" fill="url(#warm10)" />}
    </>
  )
}
export function Avatar({
  shirt,
  seated,
  paused,
}: {
  shirt: string
  seated: boolean
  paused: boolean
}) {
  return (
    <>
      <ellipse
        cx="0"
        cy="0"
        rx="13"
        ry="3.3"
        fill="#0b122030"
        stroke="none"
        strokeWidth="1.5"
      />
      <path
        d={seated ? 'M-6-8l-5 5-4 1m16-7 5 6 5 1' : 'M-5-10v9h-4m12-9v9h5'}
        fill="none"
        stroke="#1f2937"
        strokeWidth="3.7"
      />
      <path
        d="M-10-23q2-5 9-5 9 0 12 6l-1 14h-21z"
        fill={shirt}
        stroke="#1f2937"
        strokeWidth="1.2"
      />
      <path d="M-4-27l4 6 4-6" fill="none" stroke="#ffffff88" strokeWidth="1" />
      <path
        d={paused ? 'M-9-22l-8-8m24 8 8-8' : 'M-9-20l-3 8m22-9 3 8'}
        fill="none"
        stroke={shirt}
        strokeWidth="3.2"
      />
      <ellipse
        cx="0"
        cy="-34"
        rx="11.5"
        ry="11"
        fill="#f2d3bd"
        stroke="#8a7a6e"
        strokeWidth="1"
      />
      <path
        d="M-12-32q-4-15 8-17 13-2 16 9l-2 8-3-7q-8 5-16 3l-2 5z"
        fill="#111827"
        stroke="#111827"
        strokeWidth="1"
      />
      <circle
        cx="-4"
        cy="-33"
        r="1"
        fill="#111827"
        stroke="none"
        strokeWidth="1.5"
      />
      <circle
        cx="5"
        cy="-33"
        r="1"
        fill="#111827"
        stroke="none"
        strokeWidth="1.5"
      />
      <path
        d="M-13-35q0-16 13-16t13 16"
        fill="none"
        stroke="#111827"
        strokeWidth="2.4"
      />
      <rect
        x="-16"
        y="-39"
        width="5"
        height="10"
        rx="2"
        fill="#38bdf8"
        stroke="none"
        strokeWidth="1.6"
      />
      <rect
        x="11"
        y="-39"
        width="5"
        height="10"
        rx="2"
        fill="#38bdf8"
        stroke="none"
        strokeWidth="1.6"
      />
    </>
  )
}
export function Cat() {
  return (
    <>
      <ellipse
        cx="0"
        cy="0"
        rx="18"
        ry="3"
        fill="#0b122028"
        stroke="none"
        strokeWidth="1.5"
      />
      <g className="tail">
        <path
          d="M10-3q13 2 13-7 0-4-4-4"
          fill="none"
          stroke="#8b95a3"
          strokeWidth="4"
        />
      </g>
      <ellipse
        cx="1"
        cy="-5"
        rx="13"
        ry="6"
        fill="#b6bec9"
        stroke="#6b7482"
        strokeWidth="1"
      />
      <path
        d="M-15-8l1-8 5 4 6-3 1 7q0 6-7 6-8-1-6-6z"
        fill="#c9d0d9"
        stroke="#6b7482"
        strokeWidth="1"
      />
      <path
        d="M-12-7l2 1m4-2 2 1"
        fill="none"
        stroke="#374151"
        strokeWidth="1"
      />
      <circle
        cx="-5"
        cy="-3"
        r="1.8"
        fill="#38bdf8"
        stroke="none"
        strokeWidth="0"
        className="pulse"
      />
    </>
  )
}
