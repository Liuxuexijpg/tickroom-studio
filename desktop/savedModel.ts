import { safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  emptyModel,
  modelChange,
  modelSecret,
  type ModelInfo,
  type ModelSecret,
} from '../src/domain/aiAccess.ts'
import { writeLocal } from './preferences.ts'

const fileSchema = z.strictObject({
  revision: z.uuid(),
  sealed: z.string().min(1).max(8192),
})

// The IPC surface returns metadata only. Decryption and requests stay in main.
export function desktopModel(profile: string) {
  const path = join(profile, 'model-credential.json')
  let tail: Promise<unknown> = Promise.resolve()
  function serial<T>(fn: () => Promise<T>) {
    const next = tail.then(fn, fn)
    tail = next.then(
      () => {},
      () => {},
    )
    return next
  }
  async function read(): Promise<{ info: ModelInfo; data?: ModelSecret }> {
    const available =
      process.platform === 'win32' &&
      (await safeStorage.isAsyncEncryptionAvailable().catch(() => false))
    if (!existsSync(path)) return { info: emptyModel(available) }
    const { revision, sealed } = fileSchema.parse(
      JSON.parse(readFileSync(path, 'utf8')),
    )
    const locked = { info: { available, revision, locked: true } }
    if (!available) return locked
    try {
      const opened = await safeStorage.decryptStringAsync(
        Buffer.from(sealed, 'base64'),
      )
      const data = modelSecret.parse(JSON.parse(opened.result))
      if (opened.shouldReEncrypt) {
        const next = await safeStorage.encryptStringAsync(JSON.stringify(data))
        writeLocal(path, { revision, sealed: next.toString('base64') })
      }
      return { info: { available, revision, model: data.model }, data }
    } catch {
      return locked
    }
  }
  return {
    settings: (change?: unknown): Promise<ModelInfo> =>
      serial(async () => {
        const { info, data } = await read()
        if (change === undefined) return info
        const request = modelChange.parse(change)
        if (request.expected !== info.revision)
          throw Error('连接已更改，请刷新后再试。')
        if (request.kind === 'forget') {
          unlinkSync(path)
          return emptyModel(info.available)
        }
        if (!info.available)
          throw Error('系统加密服务不可用，请选择仅本次使用。')
        const key = request.key || data?.key
        if (!key) throw Error('请填写 DeepSeek API Key。')
        const revision = randomUUID()
        const sealed = await safeStorage.encryptStringAsync(
          JSON.stringify({ model: request.model, key }),
        )
        writeLocal(path, { revision, sealed: sealed.toString('base64') })
        return { available: true, revision, model: request.model }
      }),
    resolve: (revision: string, model: string) =>
      serial(async () => {
        const { info, data } = await read()
        if (!data || revision !== info.revision || data.model !== model)
          throw Error('保存的 DeepSeek 连接已更改，请重新配置。')
        return data.key
      }),
  }
}
