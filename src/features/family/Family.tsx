import { useEffect, useRef, useState, type FormEvent } from 'react'
import { TitleInput } from '../../components/TitleInput'
import { Heading } from '../../components/Common'
import { Icon } from '../../components/Icon'
import { accessMessage, api, HttpError } from '../../store/cloud'
import { same } from '../../domain/cloud'
import type { Task } from '../../domain/model'
import {
  notify,
  useWorkspace,
  confirmWrite,
  update,
} from '../../store/workspace'
import { dateKey } from '../../domain/dates'
import { calendarDays } from '../../domain/agenda'
import { asDate } from '../../domain/recurrence'
import { repeats } from '../../domain/model'
import {
  canEdit,
  canFinish,
  type FamilyChange,
  type FamilyInput,
  type FamilyTask,
  type FamilyView,
} from '../../domain/family'

function FamilyCalendar({
  anchor,
  select,
  tasks,
  go,
}: {
  anchor: string
  select: (date: string) => void
  tasks: FamilyTask[]
  go: (d: string) => void
}) {
  const days = calendarDays(anchor, true)
  const ym = anchor.slice(0, 7)
  function move(by: number) {
    const d = asDate(ym + '-01')
    d.setMonth(d.getMonth() + by)
    go(dateKey(d))
  }
  return (
    <div className="familyCalendar">
      <div className="familyMonth">
        <button aria-label="上个月" onClick={() => move(-1)}>
          ‹
        </button>
        <b>{ym}</b>
        <button aria-label="下个月" onClick={() => move(1)}>
          ›
        </button>
        <button className="link" onClick={() => go(dateKey())}>
          今天
        </button>
      </div>
      <div className="familyDays">
        {Array.from('一二三四五六日').map((d) => (
          <small key={d}>{d}</small>
        ))}
        {days.map((d) => {
          const list = tasks.filter((t) => t.due === d)
          return (
            <button
              key={d}
              aria-label={d + ' · ' + list.length + ' 项共享安排'}
              aria-pressed={d === anchor}
              className={d.startsWith(ym) ? '' : 'outside'}
              onClick={() => select(d)}
            >
              <b>{Number(d.slice(-2))}</b>
              {list.length > 0 && <span>{list.length}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function FamilyTaskForm({
  draft,
  view,
  submit,
  close,
  busy,
}: {
  draft: Partial<FamilyTask>
  view: FamilyView
  submit: (c: FamilyChange, pause?: Task) => void
  close: () => void
  busy: boolean
}) {
  const family = view.family!
  const personal = useWorkspace((s) => s.data.tasks)
  const mine = personal.filter((t) => !t.done && t.area === 'life')
  const [fields, set] = useState<FamilyInput>({
    title: draft.title || '',
    due: draft.due || dateKey(),
    detail: draft.detail || '',
    repeat: draft.repeat || '',
    assignee: draft.assignee || null,
  })
  const [copied, chooseCopy] = useState<Task>()
  const [silence, mute] = useState(false)
  const [startRevision] = useState(family.revision)
  const conflict = startRevision !== family.revision
  function save(e: FormEvent) {
    e.preventDefault()
    if (!fields.title.trim()) return notify('请填写共享事项')
    if (
      fields.repeat === 'weekdays' &&
      [0, 6].includes(asDate(fields.due).getDay())
    )
      return notify('工作日重复请从周一到周五开始')
    submit(
      draft.id
        ? { kind: 'edit', id: draft.id, revision: startRevision, input: fields }
        : { kind: 'add', revision: startRevision, input: fields },
      !draft.id && silence ? copied : undefined,
    )
  }
  return (
    <form onSubmit={save} className="familyForm">
      <h2>{draft.id ? '编辑共享事项' : '添加共享事项'}</h2>
      <p className="help">
        下列内容对全体家庭成员可见。个人任务和笔记仍独立保存。
      </p>
      {!draft.id && mine.length > 0 && (
        <details className="careerIntro">
          <summary>从个人生活任务带入标题和日期</summary>
          <select
            aria-label="选择个人生活任务"
            defaultValue=""
            onChange={(e) => {
              const task = mine.find((t) => t.id === e.target.value)
              chooseCopy(task)
              mute(false)
              if (task)
                set({
                  ...fields,
                  title: task.title.slice(0, 100),
                  due: task.due || fields.due,
                })
            }}
          >
            <option value="">选择一项</option>
            {mine.map((t) => (
              <option value={t.id} key={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <p>
            保存前可以修改。不会复制说明、项目和其他字段，完成状态互不影响。
          </p>
          {copied && !copied.mutedInFamily && (
            <label className="plannerCheck">
              <input
                type="checkbox"
                checked={silence}
                onChange={(e) => mute(e.target.checked)}
              />
              保存成功后暂停这条个人任务的日程和提醒。可在任务清单中恢复。
            </label>
          )}
        </details>
      )}
      <label>
        事项名称
        <TitleInput
          name="familyTitle"
          autoFocus
          required
          limit={100}
          placeholder="例如，周六整理客厅"
          value={fields.title}
          change={(title) => set({ ...fields, title })}
        />
      </label>
      <div className="two">
        <label>
          负责人
          <select
            name="assignee"
            value={fields.assignee || ''}
            onChange={(e) =>
              set({ ...fields, assignee: Number(e.target.value) || null })
            }
          >
            <option value="">待认领</option>
            {family.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.id === view.account ? '（我）' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          日期
          <input
            name="familyDue"
            type="date"
            max="9998-12-31"
            value={fields.due}
            required
            onChange={(e) => set({ ...fields, due: e.target.value })}
          />
        </label>
        <label>
          重复
          <select
            name="familyRepeat"
            value={fields.repeat}
            onChange={(e) =>
              set({
                ...fields,
                repeat: e.target.value as FamilyInput['repeat'],
              })
            }
          >
            <option value="">不重复</option>
            {Object.entries(repeats).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        共享说明
        <textarea
          maxLength={1000}
          value={fields.detail}
          onChange={(e) => set({ ...fields, detail: e.target.value })}
          placeholder="只填写需要让家人知道的信息"
        />
      </label>
      {conflict && (
        <p className="red">
          家人已更新共享空间。请复制要保留的输入，取消后核对最新记录。
        </p>
      )}
      <div className="actions">
        <button className="primary" type="submit" disabled={busy || conflict}>
          保存到家庭
        </button>
        <button type="button" onClick={close}>
          取消
        </button>
      </div>
    </form>
  )
}

export function FamilyPage() {
  const [view, setView] = useState<FamilyView>()
  const [tab, setTab] = useState('list')
  const [filter, setFilter] = useState('open')
  const [anchor, setAnchor] = useState(dateKey)
  const [draft, edit] = useState<Partial<FamilyTask>>()
  const [secret, show] = useState<{ code: string; id: string }>()
  const [message, warn] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const version = useRef(0)
  const stamp = useRef('')
  const polling = useRef(false)
  const family = view?.family
  const admin = view?.account === 1
  async function refresh(silent = false) {
    if (running.current || (silent && polling.current)) return
    polling.current = true
    const ticket = ++version.current
    try {
      const next = await api<(FamilyView & { stamp: string }) | undefined>(
        silent && stamp.current ? 'family?after=' + stamp.current : 'family',
      )
      if (ticket !== version.current) return
      warn((v) => (v.startsWith('无法读取家庭空间') ? '' : v))
      if (!next) return
      stamp.current = next.stamp
      setView(next)
      if (!next.family) edit(undefined)
      if (!silent) warn('')
    } catch (e) {
      if (ticket !== version.current) return
      if (e instanceof HttpError && e.status === 401) {
        setView(undefined)
        edit(undefined)
        show(undefined)
        stamp.current = ''
      }
      warn('无法读取家庭空间，请联网后刷新。个人工作区不受影响。')
    } finally {
      polling.current = false
    }
  }
  useEffect(() => {
    void refresh()
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh(true)
    }
    const id = setInterval(tick, 10000)
    window.addEventListener('online', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      window.removeEventListener('online', tick)
      document.removeEventListener('visibilitychange', tick)
      version.current++
    }
  }, [])
  async function perform(payload: object, path = 'family', pause?: Task) {
    if (running.current) return
    running.current = true
    stamp.current = ''
    version.current++
    setBusy(true)
    warn('')
    try {
      if (path === 'family/invite') {
        const result = await api<{
          code: string
          invitation: { id: string; expires: string }
        }>(path, 'POST', payload)
        show({ code: result.code, id: result.invitation.id })
        if (view)
          setView({
            ...view,
            invitations: [...view.invitations, result.invitation],
          })
      } else {
        const data = await api<FamilyView>(
          path,
          path === 'family' ? 'PATCH' : 'POST',
          payload,
        )
        setView(path === 'family/join' ? await api<FamilyView>('family') : data)
        edit(undefined)
        if (path === 'family/cancel') show(undefined)
        if (
          'input' in payload &&
          payload.input &&
          typeof payload.input === 'object' &&
          'due' in payload.input
        ) {
          setAnchor(String(payload.input.due))
          setFilter('open')
        }
        if (pause) {
          const old = useWorkspace
            .getState()
            .data.tasks.find((t) => t.id === pause.id)
          if (!same(old, pause))
            return notify('家庭任务已保存。个人任务已变化，请单独核对提醒。')
          update((w) => ({
            ...w,
            tasks: w.tasks.map((t) =>
              t.id === pause.id ? { ...t, mutedInFamily: true } : t,
            ),
          }))
          try {
            await confirmWrite((w) =>
              w.tasks.some((t) => t.id === pause.id && t.mutedInFamily),
            )
          } catch {
            return notify(
              '家庭任务已保存，个人提醒更改尚未同步。请核对个人工作区。',
            )
          }
          notify('家庭已添加，已暂停对应的个人提醒')
        } else notify('家庭空间已更新')
      }
    } catch (e) {
      warn(
        e instanceof HttpError && e.reason === 'origin'
          ? accessMessage(e)
          : e instanceof HttpError && e.status === 409
            ? '空间已变更或昵称重复。请刷新后核对。'
            : e instanceof HttpError && e.status === 403
              ? '没有操作权限，或邀请码已失效。请刷新核对。'
              : e instanceof HttpError && e.status === 429
                ? '邀请数量已达上限，或操作过于频繁。'
                : '未能保存到家庭空间。请检查输入和网络，刷新后核对。',
      )
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  const today = dateKey()
  const ownerName = (id?: number | null) =>
    id
      ? family?.members.find((m) => m.id === id)?.name || '已离开成员'
      : '待认领'
  const rows =
    family?.tasks
      .filter((t) =>
        tab === 'calendar'
          ? t.due === anchor
          : filter === 'done'
            ? t.completedOn
            : !t.completedOn &&
              (filter === 'open' ||
                (filter === 'mine'
                  ? t.assignee === view?.account
                  : !t.assignee)),
      )
      .sort(
        (a, b) =>
          Number(!!a.completedOn) - Number(!!b.completedOn) ||
          (filter === 'done' && tab === 'list'
            ? (b.completedOn || '').localeCompare(a.completedOn || '')
            : a.due.localeCompare(b.due)),
      ) || []
  const currentInvite = view?.invitations.find(
    (i) => i.id === secret?.id && Date.parse(i.expires) > Date.now(),
  )
  return (
    <div className="familyPage">
      <Heading
        title={family?.name || '家庭空间'}
        sub={
          family
            ? '家庭共享 · ' + family.members.length + ' 位成员 · 在线保存'
            : '单独邀请，按需共享'
        }
        action={
          <div className="actions">
            <button disabled={busy} onClick={() => void refresh()}>
              刷新
            </button>
            {family && !draft && (
              <button
                className="primary"
                onClick={() => {
                  if (tab === 'people') setTab('list')
                  edit({ due: tab === 'calendar' ? anchor : today })
                }}
              >
                ＋ 共享事项
              </button>
            )}
          </div>
        }
      />
      {message && (
        <p className="familyNotice" role="alert">
          {message}
        </p>
      )}
      {!view && !message && <p className="help">正在读取家庭空间…</p>}
      {view && !family && (
        <section className="surface familyWelcome">
          <Icon name="family" />
          <h2>{view.canCreate ? '和家人一起安排生活' : '使用新的家庭邀请'}</h2>
          <p>
            家庭成员可以共同安排家务、认领事项和查看共享日历。私人项目、生活任务、笔记、报告和反馈默认仅本人可见。
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const alias = String(f.get('alias')).trim()
              if (view.canCreate)
                void perform({
                  kind: 'create',
                  name: String(f.get('name')).trim(),
                  alias,
                })
              else
                void perform(
                  { alias, code: String(f.get('code')).trim() },
                  'family/join',
                )
            }}
          >
            {view.canCreate ? (
              <label>
                家庭名称
                <input
                  name="name"
                  required
                  maxLength={40}
                  defaultValue="我们家"
                />
              </label>
            ) : (
              <label>
                家庭邀请码
                <input
                  name="code"
                  type="password"
                  autoComplete="off"
                  required
                />
              </label>
            )}
            <label>
              家庭昵称
              <input
                name="alias"
                required
                maxLength={40}
                placeholder="在家庭中显示的名字"
              />
            </label>
            <button type="submit" className="primary" disabled={busy}>
              {view.canCreate ? '开启家庭空间' : '重新加入'}
            </button>
          </form>
        </section>
      )}
      {view && family && (
        <>
          <div className="ideaTabs">
            {Object.entries({
              list: '任务分工',
              calendar: '共享日历',
              people: '家庭成员',
            }).map(([k, v]) => (
              <button
                key={k}
                aria-pressed={tab === k}
                disabled={!!draft}
                onClick={() => setTab(k)}
              >
                {v}
              </button>
            ))}
          </div>
          {draft && (
            <FamilyTaskForm
              view={view}
              draft={draft}
              close={() => edit(undefined)}
              submit={(c, pause) => void perform(c, 'family', pause)}
              busy={busy}
            />
          )}
          {tab === 'people' ? (
            <div className="surface familyMembers">
              <h2>家庭成员</h2>
              {family.members.map((m) => (
                <div className="familyMember" key={m.id}>
                  <b>
                    {m.name} {m.id === view.account ? '（我）' : ''}
                  </b>
                  <small>
                    {m.id === 1 ? '管理员' : '成员'} ·{' '}
                    {
                      family.tasks.filter(
                        (t) => !t.completedOn && t.assignee === m.id,
                      ).length
                    }{' '}
                    项待办
                  </small>
                  {admin && m.id !== 1 && (
                    <button
                      className="link red"
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            '移除“' +
                              m.name +
                              '”后将停止其家庭访问，未完成事项改为待认领。对方的私人账号和工作区会保留。',
                          )
                        )
                          void perform({
                            kind: 'remove',
                            member: m.id,
                            revision: family.revision,
                          })
                      }}
                    >
                      移除成员
                    </button>
                  )}
                </div>
              ))}
              {admin && (
                <div className="inviteSection">
                  <h3>邀请家人</h3>
                  <p>
                    让家人打开同一网址，选择“使用家庭邀请码注册”。已注册的家人登录后从家庭空间重新加入。请私下转交邀请码，每个码限用一次，24
                    小时有效。
                  </p>
                  <button
                    className="primary"
                    disabled={busy || family.members.length >= 12}
                    onClick={() => void perform({}, 'family/invite')}
                  >
                    生成一次性邀请码
                  </button>
                  {currentInvite && secret && (
                    <div className="inviteCode">
                      <input
                        aria-label="新邀请码"
                        readOnly
                        type="password"
                        value={secret.code}
                        onFocus={(e) => e.target.select()}
                      />
                      <button
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(secret.code)
                            notify('已复制，请私下转交')
                          } catch {
                            notify('请选中邀请码手动复制')
                          }
                        }}
                      >
                        复制邀请码
                      </button>
                      <details>
                        <summary>临时查看</summary>
                        <code>{secret.code}</code>
                      </details>
                    </div>
                  )}
                  {view.invitations.map((i) => (
                    <div className="familyMember" key={i.id}>
                      <small>
                        {secret?.id === i.id ? '本次邀请 · ' : ''}
                        {new Date(i.expires).toLocaleString()} 到期
                      </small>
                      <button
                        disabled={busy}
                        onClick={() =>
                          void perform({ id: i.id }, 'family/cancel')
                        }
                      >
                        撤回邀请
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className={'familyBoard ' + tab}>
              {tab === 'calendar' && (
                <FamilyCalendar
                  tasks={family.tasks}
                  anchor={anchor}
                  select={setAnchor}
                  go={setAnchor}
                />
              )}
              <section className="familyRows surface">
                {tab === 'list' ? (
                  <div className="ideaTabs">
                    {Object.entries({
                      open: '未完成',
                      mine: '我的',
                      available: '待认领',
                      done: '已完成',
                    }).map(([k, v]) => (
                      <button
                        key={k}
                        aria-pressed={filter === k}
                        onClick={() => setFilter(k)}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                ) : (
                  <h2>
                    {anchor} · {rows.length} 项
                  </h2>
                )}
                {!rows.length && (
                  <div className="ideaEmpty">
                    <p>这里还没有共享事项。</p>
                    <button
                      disabled={!!draft}
                      onClick={() =>
                        edit({ due: tab === 'calendar' ? anchor : today })
                      }
                    >
                      添加共享事项
                    </button>
                  </div>
                )}
                {rows.map((t) => (
                  <article key={t.id}>
                    <input
                      type="checkbox"
                      aria-label={'完成共享事项 ' + t.title}
                      checked={!!t.completedOn}
                      disabled={busy || !!draft || !canFinish(t, view.account)}
                      onChange={() =>
                        void perform({
                          kind: 'complete',
                          id: t.id,
                          revision: family.revision,
                        })
                      }
                    />
                    <div>
                      <strong>{t.title}</strong>
                      {t.detail && <p>{t.detail}</p>}
                      <small>
                        <time
                          className={
                            t.due < today && !t.completedOn ? 'red' : ''
                          }
                        >
                          {t.due}
                        </time>{' '}
                        · {ownerName(t.assignee)}{' '}
                        {t.repeat && ' · ' + repeats[t.repeat]}{' '}
                        {t.completedOn &&
                          ' · ' + ownerName(t.completedBy) + ' 已完成'}
                      </small>
                    </div>
                    <div className="actions">
                      {!t.assignee && !t.completedOn && (
                        <button
                          disabled={busy || !!draft}
                          onClick={() =>
                            void perform({
                              kind: 'claim',
                              revision: family.revision,
                              id: t.id,
                            })
                          }
                        >
                          认领
                        </button>
                      )}
                      {canEdit(t, view.account) && (
                        <>
                          {!t.completedOn && (
                            <button
                              disabled={busy || !!draft}
                              onClick={() => edit(t)}
                            >
                              编辑
                            </button>
                          )}
                          <button
                            className="link red"
                            disabled={busy || !!draft}
                            onClick={() => {
                              if (
                                confirm(
                                  '从家庭中删除“' +
                                    t.title +
                                    '”？' +
                                    (t.repeat && !t.completedOn
                                      ? '后续重复安排也会停止。'
                                      : ''),
                                )
                              )
                                void perform({
                                  kind: 'delete',
                                  revision: family.revision,
                                  id: t.id,
                                })
                            }}
                          >
                            删除
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  )
}
