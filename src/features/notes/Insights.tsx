import { AppendTarget, appendSaved } from './AppendTarget'
import { prepareInsight, type AppendPreview } from '../../domain/insightArchive'
import { checkNote, useNoteAccess } from './useObsidian'
import { InsightBadge, InsightSync } from './InsightSync'
import { useRef, useState, type FormEvent } from 'react'
import { Icon } from '../../components/Icon'
import type { Insight } from '../../domain/model'
import { insightKinds } from '../../domain/model'
import { dateKey, offsetDate } from '../../domain/dates'
import {
  dueInsights,
  insightTitle,
  insightMatch,
  putInsight,
  reviewInsight,
} from '../../domain/learning'
import { same } from '../../domain/cloud'
import {
  navigate,
  ui,
  useWorkspace,
  useStorage,
  confirmWrite,
  desktop,
  update,
  notify,
} from '../../store/workspace'
import { InsightAssistant } from './InsightAssistant'
import { openNote } from './NotesPage'

export function openInsights() {
  navigate('notes')
  ui({ library: 'insights' })
}
export function InsightReminder({
  today,
  quickPlan,
}: {
  today: string
  quickPlan?: boolean
}) {
  const w = useWorkspace((s) => s.data)
  const due = dueInsights(w, today)
  return (
    <div className="recallNudge">
      <div className={'ideaQuick' + (quickPlan ? ' quickPlan' : '')}>
        {quickPlan && (
          <button
            className="phoneAsk"
            aria-label="说一句，安排任务或目标"
            onClick={() => ui({ dialog: { kind: 'capture' } })}
          >
            <Icon name="spark" />
            一句话安排
          </button>
        )}
        <button
          className="quickWrite"
          onClick={() => ui({ dialog: { kind: 'insight' } })}
        >
          <Icon name="bulb" />
          随手记
          <Icon name="plus" />
        </button>
        <button className="quickLibrary" onClick={openInsights}>
          灵感库 <b>{w.insights?.length || 0}</b>
          <Icon name="chev" />
        </button>
      </div>
      {!!due.length && (
        <button
          className="reviewLink"
          title={insightTitle(due[0])}
          onClick={() =>
            ui({ dialog: { kind: 'insight', id: due[0].id, review: true } })
          }
        >
          复习 {due.length} 条 · {insightTitle(due[0])}
        </button>
      )}
    </div>
  )
}
export function Insights() {
  const w = useWorkspace((s) => s.data)
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('')
  const [view, setView] = useState('all')
  const today = dateKey()
  const rows = (w.insights || []).filter(
    (i) => (!kind || i.kind === kind) && insightMatch(i, w, search),
  )
  const due = dueInsights({ ...w, insights: rows }, today)
  const waitingThanks = rows.filter(
    (i) => i.friend?.thanks === 'pending',
  ).length
  const items =
    view === 'due'
      ? due
      : rows
          .filter(
            (i) =>
              view === 'all' ||
              (view === 'thanks' && i.friend?.thanks === 'pending') ||
              (view === 'later'
                ? i.reviewOn && i.reviewOn > today
                : view === 'saved' && !i.reviewOn),
          )
          .reverse()
  return (
    <section className="ideaShelf">
      <div className="ideaFilters">
        <input
          type="search"
          placeholder="搜索原文、感悟、朋友、标签或复习记录"
          aria-label="搜索灵感"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          aria-label="灵感类型"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="">全部类型</option>
          {Object.entries(insightKinds).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="ideaTabs">
        {Object.entries({
          all: '全部 ' + rows.length,
          due: '待复习 ' + due.length,
          later: '已安排',
          saved: '未安排',
          ...(waitingThanks || view === 'thanks'
            ? { thanks: '待致谢 ' + waitingThanks }
            : {}),
        }).map(([v, t]) => (
          <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>
            {t}
          </button>
        ))}
      </div>
      {!items.length && (
        <div className="ideaEmpty">
          <h2>
            {w.insights?.length
              ? '这里暂时没有匹配的记录'
              : '留下一句值得再想的话'}
          </h2>
          <p>
            {w.insights?.length
              ? '可以试试其他分类或搜索词。'
              : '先记下原话或一张参考图的看点，再补上它为什么有用。'}
          </p>
          <button onClick={() => ui({ dialog: { kind: 'insight' } })}>
            ＋ 随手记
          </button>
        </div>
      )}
      <div className="ideaGrid">
        {items.map((i) => {
          const project = w.projects.find((p) => p.id === i.projectId),
            task = w.tasks.find((t) => t.id === i.taskId)
          return (
            <article key={i.id}>
              <header>
                <span>
                  {insightKinds[i.kind]}
                  {i.friend?.name && ' · ' + i.friend.name}
                </span>
                <time>{i.created}</time>
              </header>
              <button
                className="ideaTitle"
                onClick={() => ui({ dialog: { kind: 'insight', id: i.id } })}
              >
                {i.picture && <img src={i.picture} alt="参考图" />}
                <strong>{insightTitle(i)}</strong>
                {i.reflection ? (
                  <span className="thoughtExcerpt">
                    我的感悟　{i.reflection}
                  </span>
                ) : (
                  (i.friend?.impact || i.principle || i.background) && (
                    <span>
                      {i.friend?.impact || i.principle || i.background}
                    </span>
                  )
                )}
              </button>
              {i.friend && i.friend.thanks !== 'none' && (
                <small className={'ideaThanks ' + i.friend.thanks}>
                  {i.friend.thanks === 'pending'
                    ? '待致谢'
                    : '已致谢 ' + (i.friend.thankedOn || '')}
                </small>
              )}
              {i.tags && (
                <div className="ideaTags">
                  {i.tags
                    .split(/[,，、\s]+/)
                    .filter(Boolean)
                    .map((t, n) => (
                      <button key={n} onClick={() => setSearch(t)}>
                        #{t}
                      </button>
                    ))}
                </div>
              )}
              <div className="ideaLinks">
                {project && (
                  <button
                    onClick={() =>
                      ui({ drawer: { kind: 'project', id: project.id } })
                    }
                  >
                    {project.name}
                  </button>
                )}
                {task && (
                  <button
                    onClick={() =>
                      ui({ dialog: { kind: 'task', id: task.id } })
                    }
                  >
                    {task.done ? '已完成 · ' : ''}
                    {task.title}
                  </button>
                )}
                {i.note && Object.hasOwn(w.notes, i.note) && (
                  <button onClick={() => openNote(i.note!)}>{i.note}</button>
                )}
              </div>
              <InsightBadge item={i} />
              <footer>
                <small
                  className={i.reviewOn && i.reviewOn <= today ? 'amber' : ''}
                >
                  {i.reviews.length
                    ? '复习 ' + i.reviews.length + ' 次 · '
                    : ''}
                  {i.reviewOn
                    ? i.reviewOn <= today
                      ? '待复习'
                      : i.reviewOn
                    : '未安排'}
                </small>
                <button
                  onClick={() =>
                    ui({ dialog: { kind: 'insight', id: i.id, review: true } })
                  }
                >
                  复习
                </button>
                {!task && !project?.archived && (
                  <button
                    onClick={() =>
                      ui({
                        dialog: {
                          kind: 'task',
                          insightId: i.id,
                          title: (i.action || insightTitle(i)).slice(0, 100),
                          source: i.projectId || 'work',
                        },
                      })
                    }
                  >
                    转任务
                  </button>
                )}
              </footer>
            </article>
          )
        })}
      </div>
    </section>
  )
}
async function previewImage(file: File) {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error()
  const image = await createImageBitmap(file)
  try {
    if (image.width * image.height > 24000000) throw Error()
    const canvas = document.createElement('canvas')
    for (const limit of [1280, 960, 720, 480]) {
      const scale = Math.min(1, limit / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/webp', 0.78)
      if (data.length <= 150000 && data.startsWith('data:image/')) return data
    }
    throw Error()
  } finally {
    image.close()
  }
}
export function InsightEditor({
  id,
  project,
  review,
}: {
  id?: string
  project?: string
  review?: boolean
}) {
  const w = useWorkspace((s) => s.data)
  const [original] = useState(() => w.insights?.find((i) => i.id === id))
  const [i, edit] = useState<Insight>(
    () =>
      original || {
        id: crypto.randomUUID(),
        created: dateKey(),
        kind: 'idea',
        text: '',
        projectId: project,
        reviews: [],
      },
  )
  const friend = i.friend || { name: '', impact: '', thanks: 'none' as const }
  const conversation = i.kind === 'friend'
  const [reflection, write] = useState('')
  const [next, schedule] = useState(() => offsetDate(i.reviews.length ? 30 : 7))
  const [deleting, remove] = useState(false)
  const [loading, setLoading] = useState(false)
  const imageVersion = useRef(0)
  const [initial] = useState(i)
  const access = useNoteAccess()
  const [syncChoice, toggleSync] = useState<boolean>()
  const [appending, setAppending] = useState(false)
  const [preview, setPreview] = useState<AppendPreview | null>(null)
  const [merge, setMerge] = useState<string>()
  const defaultSync = original?.obsidian?.enabled ?? !!access?.canWrite
  const sync = syncChoice ?? defaultSync
  const dirty =
    appending ||
    sync !== defaultSync ||
    !!merge ||
    (review ? !!reflection.trim() : loading || !same(i, initial))
  function change(values: Partial<Insight>) {
    edit((old) => ({ ...old, ...values }))
  }
  async function attach(file?: File) {
    if (!file) return
    const ticket = ++imageVersion.current
    setLoading(true)
    try {
      const picture = await previewImage(file)
      if (ticket === imageVersion.current) change({ picture })
    } catch {
      notify('请选一张 10 MB 内的 PNG、JPEG 或 WebP 图片。')
    } finally {
      if (ticket === imageVersion.current) setLoading(false)
    }
  }
  if (id && !original) return <p>找不到这条随手记。</p>
  function save(e: FormEvent, confirmed = false) {
    e.preventDefault()
    if (appending && (!confirmed || !preview || !access?.canAppend))
      return notify('请选择目标笔记并确认追加')
    if (!i.text.trim() || loading)
      return notify('请写下一句话，等待图片处理完成')
    const state = useWorkspace.getState().data
    try {
      const item = review
        ? reviewInsight(i, reflection, next || undefined)
        : {
            ...i,
            text: i.text.trim(),
            polished: i.polished?.trim() || undefined,
            reflection: i.reflection?.trim() || undefined,
            friend: conversation
              ? {
                  ...friend,
                  name: friend.name.trim(),
                  impact: friend.impact.trim(),
                }
              : undefined,
          }
      if (
        !review &&
        !conversation &&
        original?.friend &&
        (original.friend.name ||
          original.friend.impact ||
          original.friend.thanks !== 'none') &&
        !confirm('更改类型将移除朋友昵称、帮助和致谢信息。继续保存吗？')
      )
        return
      if (
        item.picture &&
        (state.insights || []).reduce(
          (size, row) =>
            size + (row.id === item.id ? 0 : row.picture?.length || 0),
          item.picture.length,
        ) >
          3 * 1024 * 1024
      )
        return notify('参考图已达 3 MB，请减少图片或只保留来源链接')
      const saved =
        access && (appending || access.canWrite || item.obsidian)
          ? prepareInsight(
              item,
              appending ? false : sync,
              appending ? undefined : merge,
              appending ? preview?.file : original?.obsidian?.target,
            )
          : item
      const result = putInsight(state, saved, original)
      if (state === result)
        return notify('关联内容或原记录已变更，请保留输入并重新打开')
      update(() => result)
      ui({ dialog: null })
      if (appending && preview) {
        notify('正在保存并追加…')
        void appendSaved(saved, preview)
        return
      }
      void confirmWrite(
        (w) =>
          w.insights?.some((x) => x.id === saved.id && same(x, saved)) === true,
      ).then(
        () => {
          if (access && saved.obsidian?.enabled && !desktop) return
          notify(
            review
              ? '复习已记录' + (next ? ' · 下次 ' + next : '')
              : '已存入灵感库',
          )
        },
        (err: Error) => notify(err.message),
      )
      if (
        desktop &&
        access &&
        saved.obsidian?.enabled &&
        !useStorage.getState().unsaved
      )
        void checkNote(saved, 'write')
    } catch (err) {
      notify((err as Error).message)
    }
  }
  function confirmDelete() {
    const state = useWorkspace.getState().data
    if (
      !original ||
      !same(
        original,
        state.insights?.find((t) => t.id === id),
      )
    )
      return notify('记录已更新，请重新打开')
    const kept = state.insights!.filter((t) => t.id !== id)
    update((data) => ({ ...data, insights: kept }))
    ui({ dialog: null })
    notify('已删除随手记，原任务和笔记保留', () => {
      if (useWorkspace.getState().data.insights !== kept)
        return notify('灵感库已更新，无法撤销')
      update((data) => ({ ...data, insights: state.insights }))
      notify('已恢复随手记')
    })
  }
  function dates(value: string, shift: (s: string) => void) {
    return (
      <div className="waitDates">
        {[1, 3, 7, 30, 0].map((n) => {
          const day = n ? offsetDate(n) : ''
          return (
            <button
              key={n}
              type="button"
              aria-pressed={value === day}
              onClick={() => shift(day)}
            >
              {n ? (n === 1 ? '明天' : n + ' 天后') : '暂不提醒'}
            </button>
          )
        })}
      </div>
    )
  }
  const taskOptions = w.tasks.filter((t) =>
    i.projectId
      ? t.source === i.projectId
      : t.id === i.taskId || !w.projects.some((p) => p.id === t.source),
  )
  const projectOptions = w.projects.filter(
    (p) => !p.archived || p.id === i.projectId,
  )
  const reviewLog = !!i.reviews.length && (
    <details className="ideaLog">
      <summary>复习记录 · {i.reviews.length} 次</summary>
      {i.reviews
        .slice()
        .reverse()
        .map((r, n) => (
          <p key={n}>
            <time>{r.day}</time>
            {r.reflection}
          </p>
        ))}
    </details>
  )
  const syncPanel = (
    <InsightSync
      item={i}
      original={original}
      review={review}
      enabled={sync}
      merge={merge}
      onToggle={(value) => {
        toggleSync(value)
        setMerge(undefined)
      }}
      onAdopt={(text, version) => {
        change({ reflection: text })
        setMerge(version)
      }}
    />
  )
  if (review)
    return (
      <form className="recallForm" data-unsaved={dirty} onSubmit={save}>
        <small>
          {insightKinds[i.kind]} · {i.created}
        </small>
        <h2>{i.question || '不看原文，你还记得它为什么值得记下吗？'}</h2>
        <p className="help">{i.background || insightTitle(i)}</p>
        <label>
          用自己的话复述，或写一个用得到它的场景
          <textarea
            autoFocus
            required
            value={reflection}
            maxLength={2500}
            onChange={(e) => write(e.target.value)}
            placeholder="下次遇到类似的事，我会……"
          />
        </label>
        <details className="ideaLog">
          <summary>对照原文和当时的想法</summary>
          <p>{i.text}</p>
          {i.reflection && <p>我的感悟　{i.reflection}</p>}
          {i.polished && <p>润色稿　{i.polished}</p>}
          {i.friend?.name && <p>交流对象　{i.friend.name}</p>}
          {i.friend?.impact && <p>实际帮助　{i.friend.impact}</p>}
          {i.picture && <img src={i.picture} alt="参考图" />}
          <p>{i.principle}</p>
          <p>{i.action}</p>
        </details>
        {reviewLog}
        <label>
          下次复习
          <input
            type="date"
            max="9999-12-31"
            min={offsetDate(1)}
            value={next}
            onChange={(e) => schedule(e.target.value)}
          />
        </label>
        {dates(next, schedule)}
        {syncPanel}
        <button type="submit" className="primary">
          完成本次复习
        </button>
      </form>
    )
  return (
    <form
      className="ideaForm"
      data-unsaved={dirty}
      onSubmit={save}
      onPaste={(e) => {
        const file = e.clipboardData.files[0]
        if (file?.type.startsWith('image/')) {
          e.preventDefault()
          void attach(file)
        }
      }}
    >
      <div className="ideaTabs">
        {Object.entries(insightKinds).map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={i.kind === key}
            onClick={() => change({ kind: key as Insight['kind'] })}
          >
            {text}
          </button>
        ))}
      </div>
      <label>
        {conversation ? '聊天中的启发' : '原文'}
        <textarea
          autoFocus
          required
          maxLength={6000}
          name="insightText"
          value={i.text}
          onChange={(e) => change({ text: e.target.value })}
          placeholder={
            conversation
              ? '聊到了什么？对方的哪句话让你有了新的想法？'
              : '想到什么先记下来，口语也可以。'
          }
        />
      </label>
      <InsightAssistant item={i} change={change} />
      <label className="thoughtField">
        <span className="titleCaption">
          我的感悟
          <small>仅自己填写，不发送给 AI</small>
        </span>
        <textarea
          name="insightReflection"
          value={i.reflection || ''}
          rows={3}
          maxLength={6000}
          onChange={(e) => change({ reflection: e.target.value })}
          placeholder={
            conversation
              ? '哪句话触动了我？我想把它用在哪件事上？'
              : '这件事为什么打动我？我的想法有什么变化？'
          }
        />
      </label>
      {appending ? (
        <AppendTarget
          item={i}
          value={preview}
          onChange={setPreview}
          cancel={() => {
            setPreview(null)
            setAppending(false)
          }}
        />
      ) : (
        <>
          {syncPanel}
          {access?.canAppend && (
            <div className="appendAction">
              <button
                className="link"
                type="button"
                onClick={() => {
                  setPreview(null)
                  setAppending(true)
                }}
              >
                <Icon name="folder" />
                追加到已有笔记
              </button>
              <small>
                {original?.obsidian?.target
                  ? '上次选择「' +
                    original.obsidian.target +
                    '」。再次追加前会预览全文末尾。原样重试不会多写一段。'
                  : '例如把一首歌记到「音乐 / 歌单」末尾。'}
              </small>
            </div>
          )}
        </>
      )}
      {dirty && i.picture && (
        <small>
          图片只保存在工作区。遇到容量限制时，可移除图片再保存文字。
        </small>
      )}
      {i.polished !== undefined && (
        <div className="ideaPolished">
          <label>
            润色稿
            <textarea
              name="insightPolished"
              maxLength={6000}
              rows={5}
              value={i.polished}
              onChange={(e) => change({ polished: e.target.value })}
            />
          </label>
          <div className="titleCaption">
            <small>原文保留，灵感库优先展示润色稿。</small>
            <button
              type="button"
              className="link"
              onClick={() => change({ polished: undefined })}
            >
              只保留原文
            </button>
          </div>
        </div>
      )}
      {conversation && (
        <div className="ideaFriend">
          <div className="two">
            <label>
              交流对象
              <input
                name="friendName"
                maxLength={80}
                value={friend.name}
                onChange={(e) =>
                  change({ friend: { ...friend, name: e.target.value } })
                }
                placeholder="昵称或代称，可选"
              />
            </label>
            <label>
              致谢
              <select
                name="thanks"
                value={friend.thanks}
                onChange={(e) => {
                  const thanks = e.target.value as NonNullable<
                    Insight['friend']
                  >['thanks']
                  change({
                    friend: {
                      ...friend,
                      thanks,
                      thankedOn: thanks === 'sent' ? dateKey() : undefined,
                    },
                  })
                }}
              >
                <option value="none">暂不安排</option>
                <option value="pending">想向对方致谢</option>
                <option value="sent">已致谢</option>
              </select>
            </label>
          </div>
          <label>
            后来帮到了我什么
            <textarea
              name="friendImpact"
              maxLength={2000}
              value={friend.impact}
              onChange={(e) =>
                change({ friend: { ...friend, impact: e.target.value } })
              }
              placeholder="以后回来看时，记下用到建议的场景和结果。"
            />
          </label>
          <small>
            {friend.thankedOn ? friend.thankedOn + ' 已致谢 · ' : ''}
            仅作个人记录，不会给对方发消息。
          </small>
        </div>
      )}
      <label>
        当时的背景
        <input
          maxLength={2500}
          value={i.background || ''}
          onChange={(e) => change({ background: e.target.value })}
          placeholder="在哪个场合看到的？当时在解决什么问题？"
        />
      </label>
      <div className="two">
        <label>
          来源或链接
          <input
            maxLength={1000}
            value={i.source || ''}
            onChange={(e) => change({ source: e.target.value })}
            placeholder="评审会、原型地址…"
          />
        </label>
        <label>
          标签
          <input
            maxLength={200}
            value={i.tags || ''}
            onChange={(e) => change({ tags: e.target.value })}
            placeholder="评审，定位，交互"
          />
        </label>
      </div>
      {i.source && /^https?:\/\//i.test(i.source) && (
        <a target="_blank" rel="noreferrer noopener" href={i.source}>
          打开参考来源
        </a>
      )}
      <label className="ideaAttach">
        ＋ 附参考图或在此粘贴截图
        <input
          type="file"
          accept="image/jpeg,image/webp,image/png"
          onChange={(e) => {
            void attach(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>
      {loading && <small>正在压缩图片…</small>}
      {i.picture && (
        <>
          <img alt="参考图预览" src={i.picture} />
          <button
            type="button"
            className="link red"
            onClick={() => change({ picture: undefined })}
          >
            移除参考图
          </button>
        </>
      )}
      <div className="two">
        <label>
          关联项目
          <select
            value={i.projectId || ''}
            onChange={(e) =>
              change({
                projectId: e.target.value || undefined,
                taskId: undefined,
              })
            }
          >
            <option value="">暂不关联</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          关联笔记
          <select
            value={i.note || ''}
            onChange={(e) => change({ note: e.target.value || undefined })}
          >
            <option value="">暂不关联</option>
            {Object.keys(w.notes).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {(i.projectId || taskOptions.length > 0) && (
        <label>
          关联任务
          <select
            value={i.taskId || ''}
            onChange={(e) => change({ taskId: e.target.value || undefined })}
          >
            <option value="">
              {i.projectId ? '仅关联项目' : '暂不关联任务'}
            </option>
            {taskOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        安排复习
        <input
          name="reviewOn"
          max="9999-12-31"
          type="date"
          value={i.reviewOn || ''}
          onChange={(e) => change({ reviewOn: e.target.value || undefined })}
        />
      </label>
      {dates(i.reviewOn || '', (day) => change({ reviewOn: day || undefined }))}
      <small className="help">
        到日会出现在工作室、总日程和灵感库。参考图压缩后仅随个人工作区保存。
      </small>
      <label>
        提炼要点
        <textarea
          maxLength={2500}
          name="principle"
          value={i.principle || ''}
          onChange={(e) => change({ principle: e.target.value })}
          placeholder="这件事里有哪些能复用的做法？"
        />
      </label>
      <label>
        复习时问自己
        <input
          maxLength={500}
          value={i.question || ''}
          onChange={(e) => change({ question: e.target.value })}
          placeholder="换一个项目，我会如何验证它的定位？"
        />
      </label>
      <label>
        下一次试试
        <input
          maxLength={500}
          value={i.action || ''}
          onChange={(e) => change({ action: e.target.value })}
          placeholder="保存后可以转为任务"
        />
      </label>
      {reviewLog}
      {deleting && (
        <p role="alert">
          删除这条记录和复习历史？关联任务、笔记和已写入的 Obsidian 文件会保留。
        </p>
      )}
      <div className="actions ideaSave">
        {appending ? (
          <button
            type="button"
            className="primary"
            disabled={loading || !preview || !access?.canAppend}
            onClick={(e) => {
              if (e.currentTarget.form?.reportValidity()) save(e, true)
            }}
          >
            确认追加并保存
          </button>
        ) : (
          <button type="submit" className="primary" disabled={loading}>
            保存随手记
          </button>
        )}
        {original && (
          <button
            type="button"
            className="link red"
            onClick={() => (deleting ? confirmDelete() : remove(true))}
          >
            {deleting ? '确认删除' : '删除'}
          </button>
        )}
        {deleting && (
          <button type="button" onClick={() => remove(false)}>
            取消
          </button>
        )}
      </div>
    </form>
  )
}
