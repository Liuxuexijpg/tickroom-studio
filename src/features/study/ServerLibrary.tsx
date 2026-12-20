import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../../components/Icon'
import type {
  NoteConnection,
  NoteList,
  NoteText,
} from '../../domain/insightArchive'
import { insightFolder } from '../../domain/insightArchive'
import { linkedFile } from '../../domain/library'
import { noteUrl, validVault } from '../../domain/obsidian'
import { api } from '../../store/cloud'
import { notify } from '../../store/workspace'
import { setDeviceVault, useDeviceVault } from '../notes/useObsidian'

const MarkdownReader = lazy(() => import('./MarkdownReader'))
const group = (file: string) =>
  file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''
function title(file: string) {
  const label = file.split('/').at(-1)!.replace(/\.md$/i, '')
  if (group(file) !== insightFolder) return label
  return label.replace(/^\d{4}-\d\d-\d\d (.+) · [\da-f]{12}$/, '$1')
}
function locationLabel(file: string) {
  const parent = group(file)
  return parent === insightFolder &&
    /^\d{4}-\d\d-\d\d .+ · [\da-f]{12}\.md$/.test(file.split('/').at(-1)!)
    ? parent + '  ·  ' + file.split('/').at(-1)!.slice(0, 10)
    : parent || '根目录'
}
const empty: string[] = []
export function ServerLibrary({ connection }: { connection: NoteConnection }) {
  const [data, setData] = useState<NoteList>()
  const [problem, setProblem] = useState('')
  const [term, setTerm] = useState('')
  const [folder, setFolder] = useState('*')
  const [stack, setStack] = useState<string[]>([])
  const [limit, setLimit] = useState(80)
  const [revision, reload] = useState(0)
  const [editing, setEditing] = useState(false)
  const vault = useDeviceVault()
  const [alias, setAlias] = useState(vault || '')
  const files = data?.files || empty
  const folders = useMemo(() => [...new Set(files.map(group))], [files])
  const shown = useMemo(
    () =>
      files.filter(
        (f) =>
          (folder === '*' || group(f) === folder) &&
          f.toLowerCase().includes(term.trim().toLowerCase()),
      ),
    [files, folder, term],
  )
  const current = stack.at(-1)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let valid = true
    setProblem('')
    void api<NoteList>('obsidian/files')
      .then((value) => {
        if (!valid) return
        setData(value)
        setFolder((f) =>
          f === '*' || value.files.some((p) => group(p) === f) ? f : '*',
        )
      })
      .catch(() => {
        if (valid) {
          setData(undefined)
          setProblem('暂时无法读取主库，请联网后再试。')
        }
      })
    return () => {
      valid = false
    }
  }, [revision])
  useEffect(() => {
    setLimit(80)
    list.current?.scrollTo(0, 0)
  }, [term, folder])
  function follow(href: string) {
    if (!current) return
    const dest = linkedFile(href, current, files)
    if (!dest) return notify('没有找到唯一匹配的笔记，请在目录中查找。')
    if (dest !== current) setStack((old) => [...old.slice(-39), dest])
  }
  return (
    <section className="surface serverLibrary">
      <header className="libraryHeader">
        <div>
          <i>
            <Icon name="gem" />
          </i>
          <strong>Markdown</strong>
          <small>{data ? files.length + ' 篇' : '仅机主可见'}</small>
        </div>
        <div>
          <button
            type="button"
            onClick={() => {
              setAlias(vault || '')
              setEditing(!editing)
            }}
            aria-expanded={editing}
            title="更改本机 Obsidian 库名"
          >
            <Icon name="settings" />
            <span>{vault || '本机库名'}</span>
          </button>
          <button type="button" onClick={() => reload((v) => v + 1)}>
            刷新目录
          </button>
        </div>
      </header>
      {editing && (
        <form
          className="libraryAlias"
          onSubmit={(e) => {
            e.preventDefault()
            if (alias.trim() && !validVault(alias.trim()))
              return notify('只需要本机的库名，请不要填写路径。')
            setDeviceVault(alias.trim())
            setEditing(false)
          }}
        >
          <label>
            本机 Obsidian 库名
            <input
              value={alias}
              maxLength={120}
              onChange={(e) => setAlias(e.target.value)}
              placeholder={connection.vault || '例如 MyVault'}
            />
          </label>
          <button type="submit">保存到本机</button>
          <small>
            用于「在 Obsidian 打开」。留空恢复默认，不改变服务器目录。
          </small>
        </form>
      )}
      <div className={'libraryColumns' + (current ? ' reading' : '')}>
        <div className="libraryTree">
          <div className="libraryTools">
            <div>
              <Icon name="search" />
              <input
                type="search"
                aria-label="搜索服务器笔记"
                placeholder="按文件名或目录搜索"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </div>
            <select
              aria-label="筛选服务器目录"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            >
              <option value="*">全部目录</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f || '根目录'}
                </option>
              ))}
            </select>
            <small aria-live="polite">
              {problem ||
                (!data
                  ? '正在读取目录…'
                  : shown.length +
                    ' 篇' +
                    (data.truncated ? ' · 仅展示部分文件' : ''))}
            </small>
          </div>
          <div className="libraryList" ref={list}>
            {shown.slice(0, limit).map((file) => (
              <button
                key={file}
                type="button"
                title={file}
                aria-pressed={file === current}
                onClick={() => setStack([file])}
              >
                <Icon name="note" />
                <span>
                  <strong>{title(file)}</strong>
                  <small>{locationLabel(file)}</small>
                </span>
                <Icon name="chev" />
              </button>
            ))}
            {data && !shown.length && (
              <p className="help">
                {files.length
                  ? '没有匹配的笔记'
                  : '仓库中还没有可见的 Markdown 文件'}
              </p>
            )}
            {limit < shown.length && (
              <button type="button" onClick={() => setLimit((n) => n + 80)}>
                显示更多
              </button>
            )}
          </div>
        </div>
        {current ? (
          <LibraryArticle
            key={current}
            file={current}
            vault={vault}
            follow={follow}
            back={() => setStack((s) => s.slice(0, -1))}
            nested={stack.length > 1}
            close={() => setStack([])}
          />
        ) : (
          <div className="readerEmpty">
            <Icon name="book" />
            <h2>选择一篇笔记阅读</h2>
            <p>点开时才读取正文。主库只读，正文不会交给 AI。</p>
            {connection.canWrite && (
              <small>新建随手记会默认写入「{connection.folder}」</small>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function LibraryArticle({
  file,
  vault,
  follow,
  back,
  nested,
  close,
}: {
  file: string
  vault?: string
  follow: (href: string) => void
  back: () => void
  nested: boolean
  close: () => void
}) {
  const [note, load] = useState<NoteText>()
  const [problem, setProblem] = useState('')
  const [raw, showRaw] = useState(false)
  const [revision, reload] = useState(0)
  const link = vault && !file.includes('#') ? noteUrl({ vault, file }) : ''
  useEffect(() => {
    let active = true
    setProblem('')
    load(undefined)
    void api<NoteText>('obsidian/read', 'POST', { file })
      .then((value) => {
        if (active) load(value)
      })
      .catch(() => {
        if (active)
          setProblem(
            '未能读取正文。请检查网络、文件是否移动，以及是否为 1 MB 以内的 UTF-8 Markdown。',
          )
      })
    return () => {
      active = false
    }
  }, [file, revision])
  const large = (note?.body.length || 0) > 160000
  return (
    <div className="libraryArticle">
      <div className="readerTools">
        <button type="button" onClick={close}>
          <Icon name="list" />
          目录
        </button>
        {nested && (
          <button type="button" onClick={back}>
            上一篇
          </button>
        )}
        <button type="button" onClick={() => reload((v) => v + 1)}>
          刷新正文
        </button>
        {!large && (
          <button
            type="button"
            aria-pressed={raw}
            onClick={() => showRaw(!raw)}
          >
            {raw ? '阅读' : '源码'}
          </button>
        )}
        {link && (
          <a className="obsLink" href={link}>
            在 Obsidian 打开 <Icon name="external" />
          </a>
        )}
      </div>
      <div className="readerMeta">
        {(raw ||
          large ||
          !note ||
          note.body.match(/^\s*#\s+([^\r\n]+)/)?.[1].trim() !==
            title(file)) && <strong title={file}>{title(file)}</strong>}
        <small title={file}>
          {group(file) || '根目录'}
          {note &&
            '　·　' +
              new Date(note.modified).toLocaleString('zh-CN', {
                hour12: false,
              })}
          　·　只读
        </small>
      </div>
      {problem ? (
        <p className="help readerWarning" role="alert">
          {problem}
        </p>
      ) : !note ? (
        <p className="help readerWarning">正在读取正文…</p>
      ) : (
        <article className="noteProse" aria-label="笔记正文" tabIndex={0}>
          {!note.body.trim() ? (
            <small>这篇笔记还是空的。</small>
          ) : raw || large ? (
            <>
              {large && <small>长文以源码显示</small>}
              <pre className="noteRaw">{note.body}</pre>
            </>
          ) : (
            <Suspense fallback={<pre className="noteRaw">{note.body}</pre>}>
              <MarkdownReader body={note.body} follow={follow} />
            </Suspense>
          )}
        </article>
      )}
    </div>
  )
}
