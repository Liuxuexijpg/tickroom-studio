import { z } from 'zod'
import { applyChanges, changes, mutation, type Snapshot } from './cloud.ts'
import { workspaceSchema } from './backup.ts'
import type { Workspace } from './model.ts'

// Only the sealed envelope is persisted. Credentials, key and decrypted copy stay in memory.
export interface Envelope {
  version: 1
  stamp: string
  salt: Uint8Array<ArrayBuffer>
  iv: Uint8Array<ArrayBuffer>
  ciphertext: ArrayBuffer
}
const contents = z.object({
  account: z.int().positive(),
  identity: z.uuid(),
  name: z.string().min(1).max(40),
  base: z.object({ revision: z.int().nonnegative(), data: workspaceSchema }),
  patch: z.array(mutation).max(50000),
})
export type OfflineData = z.infer<typeof contents>
export type LocalKey = { salt: Envelope['salt']; key: CryptoKey }
const encoder = new TextEncoder()
export async function deviceKey(
  password: string,
  salt = crypto.getRandomValues(new Uint8Array(16)),
): Promise<LocalKey> {
  if (
    password.trim().length < 12 ||
    password.length > 160 ||
    salt.byteLength !== 16
  )
    throw Error('离线口令应为 12–160 位。')
  const raw = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  return { salt, key }
}
function params(iv: Envelope['iv'], stamp: string) {
  return {
    name: 'AES-GCM',
    iv,
    additionalData: encoder.encode('tickroom.personal.v1/' + stamp),
  }
}
export async function sealDevice(
  secret: LocalKey,
  owner: Pick<OfflineData, 'account' | 'name' | 'identity'>,
  base: Snapshot,
  current: Workspace,
): Promise<Envelope> {
  const patch = changes(base.data, current)
  const payload = contents.parse({ ...owner, base, patch })
  // Ensure a failed validation cannot displace a usable copy.
  if (patch.length) applyChanges(payload.base.data, payload.patch)
  const stamp = crypto.randomUUID()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    params(iv, stamp),
    secret.key,
    encoder.encode(JSON.stringify(payload)),
  )
  return { version: 1, stamp, salt: secret.salt, iv, ciphertext }
}
export async function unsealDevice(saved: Envelope, password: string) {
  if (saved.version !== 1 || saved.iv.byteLength !== 12)
    throw Error('无法识别此离线副本。')
  const secret = await deviceKey(password, saved.salt)
  const raw = await crypto.subtle.decrypt(
    params(saved.iv, saved.stamp),
    secret.key,
    saved.ciphertext,
  )
  const data = contents.parse(JSON.parse(new TextDecoder().decode(raw)))
  const current = applyChanges(data.base.data, data.patch)
  return { secret, data, current }
}
