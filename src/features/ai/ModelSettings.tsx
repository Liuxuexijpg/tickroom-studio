import { useState } from 'react'
import { Panel } from '../../components/Common'
import { cloud } from '../../store/cloud'
import { chatUrl, defaults, type Provider } from './client'
import {
  configureModel,
  disableModel,
  enableDirect,
  enableSaved,
  refreshModels,
  useConnection,
  useModels,
} from './connection'
import { useRequest } from './useRequest'

const place = () => (cloud ? '个人云' : '本机')
function ModelFields({ inline = false }: { inline?: boolean }) {
  const s = useModels()
  const connection = useConnection()
  const [profile, setProfile] = useState<typeof defaults.deepseek>(() =>
    connection.config
      ? { ...connection.config, saved: undefined }
      : s.info.model
        ? { ...defaults.deepseek, model: s.info.model }
        : s.profiles.deepseek,
  )
  const [key, setKey] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const request = useRequest()
  const { provider } = profile
  const deep = provider === 'deepseek'
  const saved = deep && s.info.model && s.info.revision
  const available = deep && s.info.available && s.state === 'ready'
  const hasKey = !!key.trim()
  const busy = saving || request.busy
  const valid = !!profile.model.trim() && !busy
  const canTest =
    valid && (!deep || hasKey || !!(saved && profile.model === s.info.model))
  function change() {
    request.cancel()
    setMessage('')
  }
  function switchTo(value: Provider) {
    change()
    setKey('')
    setProfile(
      value === 'deepseek' && s.info.model
        ? { ...defaults.deepseek, model: s.info.model }
        : s.profiles[value],
    )
  }
  async function save(remember: boolean) {
    change()
    setSaving(true)
    try {
      if (remember && saved && !hasKey && profile.model === s.info.model) {
        enableSaved()
        setMessage('已启用保存的连接。')
      } else if (remember) {
        await configureModel({
          kind: 'save',
          model: profile.model.trim(),
          key: key.trim() || undefined,
          expected: s.info.revision,
        })
        setMessage(
          '已加密保存并启用。' +
            (cloud
              ? '同一账号的其他设备可直接使用。'
              : '重启本机应用后可继续使用。'),
        )
      } else {
        chatUrl(profile)
        enableDirect(profile, key)
        setMessage(
          deep || hasKey
            ? '已启用，本次使用的密钥将在页面关闭时清除。'
            : '已保存，工作台将使用此模型。',
        )
      }
      setKey('')
    } catch (e) {
      setMessage(
        e instanceof TypeError
          ? '请输入有效的模型接口地址。'
          : (e as Error).message,
      )
    } finally {
      setSaving(false)
    }
  }
  async function forget() {
    if (
      !s.info.revision ||
      !window.confirm(
        cloud
          ? '删除个人云保存的密钥？此账号的所有设备将无法继续使用它。'
          : '删除本机保存的密钥？',
      )
    )
      return
    change()
    setSaving(true)
    try {
      await configureModel({ kind: 'forget', expected: s.info.revision })
      setKey('')
      setMessage('已删除' + place() + '保存的 DeepSeek 密钥。')
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div
      className={'aiSettings ' + (inline ? 'inlineModel' : 'pad')}
      onKeyDown={(e) => {
        if (
          e.key === 'Enter' &&
          e.target instanceof HTMLInputElement &&
          !e.nativeEvent.isComposing
        )
          e.preventDefault()
      }}
    >
      {!inline && (
        <div className="modelStatus">
          <strong>{connection.ready ? connection.label : 'AI 未启用'}</strong>
          <small>
            {connection.ready
              ? connection.config?.saved
                ? place() + '已保存'
                : '此设备直连'
              : '默认使用 DeepSeek，也可选择兼容接口'}
          </small>
        </div>
      )}
      {s.state === 'error' && (
        <p role="alert">
          暂时无法读取已存连接，请先检查网络或系统加密服务。{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() => void refreshModels()}
          >
            重新读取
          </button>
        </p>
      )}
      {s.info.locked && (
        <p role="alert">已存密钥无法解密。可恢复原加密环境，或重新填写密钥。</p>
      )}
      <div className="two">
        <label>
          模型服务
          <select
            value={provider}
            disabled={saving}
            onChange={(e) => switchTo(e.target.value as Provider)}
          >
            <option value="deepseek">DeepSeek API</option>
            <option value="local">本地 / OpenAI 兼容服务</option>
          </select>
        </label>
        <label>
          模型名称
          <input
            value={profile.model}
            disabled={saving}
            maxLength={deep ? 100 : 256}
            placeholder={
              deep ? defaults.deepseek.model : '服务中已加载的模型 ID'
            }
            onChange={(e) => {
              change()
              setProfile({ ...profile, model: e.target.value })
            }}
          />
        </label>
      </div>
      {!deep && (
        <label>
          接口地址
          <input
            type={inline ? 'text' : 'url'}
            inputMode="url"
            autoCapitalize="off"
            spellCheck={false}
            value={profile.baseUrl}
            disabled={saving}
            onChange={(e) => {
              change()
              setKey('')
              setProfile({ ...profile, baseUrl: e.target.value })
            }}
          />
        </label>
      )}
      <label>
        API Key{!deep ? '（可选）' : saved ? '（已保存）' : ''}
        <input
          type="password"
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          value={key}
          disabled={saving}
          placeholder={saved ? '留空继续使用，填写后可更换' : '粘贴 API Key'}
          onChange={(e) => {
            change()
            setKey(e.target.value)
          }}
        />
      </label>
      <p className="help">
        {deep
          ? available
            ? cloud
              ? '保存到个人云后，密钥由你的服务器加密保管。同一账号的设备可通过服务器调用 DeepSeek，家人需单独配置。'
              : '本机保存使用 Windows 账户加密，仅在本机窗口使用。'
            : (cloud ? '服务器未启用密钥保存或暂时离线。' : '') +
              '仅本次使用，刷新或关闭后需重新填写。'
          : '兼容接口由此设备直连。仅保存地址和模型名，密钥只在本次页面使用。' +
            (!window.tickroom ? '服务需允许浏览器跨域访问。' : '')}
        {deep && ' 仅连接 api.deepseek.com。'} 测试连接仅发送固定测试语句。
      </p>
      <div className="actions">
        {available && (
          <button
            type="button"
            className="primary"
            disabled={!valid || (!hasKey && !saved)}
            onClick={() => void save(true)}
          >
            {saved && !hasKey && profile.model === s.info.model
              ? '启用已保存连接'
              : (saved ? '更新' : '保存到') + place() + '并启用'}
          </button>
        )}
        <button
          type="button"
          className={available ? '' : 'primary'}
          disabled={!valid || (deep && !hasKey)}
          onClick={() => void save(false)}
        >
          {deep ? '仅本次使用' : '保存并启用'}
        </button>
        <button
          type="button"
          disabled={!canTest}
          onClick={() => {
            setMessage('')
            const test =
              deep && !hasKey && saved ? { ...profile, saved } : profile
            void request.run(
              test,
              key,
              '请简短回答。',
              '连接测试，请回复 OK。',
              () => setMessage('连接成功，模型已返回回复。'),
            )
          }}
        >
          {request.busy ? '测试中…' : '测试连接'}
        </button>
        {request.busy && (
          <button type="button" onClick={request.cancel}>
            取消测试
          </button>
        )}
      </div>
      {!inline && (
        <div className="actions modelControls">
          {connection.ready && (
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                change()
                disableModel()
                setKey('')
                setMessage('已在此设备停用 AI。')
              }}
            >
              在此设备停用 AI
            </button>
          )}
          {s.info.revision && (
            <button
              type="button"
              className="link red"
              disabled={busy}
              onClick={() => void forget()}
            >
              删除{place()}密钥
            </button>
          )}
        </div>
      )}
      {request.error || message ? (
        <p role="status" className={request.error ? 'red' : ''}>
          {request.error || message}
        </p>
      ) : null}
    </div>
  )
}

export function ModelSettings() {
  const { state } = useModels()
  return (
    <Panel title="AI 模型连接">
      {state === 'loading' ? (
        <p className="pad">正在读取模型配置…</p>
      ) : (
        <ModelFields />
      )}
    </Panel>
  )
}

export function InlineModel({ expanded = false }: { expanded?: boolean } = {}) {
  const { loading } = useConnection()
  if (loading) return <small>正在读取模型配置…</small>
  return (
    <details className="modelInline" open={expanded || undefined}>
      <summary>在这里连接 AI</summary>
      <p className="help">设置时保留当前输入。连接后再点生成，内容才会发送。</p>
      <ModelFields inline />
    </details>
  )
}
