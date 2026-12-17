import type { Envelope } from '../domain/offline'

const storeName = 'personal'
const key = 'encrypted'
// Opening the DB is optional. Denied storage must not prevent online login.
function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('tickroom.device.v1', 1)
    req.onupgradeneeded = () => req.result.createObjectStore(storeName)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(Error('请先关闭其他刻间页面。'))
    req.onsuccess = () => resolve(req.result)
  })
}
export async function deviceCopy() {
  const db = await database()
  try {
    return await new Promise<Envelope | undefined>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly')
      const read = tx.objectStore(storeName).get(key)
      tx.oncomplete = () => resolve(read.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}
// Compare and swap inside one transaction so a second tab cannot erase pending edits.
export async function replaceCopy(
  expected: string | undefined,
  next?: Envelope,
) {
  const db = await database()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite')
      const entries = tx.objectStore(storeName)
      const read = entries.get(key)
      let mismatch = false
      read.onsuccess = () => {
        const original = read.result as Envelope | undefined
        if (original?.stamp !== expected || (!!original && !expected)) {
          mismatch = true
          tx.abort()
          return
        }
        if (next) entries.put(next, key)
        else entries.delete(key)
      }
      tx.oncomplete = () => resolve()
      tx.onabort = () =>
        reject(
          mismatch
            ? Error('另一窗口已改动离线副本，当前窗口不会覆盖它。')
            : Error('离线保存失败，请检查浏览器存储空间。'),
        )
    })
  } finally {
    db.close()
  }
}
// The worker only caches the application shell, never the API.
export async function offlineReady() {
  if (
    !('serviceWorker' in navigator) ||
    !crypto.subtle ||
    !('indexedDB' in window)
  )
    throw Error('此浏览器不支持离线编辑。')
  let timer = 0
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(Error('应用资源尚未就绪，请联网刷新后重试。')),
          10000,
        )
      }),
    ])
    if (
      !registration.active ||
      !(await caches.keys()).some((k) => k.startsWith('tickroom-shell-'))
    )
      throw Error('请重新打开页面，等待新版应用资源就绪。')
  } finally {
    window.clearTimeout(timer)
  }
}
