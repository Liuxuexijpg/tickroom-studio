import { usePalette } from '../studio/palette'
import type { Topic } from '../../domain/model'

const books = ['#8c7ae5', '#f4b265', '#58638a', '#6cbea9', '#d68c8f']
function clip(s: string, n: number) {
  const weight = (c: string) => (c.charCodeAt(0) < 128 ? 0.58 : 1)
  if (Array.from(s).reduce((sum, c) => sum + weight(c), 0) <= n) return s
  let text = '',
    size = 0
  for (const c of s) {
    size += weight(c)
    if (size > n - 1) break
    text += c
  }
  return text + '…'
}
export function StudyDesk({
  topic,
  hours,
  hero = false,
}: {
  topic?: Topic
  hours?: string
  hero?: boolean
}) {
  const c = usePalette()
  return (
    <g transform={hero ? undefined : 'translate(9 39)'}>
      <ellipse cx="143" cy="91" rx="131" ry="5" fill="#8170c422" />
      <rect x="3" y="80" width="278" height="9" rx="4" fill="#bd8a68" />
      <rect x="2" y="77" width="280" height="8" rx="4" fill="#e9bd92" />
      {books.map((color, i) => {
        const h = [44, 55, 50, 41, 45][i]
        return (
          <g
            key={color}
            transform={
              'translate(' +
              (8 + i * 10) +
              ' ' +
              (77 - h) +
              ')' +
              (i === 4 ? ' rotate(12 4 42)' : '')
            }
          >
            <rect width="10" height={h} fill={color} rx="2" />
            <path
              d={'M2 6h6m-6 4h6M2 ' + (h - 6) + 'h6'}
              stroke="#ffffffbb"
              strokeWidth="1.8"
            />
          </g>
        )
      })}
      <rect x="70" y="4" width="153" height="65" rx="8" fill="#4d5069" />
      <rect x="75" y="9" width="143" height="55" rx="4" fill="#20213a" />
      <rect x="132" y="69" width="29" height="6" fill="#989ab0" />
      <rect x="117" y="74" width="59" height="4" rx="2" fill="#78788d" />
      {hero ? (
        <g>
          {[0, 1, 2, 3].map((i) => (
            <g key={i} transform={'translate(90 ' + (20 + 10 * i) + ')'}>
              <rect
                width="6"
                height="6"
                rx="1"
                fill={i < 2 ? '#80debd' : '#55577d'}
              />
              <path
                d={'M13 3h' + [56, 40, 48, 33][i]}
                stroke={i === 0 ? '#e8dbff' : '#979cc7'}
                strokeWidth="3.5"
              />
            </g>
          ))}
          <g transform="translate(173 17)">
            <path
              d="M18 0 30 11 28 24 34 34 22 41 4 36 0 20 9 12Z"
              fill="#b093ff"
            />
            <path d="M18 0 12 24 4 36 0 20 9 12Z" fill="#d2bcff" />
            <path d="M12 24 30 11 28 24 22 41Z" fill="#9560ed" />
            <path d="M12 24 22 41 4 36Z" fill="#744bd7" />
          </g>
        </g>
      ) : (
        <>
          <text x="84" y="31" fontSize="14.5" fontWeight="700" fill="#fff">
            {topic ? clip(topic.name, 8) : '＋ 新建学习课题'}
          </text>
          <text x="84" y="50" fontSize="11.5" fill="#cfc2ff">
            {topic
              ? (topic.obsidian ? 'Obsidian' : '本周学习') + ' · ' + hours
              : '打开学习中心'}
          </text>
        </>
      )}
      <g transform="translate(251 49)">
        <ellipse
          cx="-7"
          cy="-8"
          rx="8"
          ry="17"
          transform="rotate(-38 -7 -8)"
          fill="#44997f"
        />
        <ellipse
          cx="7"
          cy="-11"
          rx="8"
          ry="20"
          transform="rotate(25 7 -11)"
          fill="#6cbc94"
        />
        <ellipse
          cx="11"
          cy="-3"
          rx="7"
          ry="14"
          transform="rotate(58 11 -3)"
          fill="#389577"
        />
        <path
          d="M-13 4H13L10 24Q10 28 5 28H-5Q-10 28-10 24Z"
          fill={c.card}
          stroke={c.cardLine}
        />
        <rect
          x="-15"
          width="30"
          height="7"
          rx="3"
          fill={c.card}
          stroke={c.cardLine}
        />
      </g>
    </g>
  )
}
export function DeskIllustration() {
  return (
    <svg
      className="deskArt"
      aria-hidden="true"
      viewBox="0 0 287 100"
      strokeLinecap="round"
    >
      <StudyDesk hero />
    </svg>
  )
}
