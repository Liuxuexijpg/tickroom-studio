import { useEffect, useRef, useState } from 'react'
import { Panel } from '../../components/Common'
import { desktop, notify, ui } from '../../store/workspace'
import { unwrap } from '../../domain/desktop'
import type { CompanionInfo } from '../../domain/companion'
import { assistantNames, type Assistant } from '../../domain/agent'
import {
  aggregateUsage,
  displayApp,
  usageTime,
  normalizedApp,
  type UsageCommand,
  type UsageView,
} from '../../domain/usage'
import { offsetDate } from '../../domain/dates'

function LinkAssistant({
  client,
  info,
  busy,
  toggle,
}: {
  client: Assistant
  info: CompanionInfo
  busy: boolean
  toggle: (allow: boolean, readOnly?: boolean) => void
}) {
  const allowed = info.clients.includes(client)
  const readonly = info.readers?.includes(client)
  const config =
    client === 'codex'
      ? "codex mcp add tickroom -- node '" +
        info.path.replaceAll("'", "''") +
        "' codex"
      : JSON.stringify(
          {
            mcpServers: {
              tickroom: {
                type: 'stdio',
                command: 'node',
                args: [info.path, client],
              },
            },
          },
          null,
          2,
        )
  const last = info.recent[client]
  const input = useRef<HTMLTextAreaElement>(null)
  return (
    <div className="bridgeClient">
      <div className="bridgeSwitch">
        <span>
          <b>{assistantNames[client]}</b>
          <small>
            {info.detected?.includes(client)
              ? '发现本机配置目录'
              : '未发现默认配置目录'}
            {allowed ? (readonly ? ' · 只读' : ' · 可提建议') : ''}
          </small>
          <small>
            {!allowed
              ? '尚未授权'
              : last
                ? '最近调用 · ' + new Date(last).toLocaleTimeString('zh-CN')
                : '已授权 · 等待首次调用'}
          </small>
        </span>
        <button disabled={busy} onClick={() => toggle(!allowed)}>
          {allowed ? '断开' : '授权连接'} {assistantNames[client]}
        </button>
      </div>
      <button
        type="button"
        className="link"
        disabled={busy}
        onClick={() => toggle(true, !readonly)}
      >
        {allowed ? (readonly ? '允许提交建议' : '改为只读') : '仅授权查询'}{' '}
        {assistantNames[client]}
      </button>
      {allowed && (
        <details open={!last || undefined}>
          <summary>
            {client === 'codex' ? 'PowerShell 配置命令' : 'MCP 配置 JSON'}
          </summary>
          <p>
            {client === 'codex'
              ? '在 PowerShell 执行一次，然后重新打开 Codex 会话。'
              : '在 WorkBuddy 的 MCP 连接器设置里添加本地服务，粘贴下方配置。已有服务请保留，只合并 tickroom 一项。'}
          </p>
          <textarea
            ref={input}
            rows={client === 'codex' ? 3 : 10}
            aria-label={assistantNames[client] + ' 配置'}
            readOnly
            value={config}
            onFocus={(e) => e.target.select()}
          />
          <div className="actions">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(config)
                  notify('连接配置已复制')
                } catch {
                  input.current?.focus()
                  input.current?.select()
                  notify('已选中，请按 Ctrl + C 复制')
                }
              }}
            >
              复制配置
            </button>
            <small>在助手里试试「用刻间查一下今天的任务」</small>
          </div>
        </details>
      )}
    </div>
  )
}
function UsageSettings() {
  const [data, set] = useState<UsageView>()
  const [busy, saving] = useState(false)
  const [message, error] = useState('')
  const [range, days] = useState(1)
  const [input, type] = useState('')
  async function load(command?: UsageCommand) {
    if (!desktop?.usage) return
    saving(true)
    error('')
    try {
      set(unwrap(await desktop.usage(command)))
      if (command?.kind === 'exclude') type('')
    } catch {
      error('未能更新软件用时，请检查进程名和本机设置。')
    } finally {
      saving(false)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  const rows = aggregateUsage(
    data?.days.filter((d) => d.day >= offsetDate(1 - range)) || [],
  )
  const total = rows.reduce((s, r) => s + r.seconds, 0)
  const exclude = (app: string) => {
    if (confirm('停止统计 ' + displayApp(app) + '，并移除它的本机用时记录？'))
      void load({ kind: 'exclude', app, value: true })
  }
  return (
    <section className="appUsageSettings">
      <div className="bridgeSwitch">
        <span>
          <b>软件用时</b>
          <small>
            {data?.enabled
              ? data.paused
                ? '已暂停'
                : '统计中 · Windows 前台应用'
              : '已关闭 · 默认不采集'}
          </small>
        </span>
        <div className="actions">
          {data?.enabled && (
            <button
              disabled={busy}
              onClick={() => void load({ kind: 'pause', value: !data.paused })}
            >
              {data.paused ? '继续统计' : '暂停统计'}
            </button>
          )}
          <button
            disabled={busy || !data}
            onClick={() =>
              void load({ kind: 'enabled', value: !data?.enabled })
            }
          >
            {data?.enabled ? '关闭统计' : '开启统计'}
          </button>
        </div>
      </div>
      <p>
        每 10 秒核对前台应用，锁屏或空闲满 3 分钟停止计时。只在本机保留最近 14
        天各进程的每日合计。不会读取窗口标题、网址、按键或屏幕内容。关闭后保留已有记录。
      </p>
      {(message || data?.warning) && (
        <p role="alert" className="red">
          {message || data?.warning}
        </p>
      )}
      {data && (
        <>
          {(data.enabled || !!data.days.length) && (
            <>
              <div className="usagePeriods">
                {[1, 7, 14].map((n) => (
                  <button
                    key={n}
                    aria-pressed={range === n}
                    onClick={() => days(n)}
                  >
                    {n === 1 ? '今天' : '近 ' + n + ' 天'}
                  </button>
                ))}
                <button
                  className="link blue"
                  disabled={busy}
                  onClick={() => void load()}
                >
                  刷新
                </button>
              </div>
              {rows.length ? (
                <>
                  <b>
                    {usageTime(total)} · {rows.length} 个应用
                  </b>
                  <div className="appRows">
                    {rows.map((r) => (
                      <div key={r.app}>
                        <span title={r.app}>{displayApp(r.app)}</span>
                        <span className="usageBar">
                          <i
                            style={{
                              width:
                                Math.max(
                                  1,
                                  (100 * r.seconds) / rows[0].seconds,
                                ) + '%',
                            }}
                          />
                        </span>
                        <small>{usageTime(r.seconds)}</small>
                        <button
                          className="link"
                          disabled={busy}
                          aria-label={'排除 ' + displayApp(r.app)}
                          onClick={() => exclude(r.app)}
                        >
                          排除
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <small>
                  这段时间还没有统计。切换应用和较长的采样间隔不计时。
                </small>
              )}
            </>
          )}
          <details className="excludeApps">
            <summary>
              排除应用与清除数据 · 已排除 {data.hidden.length} 个
            </summary>
            <p>按进程名称排除，可先设置再开启。恢复统计后从零开始。</p>
            <div className="actions">
              <input
                placeholder="进程名，例如 chrome.exe"
                aria-label="排除进程名"
                maxLength={90}
                value={input}
                onChange={(e) => type(e.target.value)}
              />
              <button
                disabled={busy || !normalizedApp(input)}
                onClick={() => exclude(normalizedApp(input))}
              >
                添加排除
              </button>
            </div>
            <div className="actions">
              {data.hidden.map((app) => (
                <button
                  key={app}
                  disabled={busy}
                  onClick={() =>
                    void load({ kind: 'exclude', app, value: false })
                  }
                >
                  {displayApp(app)} · 恢复
                </button>
              ))}
            </div>
            <button
              className="link red"
              disabled={busy || !data.days.length}
              onClick={() => {
                if (
                  confirm(
                    '清除本机全部软件用时？已有任务、日报和排除列表会保留。',
                  )
                )
                  void load({ kind: 'clear' })
              }}
            >
              清除全部软件用时
            </button>
          </details>
        </>
      )}
    </section>
  )
}
export function CompanionSettings({ home }: { home?: string }) {
  const [info, set] = useState<CompanionInfo>()
  const [busy, saving] = useState(false)
  const [message, error] = useState('')
  const seq = useRef(0)
  const changing = useRef(false)
  async function refresh(update?: () => Promise<CompanionInfo>) {
    if (!desktop?.companion || changing.current) return
    const ticket = ++seq.current
    if (update) {
      changing.current = true
      saving(true)
    }
    try {
      const next = update ? await update() : unwrap(await desktop.companion())
      if (ticket === seq.current) {
        set(next)
        if (update) error('')
      }
    } catch (e) {
      if (ticket === seq.current)
        error(e instanceof Error ? e.message : '未能读取助手设置。')
    } finally {
      if (update) {
        changing.current = false
        saving(false)
      }
    }
  }
  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (!document.hidden) void refresh()
    }, 7000)
    return () => {
      clearInterval(timer)
      seq.current++
    }
  }, [home])
  if (!desktop?.companion) return null
  return (
    <Panel title="悬浮工作台与助手" className="companionPanel">
      <div className="companionOptions">
        <section>
          <div className="bridgeSwitch">
            <span>
              <b>悬浮工作台</b>
              <small>置顶小窗 · 可拖动，位置自动保存</small>
            </span>
            <button
              disabled={busy || !info}
              onClick={() =>
                void refresh(async () =>
                  unwrap(await desktop!.widget!(!info?.widget)),
                )
              }
            >
              {info?.widget ? '关闭悬浮窗' : '开启悬浮窗'}
            </button>
          </div>
          <p>
            从任意软件进入随手记、补记、专注和工作整理。在「桌面与更新」中隐藏通知详情时，小窗也会隐藏任务名。
          </p>
          <p>
            当前工作区 · <b>{info?.home || '本机工作区'}</b>
          </p>
        </section>
        <section>
          <div className="bridgeSwitch">
            <b>连接 AI 助手 · MCP</b>
            {!info?.home && (
              <button
                className="link blue"
                onClick={() => ui({ dialog: { kind: 'assistantInbox' } })}
              >
                查看助手建议
              </button>
            )}
          </div>
          <p>
            授权后，助手可读取常用工作区的在办项目、工作任务、进展和本周工作素材，内容可能发往助手使用的模型。仅查询可选只读。新建、拆分、顺延、交接或计时等变更都需本人确认。默认配置目录仅用于判断是否用过该助手。
          </p>
          <p>
            需安装 Node.js 22
            或更高版本并保持桌面版运行。个人云需在桌面版打开常用账号。换工作区后请重新授权。
          </p>
          {info &&
            (['codex', 'workbuddy'] as const).map((client) => (
              <LinkAssistant
                client={client}
                key={client}
                busy={busy}
                info={info}
                toggle={(allow, readOnly) => {
                  if (
                    allow &&
                    !confirm(
                      '允许 ' +
                        assistantNames[client] +
                        ' 读取「' +
                        (info.home || '本机工作区') +
                        '」的工作项目、任务和周报素材？助手可能将返回内容发送给它的模型。' +
                        (readOnly
                          ? '仅允许查询。'
                          : '可提交建议，需在刻间确认才生效。'),
                    )
                  )
                    return
                  void refresh(async () =>
                    unwrap(await desktop!.assistant!(client, allow, readOnly)),
                  )
                }}
              />
            ))}
        </section>
        <UsageSettings />
        {(message || info?.warning) && (
          <p role="alert" className="red">
            {message || info?.warning}
          </p>
        )}
      </div>
    </Panel>
  )
}
