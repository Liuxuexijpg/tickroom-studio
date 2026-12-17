import { useState } from 'react'
import { cloudAddress } from '../../domain/cloudAddress'
import { unwrap } from '../../domain/desktop'
import { Panel } from '../../components/Common'
import { Icon } from '../../components/Icon'
const addressKey = 'tickroom.server.url'
export function CloudLauncher() {
  const api = window.tickroom
  const [url, setUrl] = useState(() =>
    api ? localStorage.getItem(addressKey) || '' : '',
  )
  const [message, setMessage] = useState('')
  const [opening, setOpening] = useState(false)
  if (!api) return null
  return (
    <Panel title="连接个人云">
      <form
        className="pad settings"
        onSubmit={async (e) => {
          e.preventDefault()
          if (opening) return
          setMessage('')
          try {
            const origin = cloudAddress(url)
            setOpening(true)
            const connected = unwrap(await api.openCloud(origin))
            localStorage.setItem(addressKey, connected)
            setMessage('云端工作区已在独立窗口打开。')
          } catch (e) {
            setMessage((e as Error).message)
          } finally {
            setOpening(false)
          }
        }}
      >
        <p>
          登录与手机相同的服务器。本机工作区会保留在此窗口，内容不会自动上传。要迁移数据，请导出
          JSON 后在云端窗口确认导入。
        </p>
        <label>
          服务器地址
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            required
            placeholder="https://你的域名或公网 IP"
            autoComplete="off"
          />
        </label>
        <button type="submit" className="primary" disabled={opening}>
          <Icon name="external" />
          {opening ? '正在连接…' : '打开云端工作区'}
        </button>
        {message && <p role="status">{message}</p>}
      </form>
    </Panel>
  )
}
