import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function offline({
  desktop,
  android: p,
  snapshot,
  secret,
  vault,
}) {
  console.log('Testing opt-in offline storage and multi-device changes')
  const password = randomUUID()
  const click = (page, name) =>
    page.getByRole('button', { name, exact: true }).first().click()
  const saved = (page) =>
    page.locator('.cloudBadge.ready').waitFor({ timeout: 12000 })
  const copy = async () =>
    p.evaluate(async () => {
      const db = await new Promise((r) => {
        const req = indexedDB.open('tickroom.device.v1')
        req.onsuccess = () => r(req.result)
      })
      const data = await new Promise((r) => {
        const req = db
          .transaction('personal')
          .objectStore('personal')
          .get('encrypted')
        req.onsuccess = () => r(req.result)
      })
      db.close()
      return data ? Object.keys(data).sort() : []
    })
  const offlineSaved = () =>
    p.getByText('已离线保存，联网后同步', { exact: true }).waitFor()
  const edit = async (page, orig, title) => {
    if (page === p)
      await p
        .locator('.agendaRow')
        .filter({ hasText: orig })
        .locator('.agendaDue')
        .click()
    else
      await desktop
        .locator('.inboxRow')
        .filter({ hasText: orig })
        .locator('.inboxTitle')
        .click()
    await page.locator('dialog[open] textarea[name=title]').fill(title)
    await click(page, '保存')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  }
  await p.bringToFront()
  await saved(p)
  assert.deepEqual(await copy(), [])
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  await p.locator('.deviceSettings summary').click()
  await p.locator('[name=deviceSecret]').fill(password)
  await p.locator('[name=deviceRepeat]').fill(password)
  await click(p, '开启离线编辑')
  await p.getByText('本设备已开启', { exact: true }).waitFor()
  assert.deepEqual(await copy(), [
    'ciphertext',
    'iv',
    'salt',
    'stamp',
    'version',
  ])
  const paths = await p.evaluate(async () => {
    const names = await caches.keys()
    return (
      await Promise.all(
        names.map(async (name) =>
          (await (await caches.open(name)).keys()).map(
            (r) => new URL(r.url).pathname,
          ),
        ),
      )
    ).flat()
  })
  assert(paths.includes('/'))
  assert(paths.some((s) => s.startsWith('/assets/')))
  assert(!paths.some((s) => s.startsWith('/api/')))
  await p.context().setOffline(true)
  await p.locator('.quickAdd').click()
  await p.locator('textarea[name=title]').fill('断网途中记一条')
  await p.locator('select[name=source]').selectOption('life')
  await p.locator('form button[type=submit]').last().click()
  await offlineSaved()
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.locator('input[name=unlock]').fill(randomUUID())
  await click(p, '解锁并继续')
  await p.getByText(/离线口令不正确/).waitFor()
  await p.locator('input[name=unlock]').fill(password)
  await click(p, '解锁并继续')
  await offlineSaved()
  await p.getByText('断网途中记一条', { exact: true }).first().waitFor()
  await snapshot(p, 'a1-手机离线')
  assert(
    await p.evaluate(
      () => !JSON.stringify(localStorage).includes('断网途中记一条'),
    ),
  )
  // The offline copy has the enabled default but never contains the remote
  // vault index. A new entry writes its file only after the next accepted PATCH.
  const offlineTitle = '断网时记住一件事'
  const matches = () =>
    readdirSync(vault.directory).filter((name) => name.includes(offlineTitle))
  await p.locator('.quickWrite').click()
  const modal = p.locator('dialog[open].modal')
  await modal.locator('[name=insightText]').fill(offlineTitle)
  await modal.locator('[name=insightReflection]').fill('恢复连接后再归档')
  assert.ok(await modal.locator('[name=syncInsight]').isChecked())
  await click(modal, '保存随手记')
  await offlineSaved()
  assert.equal(matches().length, 0)
  await p.context().setOffline(false)
  await saved(p)
  assert.equal(matches().length, 1)
  assert.ok(
    readFileSync(join(vault.directory, matches()[0]), 'utf8').includes(
      '恢复连接后再归档',
    ),
  )
  await desktop.bringToFront()
  await desktop.reload()
  await saved(desktop)
  await desktop
    .locator('.sidebar')
    .getByRole('button', { name: '任务清单', exact: true })
    .click()
  await desktop
    .locator('.inboxRow')
    .filter({ hasText: '断网途中记一条' })
    .waitFor()
  await p.bringToFront()
  await p.context().setOffline(true)
  await edit(p, '断网途中记一条', '周五核对材料')
  await offlineSaved()
  await desktop.bringToFront()
  await edit(desktop, '断网途中记一条', '周六核对材料')
  await saved(desktop)
  await p.bringToFront()
  await p.context().setOffline(false)
  await p.locator('.resolveTasks summary').click({ timeout: 12000 })
  await p
    .locator('.resolveTasks label')
    .filter({ hasText: '周五核对材料' })
    .click()
  await p
    .locator('.resolveTasks label')
    .filter({ hasText: '周六核对材料' })
    .waitFor()
  const radio = await p.locator('.resolveTasks input').first().boundingBox()
  const text = await p.locator('.resolveTasks label b').first().boundingBox()
  assert(
    radio.width < 32 && text.width > 120 && text.height < 62,
    'choices fit a mobile viewport',
  )
  await snapshot(p, 'a1-手机冲突')
  await click(p, '合并并同步')
  await saved(p)
  const titles = await desktop.evaluate(async () =>
    (await (await fetch('/api/workspace')).json()).data.tasks.map(
      (t) => t.title,
    ),
  )
  assert(titles.includes('周五核对材料'))
  assert(!titles.includes('周六核对材料'))

  // A deletion on another device must never be silently undone by a stale edit.
  await p.context().setOffline(true)
  await edit(p, '周五核对材料', '手机补充材料')
  await offlineSaved()
  await desktop.bringToFront()
  await desktop.reload()
  await saved(desktop)
  await desktop
    .locator('.sidebar')
    .getByRole('button', { name: '任务清单', exact: true })
    .click()
  await desktop
    .locator('.inboxRow')
    .filter({ hasText: '周五核对材料' })
    .locator('.deleteTask')
    .click()
  await desktop.locator('.deletePrompt .danger').click()
  await saved(desktop)
  await p.bringToFront()
  await p.context().clearCookies()
  await p.context().setOffline(false)
  await p.getByText('重新登录', { exact: true }).waitFor({ timeout: 12000 })
  await p.getByText('导出本机副本').waitFor()
  assert.equal(await p.locator('[name=username]').inputValue(), 'tester')
  await p.locator('[name=password]').fill(secret)
  await p.locator('.cloudLogin button[type=submit]').click()
  await p.getByText(/云端删除「周五核对材料」/).waitFor({ timeout: 12000 })
  assert.equal(await p.locator('.resolveTasks').count(), 0)
  p.once('dialog', (d) => d.accept())
  await click(p, '读取服务器版本')
  await saved(p)
  assert(
    !(await p.evaluate(async () =>
      (await (await fetch('/api/workspace')).json()).data.tasks.some((t) =>
        t.title.includes('材料'),
      ),
    )),
  )
  await snapshot(p, 'a1-移除冲突后')
  await p.locator('.mobileDock').getByText('我的', { exact: true }).click()
  await p.locator('.deviceSettings summary').click()
  await p.getByText('本设备已开启', { exact: true }).waitFor()
  p.once('dialog', (d) => d.accept())
  await click(p, '关闭离线编辑')
  await p.getByText('已关闭离线编辑。').waitFor()
  assert.deepEqual(await copy(), [])
  console.log(
    'Offline reload, encrypted unlock, reconnect, task conflict choice and removal passed',
  )
}
