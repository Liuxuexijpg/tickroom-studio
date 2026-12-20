import { ServerLibrary } from './ServerLibrary'
import { useDeviceVault, useNoteAccess } from '../notes/useObsidian'
import { api } from '../../store/cloud'
import type { NoteList } from '../../domain/insightArchive'
import { useMemo, useRef, useState } from 'react'
import { Icon } from '../../components/Icon'
import { Panel } from '../../components/Common'
import type { ObsidianNote, Topic } from '../../domain/model'
import {
  indexNotes,
  noteTitle,
  noteUrl,
  parseNoteUrl,
  validNote,
  openVaultUrl,
  vaultName,
  type VaultIndex,
} from '../../domain/obsidian'
import { updateTopic } from '../../domain/study'
import { unwrap } from '../../domain/desktop'
import {
  ui,
  navigate,
  update,
  useWorkspace,
  notify,
  desktop,
  useStorage,
} from '../../store/workspace'
import { setVaultIndex, useVaultIndex } from '../../store/vault'

export function FolderPicker({
  choose,
  server = false,
}: {
  server?: boolean
  choose: (index: VaultIndex) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const root = useStorage((s) => s.info?.vaultRoot)
  const connection = useNoteAccess()
  const name = useDeviceVault()
  async function readServer() {
    if (!name || reading) return
    setReading(true)
    setError('')
    try {
      const data = await api<NoteList>('obsidian/files')
      const files = data.files.filter(
        (file) => !file.includes('#') && validNote({ vault: name, file }),
      )
      if (!files.length) setError('当前没有可供绑定的笔记。')
      else choose({ vault: name, files })
    } catch {
      setError('暂时无法读取主库，请稍后重试。')
    } finally {
      setReading(false)
    }
  }
  const known = root && desktop ? vaultName(root) : ''
  async function readVault() {
    if (!desktop || !root || reading) return
    setReading(true)
    setError('')
    try {
      const index = unwrap(await desktop.indexVault())
      if (useStorage.getState().info?.vaultRoot === root) choose(index)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : '读取文件列表失败，请重试。',
      )
    } finally {
      setReading(false)
    }
  }
  return (
    <>
      <input
        hidden
        type="file"
        multiple
        ref={input}
        {...{ webkitdirectory: '' }}
        aria-label="选择 Obsidian 库文件夹"
        onChange={(event) => {
          const el = event.currentTarget
          const paths = Array.from(el.files || [], (f) => f.webkitRelativePath)
          el.value = ''
          const index = indexNotes(paths)
          if (!index)
            return setError(
              '没有找到可用的 .md 笔记，请选仓库根目录，或使用笔记链接。',
            )
          setError('')
          choose(index)
        }}
      />
      {server && connection?.canBrowse && name && (
        <button type="button" onClick={readServer} disabled={reading}>
          <Icon name="gem" />
          服务器主库
        </button>
      )}
      {known && (
        <button
          type="button"
          title={root}
          disabled={reading}
          onClick={readVault}
        >
          <Icon name="gem" />
          {reading ? '正在列出笔记…' : '列出「' + known + '」笔记'}
        </button>
      )}
      <button
        type="button"
        disabled={reading}
        onClick={() => input.current?.click()}
      >
        <Icon name="folder" />
        {known ? '选择其他目录' : '选择本地目录'}
      </button>
      {error && (
        <small className="red" role="alert">
          {error}
        </small>
      )}
    </>
  )
}
function remember(index: VaultIndex) {
  setVaultIndex(index)
  update((w) => ({ ...w, obsidianVault: index.vault }))
}
function FileList({
  index,
  select,
  chosen,
}: {
  index: VaultIndex
  select?: (n: ObsidianNote) => void
  chosen?: string
}) {
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(30)
  const files = useMemo(
    () =>
      index.files.filter((f) =>
        f.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [query, index],
  )
  return (
    <div className="vaultFiles">
      <div className="vaultSearch">
        <input
          type="search"
          aria-label="筛选本地笔记"
          placeholder="按文件名或子目录查找"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(30)
          }}
        />
        <small>{files.length} 篇</small>
      </div>
      <div className="vaultItems">
        {files.slice(0, limit).map((file) => {
          const ref = { vault: index.vault, file }
          const content = (
            <>
              <Icon name="note" />
              <span>{file}</span>
              <Icon
                name={
                  select ? (chosen === file ? 'check' : 'chev') : 'external'
                }
              />
            </>
          )
          return select ? (
            <button
              key={file}
              aria-pressed={chosen === file}
              type="button"
              onClick={() => select(ref)}
            >
              {content}
            </button>
          ) : (
            <a key={file} href={noteUrl(ref)}>
              {content}
            </a>
          )
        })}
        {!files.length && <p className="help">没有找到匹配的文件。</p>}
        {files.length > limit && (
          <button type="button" onClick={() => setLimit(limit + 50)}>
            显示更多
          </button>
        )}
      </div>
    </div>
  )
}
export function VaultSettings({ browse = false }: { browse?: boolean }) {
  const w = useWorkspace((s) => s.data)
  const vault = w.obsidianVault
  const index = useVaultIndex((s) => s.index)
  const active = index?.vault === vault ? index : null
  const refs = w.topics.filter((t) => t.obsidian && validNote(t.obsidian))
  const access = useNoteAccess()
  const [local, showLocal] = useState(false)
  const select =
    access?.canBrowse && browse ? (
      <div className="sourceTabs">
        <button
          type="button"
          aria-pressed={!local}
          onClick={() => showLocal(false)}
        >
          服务器主库
        </button>
        <button
          type="button"
          aria-pressed={local}
          onClick={() => showLocal(true)}
        >
          本地目录与课题
        </button>
      </div>
    ) : null
  if (access?.canBrowse && browse && !local)
    return (
      <>
        {select}
        <ServerLibrary connection={access} />
      </>
    )
  return (
    <>
      {select}
      <Panel
        title="Obsidian"
        className="vaultPanel"
        action={
          <button onClick={() => ui({ dialog: { kind: 'vault' } })}>
            {vault ? '管理仓库' : '设置仓库'}
          </button>
        }
      >
        <div className="pad">
          {access && !browse && (
            <div className="serverSettings">
              <strong>
                {access.available ? '已连接服务器主库' : '服务器主库暂不可用'}
              </strong>
              <small>
                {access.canBrowse ? '仅机主可查看 Markdown 正文。' : ''}
                {access.canWrite
                  ? '随手记默认同步到「' +
                    access.folder +
                    '」，可在每条记录中关闭。'
                  : ''}
              </small>
              {access.canBrowse && (
                <button
                  onClick={() => {
                    navigate('notes')
                    ui({ library: 'obsidian' })
                  }}
                >
                  查看主库
                </button>
              )}
            </div>
          )}
          <div className="vaultInfo">
            <i>
              <Icon name="gem" />
            </i>
            <div>
              <strong>{vault || '选择笔记仓库'}</strong>
              <small>
                {active
                  ? active.files.length + ' 篇 Markdown · 本次选取'
                  : vault
                    ? '已记住库名，选择目录可重新列出文件'
                    : '选择包含 .obsidian 的根目录，或直接给课题粘贴笔记链接。'}
              </small>
            </div>
          </div>
          <div className="actions">
            <FolderPicker choose={remember} />
            {vault && (
              <a className="obsLink" href={openVaultUrl(vault)}>
                打开仓库 <Icon name="external" />
              </a>
            )}
            {active && (
              <button onClick={() => setVaultIndex(null)}>清空临时列表</button>
            )}
          </div>
          <p className="help">
            {desktop
              ? '可直接列出报告仓库中的笔记，或单独选择学习目录。'
              : '浏览器可能提示“上传”。'}
            选择本地目录时只列出 Markdown
            路径，不读取正文或上传文件。刷新后列表清空，已绑定的笔记仍能打开。
          </p>
          {browse && (
            <>
              {!!refs.length && (
                <div className="boundFiles">
                  <h3>已绑定的课题</h3>
                  {refs.map((t) => (
                    <a key={t.id} href={noteUrl(t.obsidian!)}>
                      <Icon name="gem" />
                      <span>
                        {t.name}
                        <small>
                          {t.obsidian!.vault} / {t.obsidian!.file}
                        </small>
                      </span>
                      <Icon name="external" />
                    </a>
                  ))}
                </div>
              )}
              {active && <FileList key={active.vault} index={active} />}
            </>
          )}
        </div>
      </Panel>
    </>
  )
}
export function VaultEditor() {
  const current = useWorkspace((s) => s.data.obsidianVault)
  const [value, setValue] = useState(current || '')
  const name = vaultName(value)
  function save(next?: string) {
    update((w) => ({ ...w, obsidianVault: next }))
    if (next !== current) setVaultIndex(null)
    ui({ dialog: null })
    notify(next ? '已保存默认仓库' : '已清除默认仓库，课题关联保留')
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (name) save(name)
      }}
    >
      <label>
        默认库名或库根目录
        <input
          value={value}
          autoFocus
          placeholder="例如 MyVault 或 D:/Notes/MyVault"
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <p className="help">
        只保存最后一级库名。填写目录不会授予文件访问权限，切换仓库不会改动已绑定的笔记。
      </p>
      {name && (
        <a className="obsLink" href={openVaultUrl(name)}>
          试着打开 {name}
          <Icon name="external" />
        </a>
      )}
      <div className="actions">
        <button className="primary" disabled={!name}>
          保存库名
        </button>
        {current && (
          <button type="button" onClick={() => save()}>
            忘记默认库
          </button>
        )}
      </div>
    </form>
  )
}
const modes = {
  folder: '本地目录',
  url: '粘贴 URL',
  create: '新建笔记',
} as const
export function BindingEditor({ topic }: { topic: Topic }) {
  const access = useNoteAccess()
  const defaultVault = useWorkspace((s) => s.data.obsidianVault)
  const index = useVaultIndex((s) => s.index)
  const [mode, setMode] = useState<keyof typeof modes>('folder')
  const [local, setLocal] = useState<VaultIndex | null>(null)
  const [chosen, setChosen] = useState<ObsidianNote>()
  const [url, setUrl] = useState('')
  const [vault, setVault] = useState(
    topic.obsidian?.vault || defaultVault || '',
  )
  const [file, setFile] = useState('')
  const [requested, setRequested] = useState('')
  const [remove, setRemove] = useState(false)
  const listing = local || (index?.vault === defaultVault ? index : null)
  const fresh = {
    vault: vaultName(vault),
    file: file.trim().replaceAll('\\', '/').replace(/\.md$/i, '') + '.md',
  }
  const note =
    mode === 'folder'
      ? chosen
      : mode === 'url'
        ? parseNoteUrl(url)
        : validNote(fresh) && !fresh.file.includes('#')
          ? fresh
          : null
  const duplicate =
    mode === 'create' &&
    note &&
    listing?.vault === note.vault &&
    listing.files.some((f) => f.toLowerCase() === note.file.toLowerCase())
  function save(ref?: ObsidianNote) {
    if (mode === 'folder' && local && ref) setVaultIndex(local)
    update((w) => ({
      ...updateTopic(w, topic.id, { obsidian: ref }),
      obsidianVault:
        ref && local && mode === 'folder'
          ? ref.vault
          : w.obsidianVault || ref?.vault,
    }))
    ui({ dialog: null })
    notify(ref ? '课题已绑定笔记' : '已解除关联，原笔记仍保留')
  }
  return (
    <div className="binding">
      <h3>{topic.name}</h3>
      {topic.obsidian && (
        <div className="existingBinding">
          <span>
            {topic.obsidian.vault} / {topic.obsidian.file}
          </span>
          {remove ? (
            <>
              <button onClick={() => setRemove(false)}>取消</button>
              <button className="red" onClick={() => save()}>
                确认解绑
              </button>
            </>
          ) : (
            <button onClick={() => setRemove(true)}>解除绑定</button>
          )}
        </div>
      )}
      <div className="seg">
        {(Object.keys(modes) as (keyof typeof modes)[]).map((id) => (
          <button
            key={id}
            className={mode === id ? 'selected' : ''}
            aria-pressed={mode === id}
            onClick={() => {
              setMode(id)
              setRemove(false)
            }}
          >
            {id === 'folder' && access?.canBrowse ? '选择笔记' : modes[id]}
          </button>
        ))}
      </div>
      {mode === 'folder' ? (
        <>
          <p className="help">
            {access?.canBrowse
              ? '可选服务器主库或本地目录，再点一篇 .md 作为课题首页。'
              : '选含 .obsidian 的仓库根目录，再点一篇 .md 作为课题首页。'}
            {desktop
              ? '可使用设置中已授权的报告仓库。'
              : '浏览器可能提示“上传”。'}
            确认后记住库名和所选笔记路径。
          </p>
          <div className="actions">
            <FolderPicker
              server
              choose={(i) => {
                setLocal(i)
                setChosen(undefined)
              }}
            />
            {listing && <strong>{listing.vault}</strong>}
          </div>
          {listing && (
            <FileList
              key={listing.vault}
              index={listing}
              select={setChosen}
              chosen={chosen?.file}
            />
          )}
        </>
      ) : mode === 'url' ? (
        <>
          <label>
            Obsidian URL
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="obsidian://open?vault=…&file=…"
            />
          </label>
          <p className="help">
            在 Obsidian 文件列表右键笔记，选择「复制路径 → 作为 Obsidian
            URL」。只接受带库名和笔记路径的打开链接。
          </p>
          {url && !note && (
            <p role="alert" className="red">
              链接无效，请复制该笔记的 Obsidian URL。
            </p>
          )}
        </>
      ) : (
        <>
          <label>
            库名
            <input
              value={vault}
              onChange={(e) => setVault(e.target.value)}
              placeholder="输入已有仓库名"
            />
          </label>
          <label>
            新笔记相对路径
            <input
              value={file}
              placeholder="学习/课题索引.md"
              onChange={(e) => setFile(e.target.value)}
            />
          </label>
          <p className="help">
            在 Obsidian
            中创建，确认文件名和位置后回来绑定。已有同名文件时请直接选用或粘贴实际链接。
          </p>
          {duplicate ? (
            <p role="alert" className="red">
              当前列表已有同名笔记。
            </p>
          ) : (
            note && (
              <a
                className="obsLink"
                href={noteUrl(note, 'new')}
                onClick={() => setRequested(noteUrl(note))}
              >
                在 Obsidian 新建 <Icon name="external" />
              </a>
            )
          )}
        </>
      )}
      {note && (
        <div className="bindingResult">
          <Icon name="gem" />
          <span>
            {note.vault} / {note.file}
          </span>
        </div>
      )}
      <div className="actions">
        <button
          className="primary"
          disabled={
            !note ||
            !!duplicate ||
            (mode === 'create' && requested !== noteUrl(note))
          }
          onClick={() => note && save(note)}
        >
          {mode === 'create' ? '已创建，确认绑定' : '确认绑定'}
        </button>
        {note && mode !== 'create' && (
          <a className="obsLink" href={noteUrl(note)}>
            试着打开 <Icon name="external" />
          </a>
        )}
      </div>
    </div>
  )
}
