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
            setMessage(
              '云端工作区已在独立窗口打开。登录后可在个人云设置里选择「设为启动工作区」。',
            )
          } catch (e) {
            setMessage((e as Error).message)
          } finally {
            setOpening(false)
          }
        }}
      >
        <p>
          登录与手机相同的服务器和账号，就能查看原来的数据。本机内容独立保留。导入备份会替换目标工作区，请勿用空备份迁移。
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
