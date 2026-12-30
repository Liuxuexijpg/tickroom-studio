import assert from 'node:assert/strict'
import {
  mkdirSync,
  readdirSync,
  writeFileSync,
  appendFileSync,
  readFileSync,
} from 'node:fs'
import { join } from 'node:path'

export function fixtureVault(temp) {
  const root = join(temp, 'ReviewVault')
  const directory = join(root, '刻间', '随手记')
  for (const path of [directory, join(root, '读书'), join(root, '项目')])
    mkdirSync(path, { recursive: true })
  writeFileSync(
    join(root, '项目', '联调笔记.md'),
    '# 联调笔记\n\n保留原有约定，逐项验证。\n',
  )
  writeFileSync(
    join(root, '读书', '思考的习惯.md'),
    '# 思考的习惯\n\n每次做完一件事，留两分钟写下**自己的判断**。\n\n> 先描述今天的事实，再问下次可以怎样做。\n\n## 下一步\n\n- [x] 记录一个例子\n- [ ] 重新阅读 [[联调笔记]]\n\n| 项目 | 时间 |\n| --- | --- |\n| 复盘 | 周五 |\n\n![外链图片](https://blocked.invalid/image.png)\n\n<script>window.badNote=true</script>\n\n[危险](javascript:alert(1))\n',
  )
  writeFileSync(join(root, '读书', '时间的去向.md'), '时间与注意力')
  mkdirSync(join(root, '生活', '音乐'), { recursive: true })
  writeFileSync(
    join(root, '生活', '音乐', '歌单.md'),
    '# 我喜欢的音乐\n\n- 清晨的钢琴曲',
  )
  return { root, directory, appendRoot: root, vault: 'ReviewVault' }
}
export async function obsidian({ desktop, android: p, snapshot, vault }) {
  console.log(
    'Testing Obsidian capture, external edits, archive opt-out, safe Markdown and mobile navigation',
  )
  const click = (scope, name) =>
    scope.getByRole('button', { name, exact: true }).first().click()
  const saved = (page) =>
    page.locator('.cloudBadge.ready').waitFor({ timeout: 12000 })
  const phoneNav = async (name) => {
    await p.getByLabel('打开导航').click()
    await click(p.locator('.mobileNav'), name)
  }
  const nav = (name) => click(desktop.locator('.app>.sidebar'), name)
  const modal = p.locator('dialog[open].modal')
  await p.bringToFront()
  await p.reload()
  await saved(p)
  await p.locator('.quickWrite').click()
  const title = '周五给自己留十分钟复盘'
  const thought = '写下今天真正改变了什么。'
  await modal.locator('[name=insightText]').fill(title)
  await modal.locator('[name=insightReflection]').fill(thought)
  const toggle = modal.locator('[name=syncInsight]')
  await toggle.waitFor()
  assert.ok(await toggle.isChecked())
  await modal.locator('.insightSync').scrollIntoViewIfNeeded()
  await snapshot(p, 'v12-手机随手记')
  await click(modal, '保存随手记')
  await saved(p)
  const entries = () =>
    readdirSync(vault.directory).filter((s) => s.includes(title))
  assert.equal(entries().length, 1)
  const path = join(vault.directory, entries()[0])
  const read = () => readFileSync(path, 'utf8')
  assert.ok(read().includes(thought))
  const extra = '在手机的 Obsidian 里又写了两句。'
  appendFileSync(path, '\n' + extra + '\n')
  await desktop.bringToFront()
  await desktop.reload()
  await saved(desktop)
  await nav('灵感库')
  const idea = desktop.locator('.ideaTitle').filter({ hasText: title })
  const dialog = desktop.locator('dialog[open].modal')
  await idea.click()
  await dialog.getByText(extra, { exact: false }).waitFor()
  await dialog.locator('.noteCompare').scrollIntoViewIfNeeded()
  await snapshot(desktop, 'v12-带回感悟')
  await click(dialog, '带回感悟')
  assert.ok(
    (await dialog.locator('[name=insightReflection]').inputValue()).includes(
      extra,
    ),
  )
  await dialog.locator('[name=insightText]').fill(title + '，只记一件事')
  await click(dialog, '保存随手记')
  await saved(desktop)
  assert.equal(entries().length, 1)
  assert.ok(read().includes(extra) && read().includes('只记一件事'))
  const before = read()
  await idea.click()
  await dialog.locator('[name=syncInsight]').uncheck()
  await dialog.locator('[name=insightReflection]').fill('这次不写入文件')
  await click(dialog, '保存随手记')
  await saved(desktop)
  assert.equal(read(), before)
  await idea.click()
  assert.ok(!(await dialog.locator('[name=syncInsight]').isChecked()))
  await desktop.getByLabel('关闭弹窗', { exact: true }).click()
  await p.bringToFront()
  await p.reload()
  await saved(p)
  await p.locator('.quickWrite').click()
  await modal.locator('[name=insightText]').fill('晚风里的木吉他')
  await modal.locator('[name=insightReflection]').fill('适合在回家的路上听。')
  await click(modal, '追加到已有笔记')
  await modal.locator('.noteBranch').filter({ hasText: '生活' }).click()
  await modal.locator('.noteBranch').filter({ hasText: '音乐' }).click()
  await modal.locator('.noteLeaf').filter({ hasText: '歌单' }).click()
  await modal
    .locator('.appendPreview')
    .getByText(/清晨的钢琴曲/)
    .waitFor()
  const song = () =>
    readFileSync(join(vault.root, '生活', '音乐', '歌单.md'), 'utf8')
  assert.ok(!song().includes('木吉他'))
  await modal.locator('.appendPreview').scrollIntoViewIfNeeded()
  await snapshot(p, 'v13-手机追加预览')
  const request = p.waitForResponse((r) =>
    r.url().endsWith('/api/obsidian/append'),
  )
  await click(modal, '确认追加并保存')
  assert.equal((await (await request).json()).status, 'appended')
  assert.ok(
    song().startsWith('# 我喜欢的音乐\n\n- 清晨的钢琴曲\n\n### ') &&
      song().includes('适合在回家的路上听。'),
  )
  assert.equal(
    readdirSync(vault.directory).filter((s) => s.includes('木吉他')).length,
    0,
  )
  await saved(p)
  for (const page of [desktop, p]) {
    await page.bringToFront()
    if (page === p) await phoneNav('知识库')
    else await nav('知识库')
    let external = 0,
      reads = 0
    const watch = (req) => {
      if (req.url().includes('blocked.invalid')) external++
      if (req.url().endsWith('/api/obsidian/read')) reads++
    }
    page.on('request', watch)
    await click(page.locator('.libraryTabs'), 'Obsidian')
    const view = page.locator('.serverLibrary')
    await page.locator('.toast').waitFor({ state: 'hidden' })
    if (page !== p)
      await view.locator('.noteBranch').filter({ hasText: '读书' }).click()
    await view.locator('.noteBranch').filter({ hasText: '生活' }).click()
    await view.locator('.noteBranch').filter({ hasText: '音乐' }).click()
    await view.locator('.noteLeaf').filter({ hasText: '歌单' }).waitFor()
    await snapshot(page, page === p ? 'v13-手机目录' : 'v13-电脑目录')
    if (page === p)
      await view.locator('.noteBranch').filter({ hasText: '读书' }).click()
    const target = view
      .locator('.libraryList button')
      .filter({ hasText: '思考的习惯' })
    await target.waitFor()
    assert.equal(reads, 0)
    if (page === p) await snapshot(page, 'v12-手机主库')
    await view.getByLabel('搜索服务器笔记').fill('思考')
    assert.equal(await view.locator('.libraryList .noteLeaf').count(), 1)
    await view.getByLabel('搜索服务器笔记').clear()
    await target.click()
    const body = view.locator('.noteProse')
    await body.locator('h1').filter({ hasText: '思考的习惯' }).waitFor()
    assert.equal(reads, 1)
    assert.equal(
      await body.locator('img,iframe,script,a[href^="javascript:"]').count(),
      0,
    )
    assert.equal(await body.locator('table').count(), 1)
    assert.equal(external, 0)
    assert.equal(await page.evaluate(() => !!window.badNote), false)
    assert.equal(
      await page.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage]).includes('自己的判断'),
      ),
      false,
    )
    await snapshot(page, page === p ? 'v12-手机正文' : 'v12-主库阅读')
    await click(view, '源码')
    assert.ok(
      (await view.locator('.noteRaw').textContent()).includes('[[联调笔记]]'),
    )
    await click(view, '阅读')
    await click(view, '联调笔记')
    await body.getByText('保留原有约定，逐项验证。').waitFor()
    await click(view, '上一篇')
    await body.locator('h1').filter({ hasText: '思考的习惯' }).waitFor()
    if (page === desktop) {
      const card = view.locator('.vaultTodos')
      await card.locator('summary').first().click()
      const link = '重新阅读 [[联调笔记]]'
      const path = join(vault.root, '读书', '思考的习惯.md')
      const original = readFileSync(path, 'utf8')
      await card.getByLabel('选择笔记待办').selectOption(link)
      await card.getByLabel('任务归属').selectOption('study')
      await card.getByLabel('在本机自动核对这一行').check()
      await click(card, '新建任务并联动')
      await card.locator('.vaultLink').waitFor()
      await saved(page)
      await card.getByText('本机自动核对中', { exact: true }).waitFor()
      await snapshot(page, 'v22-笔记待办')
      await nav('任务清单')
      const row = page.locator('.inboxRow').filter({ hasText: link })
      await row.getByRole('checkbox').click()
      await saved(page)
      const synced = original.replace('- [ ] ' + link, '- [x] ' + link)
      const until = Date.now() + 16000
      while (readFileSync(path, 'utf8') !== synced && Date.now() < until)
        await page.waitForTimeout(220)
      assert.equal(readFileSync(path, 'utf8'), synced)
      await saved(page)
      const changed = original + '\n我的感悟，保持原文。'
      writeFileSync(path, changed)
      const controls = page.locator('.linkedChecks')
      await controls.locator('summary').first().click()
      await click(controls, '核对勾选')
      await row.waitFor()
      await controls.getByText(/已按笔记更新任务/).waitFor()
      assert.equal(readFileSync(path, 'utf8'), changed)
      await click(controls, '解除')
      await click(controls, '确认解除，保留两端')
      await controls.waitFor({ state: 'hidden' })
      await saved(page)
      assert.ok(
        !(await page.evaluate(() =>
          JSON.stringify([localStorage, sessionStorage]).includes(
            '我的感悟，保持原文',
          ),
        )),
      )
      await nav('知识库')
    }
    if (page === p) {
      await click(view, '目录')
      await target.waitFor()
      await click(p.locator('.mobileDock'), '我的')
    }
    page.off('request', watch)
  }
}
