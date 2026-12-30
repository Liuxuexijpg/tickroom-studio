import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'

const key = randomUUID(),
  messages = []
const original =
  '嗯就是我今天和朋友聊到那个上线的第一天，要先看看用户到底有没有用上。'
const improved = '上线第一天，先确认用户是否真正用上了新功能。'
const name = '私密昵称',
  impact = '私密收获',
  thought = '自己的思考只在我的笔记里'
const summary = {
  principle: '以实际使用情况检验交付。',
  question: '下次上线如何检查使用情况？',
  action: '约一位用户试用',
}
export const fixtureAI = {
  master: randomBytes(32).toString('hex'),
  send: async (url, init) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions')
    assert.equal(
      new Headers(init.headers).get('Authorization'),
      'Bearer ' + key,
    )
    const body = JSON.parse(init.body)
    assert.ok(
      !init.body.includes(name) &&
        !init.body.includes(impact) &&
        !init.body.includes(thought),
    )
    messages.push(body.messages[1].content)
    if (messages.length === 1) return new Response('', { status: 429 })
    if (body.messages[0].content.includes('一对一学习教练')) {
      assert.deepEqual(body.response_format, { type: 'json_object' })
      assert.deepEqual(body.thinking, { type: 'disabled' })
      const data = JSON.parse(messages.at(-1))
      assert.equal(data.模式, '作答讲解')
      assert.ok(!init.body.includes(original))
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: '联调与验收',
                summary: '先确认发生时间。',
                feedback: '再试试区别影响和原因。',
                branches: [
                  {
                    relation: '问题',
                    point: '影响当前联调',
                    example: '环境失约',
                  },
                  {
                    relation: '风险',
                    point: '将来可能发生',
                    example: '验收可能延期',
                  },
                ],
                recall: [
                  { prompt: '验收已延期，应当如何登记？', answer: '问题日志' },
                ],
              }),
            },
          },
        ],
      })
    }
    const content = body.messages[0].content.includes('中文编辑')
      ? improved
      : JSON.stringify(summary)
    return Response.json({ choices: [{ message: { content } }] })
  },
}
export async function improvements({ desktop, android: p, snapshot }) {
  const click = (scope, label) =>
    scope.getByRole('button', { name: label, exact: true }).first().click()
  const nav = (label) => click(desktop.locator('.app>.sidebar'), label)
  const saved = async (page) => page.locator('.cloudBadge.ready').waitFor()
  const close = (page) => page.getByLabel('关闭弹窗', { exact: true }).click()
  const dialog = p.locator('dialog.modal[open]')
  const sync = async (page) => {
    await page.bringToFront()
    await page.reload()
    await saved(page)
  }
  const noOverflow = async (page) => {
    const bad = await page
      .locator(
        'dialog[open] .dialogBody, .top, .inboxRow, .agendaRow, .agendaLink b, .ideaGrid, .recallNudge',
      )
      .evaluateAll((nodes) =>
        nodes
          .filter((n) => n.scrollWidth > n.clientWidth + 2)
          .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
      )
    assert.deepEqual(bad, [])
  }
  console.log(
    'Testing mobile in-place connection, AI edits, private fields and acknowledgements',
  )
  await sync(p)
  await p.setViewportSize({ width: 360, height: 800 })
  await snapshot(p, 'v11-手机主页')
  await p.locator('.quickWrite').click()
  await click(dialog, '朋友交流')
  await dialog.locator('[name=insightText]').fill(original)
  await dialog.locator('[name=insightReflection]').fill(thought)
  await dialog.locator('[name=friendName]').fill(name)
  await dialog.locator('[name=friendImpact]').fill(impact)
  await dialog.locator('[name=thanks]').selectOption('pending')
  await click(dialog, 'AI 润色')
  const box = dialog.locator('.aiSettings')
  assert.equal(await box.locator('select').inputValue(), 'deepseek')
  await snapshot(p, 'v11-手机连接')
  await noOverflow(p)
  await box.locator('input[type=password]').fill(key)
  await dialog.locator('[name=insightText]').fill(original + '补充')
  await dialog.locator('[name=insightText]').fill(original)
  assert.equal(await box.locator('input[type=password]').inputValue(), key)
  await click(box, '保存到个人云并启用')
  await box.waitFor({ state: 'detached' })
  assert.equal(messages.length, 0)
  assert.equal(
    await dialog.locator('[name=insightText]').inputValue(),
    original,
  )
  await click(dialog, 'AI 润色')
  await dialog.getByText(/请求过于频繁/).waitFor()
  assert.equal(
    await dialog.locator('[name=insightText]').inputValue(),
    original,
  )
  await click(dialog, 'AI 润色')
  await dialog.getByText(improved, { exact: true }).waitFor()
  await snapshot(p, 'v11-手机润色')
  await click(dialog, '采用润色稿')
  assert.equal(
    await dialog.locator('[name=insightPolished]').inputValue(),
    improved,
  )
  assert.equal(
    await dialog.locator('[name=insightText]').inputValue(),
    original,
  )
  await dialog.locator('.ideaScope summary').click()
  const instruction = dialog.locator('.ideaScope textarea')
  await instruction.fill('请给出具体的行动')
  await dialog.locator('[name=insightText]').fill(original + '补充')
  await dialog.locator('[name=insightText]').fill(original)
  assert.equal(await instruction.inputValue(), '请给出具体的行动')
  await click(dialog, 'AI 提炼与出题')
  await click(dialog, '填入理解、问题和行动')
  assert.equal(
    await dialog.locator('[name=principle]').inputValue(),
    summary.principle,
  )
  assert.deepEqual(messages.slice(0, 2), [original, original])
  assert.deepEqual(JSON.parse(messages[2]), {
    instruction: '请给出具体的行动',
    context: { 原文: original },
  })
  await click(dialog, '保存随手记')
  await dialog.waitFor({ state: 'hidden' })
  await saved(p)
  await sync(p)
  await p.locator('.quickLibrary').click()
  await p.getByText(improved, { exact: true }).waitFor()
  await click(p, '待致谢 1')
  await p.locator('.ideaGrid .ideaTitle').click()
  await dialog.locator('.ideaScope').waitFor()
  await noOverflow(p)
  await dialog
    .locator('[name=thanks]')
    .evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await snapshot(p, 'v11-朋友交流')
  await close(p)
  const appData = await p.evaluate(async () =>
    JSON.stringify([
      localStorage,
      sessionStorage,
      await (await fetch('/api/workspace')).json(),
      await (await fetch('/api/ai')).json(),
    ]),
  )
  assert(!appData.includes(key))
  await sync(desktop)
  await desktop.locator('.local .connected').waitFor({ state: 'attached' })
  await snapshot(desktop, 'v11-工作室')
  await desktop.keyboard.press('Alt+n')
  const modal = desktop.locator('dialog[open].modal')
  await modal.locator('[name=insightText]').fill(original)
  await click(modal, 'AI 润色')
  await modal.getByText(improved, { exact: true }).waitFor()
  assert.equal(messages.length, 4)
  desktop.once('dialog', (d) => d.dismiss())
  await close(desktop)
  assert.equal(await modal.locator('[name=insightText]').inputValue(), original)
  desktop.once('dialog', (d) => d.accept())
  await close(desktop)
  await nav('灵感库')
  await desktop.getByRole('searchbox', { name: '搜索灵感' }).fill(name)
  assert.equal(await desktop.locator('.ideaTitle').count(), 1)
  await snapshot(desktop, 'v11-灵感库')
  await desktop.locator('.ideaTitle').click()
  assert.equal(await modal.locator('[name=insightText]').inputValue(), original)
  assert.equal(await modal.locator('[name=friendImpact]').inputValue(), impact)
  await modal.locator('[name=thanks]').selectOption('sent')
  await click(modal, '保存随手记')
  await saved(desktop)
  await desktop.locator('.ideaThanks.sent').waitFor()
  // Go straight to a question on the phone. Verify the server-issued model
  // connection and saved work on a second client without shipping private notes.
  await p.bringToFront()
  await p.goto(new URL('/#learn', p.url()).href)
  await p.locator('.exerciseOptions').waitFor()
  await snapshot(p, 'v18-phone')
  await p
    .locator('.exerciseOptions button')
    .filter({ hasText: '已发生的问题' })
    .click()
  await saved(p)
  await click(p, '让 AI 讲透')
  assert.equal(messages.length, 4)
  await click(p, '请 AI 讲这道题')
  await p.locator('.coachResult .logicTree').waitFor()
  await click(p, '保留讲解并加入 1 道题')
  await saved(p)
  assert.equal(messages.length, 5)
  await sync(desktop)
  await nav('学习中心')
  await desktop.locator('.practiceFinish').waitFor()
  await click(desktop, '回看上一题')
  await click(desktop, '回看 AI 讲解')
  await desktop.locator('.coachResult .logicTree').waitFor()
  assert.equal(messages.length, 5)
  await desktop
    .locator('.coachResult button')
    .filter({ hasText: '现在试一题' })
    .first()
    .click()
  await desktop
    .getByText('验收已延期，应当如何登记？', { exact: true })
    .waitFor()
  console.log(
    'Passed phone shortcut, saved DeepSeek model, recall and cross-device practice.',
  )
  await nav('系统设置')
  await desktop
    .locator('.aiSettings')
    .evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await snapshot(desktop, 'v11-云端连接')
  const custom = 'deepseek-v4-pro'
  await desktop.locator('.aiSettings').getByLabel('模型名称').fill(custom)
  await click(desktop, '更新个人云并启用')
  await desktop.getByText(/已加密保存并启用/).waitFor()
  await click(desktop, '在此设备停用 AI')
  await desktop.reload()
  await saved(desktop)
  await nav('系统设置')
  await desktop.locator('.modelStatus').getByText('AI 未启用').waitFor()
  assert.equal(
    await desktop.locator('.aiSettings').getByLabel('模型名称').inputValue(),
    custom,
  )
  await click(desktop, '启用已保存连接')
  await desktop.locator('.local .connected').waitFor({ state: 'attached' })
  desktop.once('dialog', async (d) => d.accept())
  await click(desktop, '删除个人云密钥')
  await desktop.getByText('已删除个人云保存的 DeepSeek 密钥。').waitFor()
  await sync(p)
  await p.locator('.quickWrite').click()
  await dialog.locator('.modelInline').waitFor()
  await close(p)
  console.log('Testing long titles, layout and splitting')
  const long =
    '复核交付清单中的设备编号。' + 'Y'.repeat(72) + '核对最后的几项附件'
  await p.locator('.quickAdd').click()
  const title = dialog.locator('textarea[name=title]')
  await title.fill(long)
  await p.waitForFunction(() => {
    const el = document.querySelector('textarea[name=title]')
    return el.clientHeight > 60 && el.scrollHeight <= el.clientHeight + 1
  })
  for (const width of [320, 390, 360]) {
    await p.setViewportSize({ width, height: 800 })
    await p.waitForFunction(() => {
      const el = document.querySelector('textarea[name=title]')
      return el.scrollHeight <= el.clientHeight + 1
    })
    await noOverflow(p)
  }
  await title.fill(
    '联调结束前，核对各门店的库存同步结果、缺货提示和退货入库记录，整理异常明细并提交给测试负责人复查。',
  )
  await snapshot(p, 'v11-长任务名')
  const suffix = '补充检查内容'.repeat(8)
  await title.fill(long + suffix)
  await dialog.locator('[name=description]').fill('原有说明')
  await click(dialog, '将后文移到说明')
  assert.equal(
    (await title.inputValue()) +
      (await dialog.locator('[name=description]').inputValue()),
    long + suffix + '\n原有说明',
  )
  await title.fill(long)
  await click(dialog, '保存')
  await saved(p)
  await p
    .locator('.todayGroup .agendaLink b')
    .filter({ hasText: long })
    .waitFor()
  await noOverflow(p)
  await sync(desktop)
  await nav('任务清单')
  await desktop.getByText(long, { exact: true }).waitFor()
  await noOverflow(desktop)
  await desktop.getByText(long, { exact: true }).click()
  assert.equal(await modal.locator('[name=title]').inputValue(), long)
  await snapshot(desktop, 'v11-电脑长标题')
  await desktop.locator('.dialogHead .deleteTask').click()
  await desktop.locator('.deletePrompt .danger').click()
  await saved(desktop)
  console.log('Testing long feedback and edits')
  await sync(p)
  await click(p.locator('.mobileDock'), '我的')
  await click(p, '反馈与进度')
  await click(dialog, '＋ 提反馈')
  const first = '把建议说完整，记录才有用。'
  const tail =
    '记灵感的时候，经常把想法和实际做法说在一起。希望先把想法完整保存下来，晚上再补充当时的背景、自己的判断以及准备尝试的下一步。这样隔一段时间复习时，还能想起当时是怎么做决定的。电脑整理完之后，也能保留在手机上第一次写下的原话，方便对照。'
  assert.ok((first + tail).length > 120)
  await dialog.locator('[name=title]').fill(first + tail)
  await dialog.locator('[name=description]').fill('附加信息')
  await click(dialog, '提交反馈')
  await dialog.getByText('#2　' + first, { exact: true }).waitFor()
  assert.equal(
    await dialog.locator('.issueBody').textContent(),
    tail + '\n\n附加信息',
  )
  const comment = dialog.locator('[name=comment]')
  await comment.fill('待补充的进度')
  await click(dialog, '编辑反馈')
  await dialog.locator('[name=title]').fill('移动端记录体验')
  await dialog.locator('[name=priority]').selectOption('high')
  p.once('dialog', (d) => d.dismiss())
  await close(p)
  assert.equal(
    await dialog.locator('[name=title]').inputValue(),
    '移动端记录体验',
  )
  await click(dialog, '保存修改')
  await dialog.getByText('#2　移动端记录体验', { exact: true }).waitFor()
  await dialog.getByText(/已编辑标题、优先级/).waitFor()
  assert.equal(await dialog.locator('.issueLog li').count(), 2)
  await noOverflow(p)
  assert.equal(await comment.inputValue(), '待补充的进度')
  await comment.fill('')
  await dialog.locator('.issueEdit').focus()
  await snapshot(p, 'v11-编辑反馈')
  console.log('Testing concurrent feedback edits on phone and desktop')
  await click(dialog, '编辑反馈')
  await dialog.locator('[name=title]').fill('保留手机上改过的标题')
  await desktop.bringToFront()
  await click(desktop, '反馈与进度')
  await modal.getByText('#2　移动端记录体验', { exact: true }).click()
  await click(modal, '编辑反馈')
  await modal.locator('[name=description]').fill('来自电脑的新说明')
  await click(modal, '保存修改')
  await modal.getByText('来自电脑的新说明', { exact: true }).waitFor()
  await close(desktop)
  await p.bringToFront()
  await click(dialog, '保存修改')
  await dialog.getByText(/其他设备已提交新记录/).waitFor()
  await click(dialog, '刷新')
  await dialog.getByText('来自电脑的新说明', { exact: true }).waitFor()
  assert(await dialog.getByRole('button', { name: '保存修改' }).isDisabled())
  await click(dialog, '已核对，保留我的输入')
  assert.equal(
    await dialog.locator('[name=title]').inputValue(),
    '保留手机上改过的标题',
  )
  assert.equal(
    await dialog.locator('[name=description]').inputValue(),
    '来自电脑的新说明',
  )
  await click(dialog, '保存修改')
  await dialog.getByText('#2　保留手机上改过的标题', { exact: true }).waitFor()
  assert.equal(await dialog.locator('.issueLog li').count(), 4)
  await close(p)
  await saved(p)
}
