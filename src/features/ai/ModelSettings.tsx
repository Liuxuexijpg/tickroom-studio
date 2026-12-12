import { useState } from 'react'
import { Panel } from '../../components/Common'
import { type Provider } from './client'
import { useModels } from './connection'
import { useRequest } from './useRequest'

export function ModelSettings() {
  const settings = useModels()
  const [provider, select] = useState<Provider>(settings.selected || 'local')
  const [profile, setProfile] = useState(settings.profiles[provider])
  const [key, setKey] = useState(settings.keys[provider] || '')
  const [message, setMessage] = useState('')
  const request = useRequest()
  function change() {
    request.cancel()
    setMessage('')
  }
  function switchTo(value: Provider) {
    change()
    select(value)
    setProfile(settings.profiles[value])
    setKey(settings.keys[value] || '')
  }
  const ready =
    !!profile.model.trim() && (provider !== 'deepseek' || !!key.trim())
  return (
    <Panel title="AI 模型连接">
      <div className="pad aiSettings">
        <p className="help">
          当前启用 ·{' '}
          {settings.selected
            ? settings.profiles[settings.selected].model +
              '（' +
              settings.profiles[settings.selected].baseUrl +
              '）'
            : '未启用'}
        </p>
        <div className="two">
          <label>
            模型服务
            <select
              value={provider}
              onChange={(e) => switchTo(e.target.value as Provider)}
            >
              <option value="local">本地 / OpenAI 兼容服务</option>
              <option value="deepseek">DeepSeek API</option>
            </select>
          </label>
          <label>
            模型名称
            <input
              value={profile.model}
              placeholder={
                provider === 'local'
                  ? '服务中已加载的模型 ID'
                  : 'deepseek-flash'
              }
              onChange={(e) => {
                change()
                setProfile({ ...profile, model: e.target.value })
              }}
            />
          </label>
        </div>
        <label>
          接口地址
          <input
            value={profile.baseUrl}
            type="url"
            readOnly={provider === 'deepseek'}
            onChange={(e) => {
              change()
              setKey('')
              setProfile({ ...profile, baseUrl: e.target.value })
            }}
          />
        </label>
        <label>
          API Key{provider === 'local' ? '（可选）' : ''}
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => {
              change()
              setKey(e.target.value)
            }}
          />
        </label>
        <p className="help">
          地址和模型名保存在{window.tickroom ? '本机应用配置' : '此浏览器'}
          。密钥仅在当前页面内存中使用，刷新后需重新填写。
          {!window.tickroom &&
            provider === 'local' &&
            '本地服务需允许当前工作台地址的跨域请求。'}
        </p>
        <div className="actions">
          <button
            className="primary"
            disabled={!ready || request.busy}
            onClick={() => {
              try {
                settings.save(
                  {
                    ...profile,
                    baseUrl: profile.baseUrl.trim(),
                    model: profile.model.trim(),
                  },
                  key,
                )
                setMessage('已保存，工作台将使用此模型。')
              } catch {
                setMessage('请输入有效的模型接口地址。')
              }
            }}
          >
            保存并启用
          </button>
          <button
            disabled={!ready || request.busy}
            onClick={() => {
              setMessage('')
              void request.run(
                profile,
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
            <button
              onClick={() => {
                request.cancel()
                setMessage('已取消测试。')
              }}
            >
              取消测试
            </button>
          )}
          {settings.selected && (
            <button
              onClick={() => {
                change()
                settings.disable()
                setKey('')
                setMessage('AI 已停用。')
              }}
            >
              停用 AI
            </button>
          )}
        </div>
        <p role="status">{request.error || message}</p>
      </div>
    </Panel>
  )
}
