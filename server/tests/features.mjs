import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

export async function features({
  desktop: p,
  android: mobile,
  origin,
  browser,
  snapshot,
  issues,
  devices,
}) {
  const saved = async (page) =>
    page.locator('.cloudBadge.ready,.demoBar').first().waitFor()
  const click = (page, name) =>
    page.getByRole('button', { name, exact: true }).first().click()
  const nav = async (name) =>
    p.locator('.sidebar').getByRole('button', { name, exact: true }).click()
  const modal = p.locator('dialog.modal[open]')
  const close = async () => p.getByLabel('关闭弹窗', { exact: true }).click()
  const submit = async () => {
    await modal.locator('button[type=submit]').last().click()
    await modal.waitFor({ state: 'hidden' })
    await saved(p)
  }
  const report = async (name) => {
    console.log('Testing ' + name)
    await p.bringToFront()
  }
  await report('A1 project, handoff and return')
  await nav('项目管理')
  await p.locator('.exampleEntry').click()
  await nav('工作室')
  const brief = p.locator('.projectBrief').first()
  await brief.getByText(/联调复验.*还有 5 天/).waitFor()
  await brief.locator('summary').click()
  for (const text of ['62%', '3/7', '4/10'])
    await brief.getByText(text, { exact: true }).waitFor()
  await snapshot(p, 'a1-工作室')
  await brief.locator('.briefNext').click()
  await modal.locator('select[name=status]').selectOption('done')
  await submit()
  await brief.getByText('4/7', { exact: true }).waitFor()
  // The two remaining integration steps are already held by prerequisites.
  for (let round = 0; round < 2; round++) {
    await brief.getByText('查看 3 项等待', { exact: true }).waitFor()
    await brief.locator('.briefNext').click()
    assert.equal(await modal.locator('.waitQueue article').count(), 3)
    assert.equal(
      await modal
        .locator('.waitQueue article')
        .filter({ hasText: '等待前置任务' })
        .count(),
      2,
    )
    await modal
      .locator('.waitQueue article')
      .filter({ hasText: '等 ERP' })
      .locator('.waitOpen')
      .click()
    if (!round) {
      await click(modal, '暂不提醒')
      await submit()
    }
  }
  const due = await modal.locator('input[name=due]').inputValue()
  await click(modal, '今天')
  await submit()
  await brief
    .locator('.briefNext')
    .getByText(/跟进/)
    .or(brief.locator('.briefNext').filter({ hasText: /ERP/ }))
    .first()
    .waitFor()
  await nav('总日程')
  await p.locator('.agendaRow').filter({ hasText: '等 ERP' }).first().click()
  assert.equal(await modal.locator('input[name=due]').inputValue(), due)
  await close()
  await nav('任务清单')
  await p
    .locator('.portfolioFilters button')
    .filter({ hasText: '等待中' })
    .click()
  await snapshot(p, 'a1-等待')
  const one = p.locator('.inboxRow').filter({ hasText: '等 ERP' })
  await one.locator('.received').click()
  // Receiving materials resumes work. Only completion unlocks the next task.
  assert.equal(await p.locator('.inboxRow').count(), 3)
  assert.equal(
    await p.locator('.inboxRow').filter({ hasText: '等待前置任务' }).count(),
    3,
  )
  await nav('项目管理')
  await p.locator('.portfolioName').click()
  await click(p, '复盘与简历素材')
  await snapshot(p, 'a1-项目复盘')
  await click(modal, '简历预览')
  assert.match(
    await modal.locator('.resumePreview').inputValue(),
    /接口开发工程师/,
  )
  await snapshot(p, 'a1-简历')
  await close()
  await p.getByLabel('关闭详情').click()
  await p.locator('.demoBar button').click()
  await report('personal insights, review, backup and experience')
  await nav('知识库')
  await click(p.locator('.libraryTabs'), '灵感库')
  await p.getByText('＋ 随手记', { exact: true }).first().click()
  await modal
    .locator('[name=insightText]')
    .fill('回想示例：保存操作应该在首屏可见')
  await click(modal, '产品参考')
  await modal.getByLabel('标签', { exact: true }).fill('示例，原型')
  await modal.getByLabel('复习时问自己').fill('什么操作应容易找到？')
  await modal.locator('[name=reviewOn]').fill('2025-01-01')
  await modal.locator('input[type=file]').setInputFiles({
    name: 'sample.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await modal.locator('img').waitFor()
  await submit()
  await p.reload()
  await saved(p)
  await p
    .locator('.recallNudge')
    .getByText(/复习 1/)
    .click()
  await modal.getByText('什么操作应容易找到？').waitFor()
  await modal.locator('textarea').fill('下一次测试首屏可见性。')
  await click(modal, '3 天后')
  await snapshot(p, 'a1-复习')
  await submit()
  await nav('知识库')
  await click(p.locator('.libraryTabs'), '灵感库')
  await p.getByText(/复习 1 次/).waitFor()
  await click(p, '转任务')
  await submit()
  await p.locator('.ideaLinks button').first().waitFor()
  await nav('项目管理')
  await p.locator('.portfolioActions').getByText('新建项目').first().click()
  await modal.locator('[name=name]').fill('门店库存协同平台')
  await modal.locator('.careerIntro summary').click()
  await modal.locator('[name=experience-role]').fill('架构工程师')
  await modal.locator('[name=experience-amount]').fill('仅限本人金额')
  await submit()
  await click(p, '复盘与简历素材')
  await modal.locator('[name=experience-outcome]').fill('已交付测试报告')
  await click(modal, '简历预览')
  const resume = await modal.locator('.resumePreview').inputValue()
  assert.match(resume, /架构工程师/)
  assert.doesNotMatch(resume, /仅限本人金额|门店库存协同平台/)
  await submit()
  await p.getByLabel('关闭详情').click()
  await report('waiting dates sync across desktop and mobile')
  await nav('任务清单')
  await p
    .locator('.inboxRow')
    .filter({ hasText: '领取资料' })
    .locator('.inboxTitle')
    .click()
  const originalDue = await modal.locator('input[name=due]').inputValue()
  await modal.locator('select[name=status]').selectOption('waiting')
  await modal.locator('[name=waitContact]').fill('档案室')
  await modal.locator('[name=waitMaterial]').fill('确认取件时间')
  await click(modal, '明天')
  const nextDate = await modal.locator('[name=followUp]').inputValue()
  assert.notEqual(originalDue, nextDate)
  await submit()
  await mobile.bringToFront()
  await mobile.reload()
  await saved(mobile)
  await mobile
    .locator('.agendaRow')
    .filter({ hasText: '领取资料' })
    .first()
    .locator('.agendaDue')
    .click()
  assert.equal(
    await mobile.locator('input[name=due]').inputValue(),
    originalDue,
  )
  assert.equal(
    await mobile.locator('input[name=followUp]').inputValue(),
    nextDate,
  )
  assert.equal(
    await mobile.locator('input[name=waitContact]').inputValue(),
    '档案室',
  )
  assert(!(await mobile.locator('.deleteTask:focus').count()))
  await mobile.locator('[name=waitContact]').scrollIntoViewIfNeeded()
  await mobile.locator('[name=followUp]').scrollIntoViewIfNeeded()
  await snapshot(mobile, 'a1-手机跟进')
  await mobile.getByLabel('关闭弹窗', { exact: true }).click()
  await report('feedback in two browsers')
  await click(p, '反馈与进度')
  await modal.getByText('＋ 提反馈', { exact: true }).click()
  await modal.locator('[name=title]').fill('建议标出今天要跟进的任务')
  await click(modal, '提交反馈')
  await modal.locator('.issueLog').waitFor()
  await modal.locator('select').selectOption('verify')
  await modal.locator('textarea').fill('请验收')
  await click(modal, '记录进度')
  await modal.locator('.issueLog').getByText('请验收').waitFor()
  await snapshot(p, 'a1-反馈')
  await close()
  await mobile.bringToFront()
  await mobile.reload()
  await saved(mobile)
  await snapshot(mobile, 'a1-手机首页')
  await mobile.locator('.mobileDock').getByText('我的', { exact: true }).click()
  await click(mobile, '反馈与进度')
  await mobile.getByText('#1　建议标出今天要跟进的任务').click()
  await snapshot(mobile, 'a1-手机反馈')
  await click(mobile, '确认解决并关闭')
  await mobile.getByText('重新打开', { exact: true }).waitFor()
  await mobile.getByLabel('关闭弹窗', { exact: true }).click()
  await report('household invitation and shared calendar')
  await nav('家庭空间')
  await p.locator('[name=alias]').fill('甲')
  await click(p, '开启家庭空间')
  await click(p, '家庭成员')
  await click(p, '生成一次性邀请码')
  const code = await p.getByLabel('新邀请码').inputValue()
  const other = await browser.newPage({
    ...devices['Pixel 7'],
    deviceScaleFactor: 1,
    timezoneId: 'Asia/Shanghai',
  })
  other.setDefaultTimeout(8000)
  other.on('pageerror', (e) => issues.push(e.message))
  await other.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(origin + '/')
      ? r.continue()
      : r.abort(),
  )
  await other.goto(origin + '/')
  await click(other, '使用家庭邀请码注册')
  await other.locator('[name=joinCode]').fill(code)
  await other.locator('[name=alias]').fill('乙')
  await other.locator('[name=username]').fill('member')
  const password = randomUUID()
  for (const box of await other.locator('[autocomplete=new-password]').all())
    await box.fill(password)
  await other.locator('.cloudLogin button[type=submit]').click()
  await saved(other)
  assert.equal(await other.locator('.agendaRow').count(), 0)
  await other.locator('.mobileDock').getByText('我的', { exact: true }).click()
  await click(other, '家庭空间')
  await other.getByText('任务分工').waitFor()
  await p.bringToFront()
  await click(p, '刷新')
  await p.locator('.familyMember').filter({ hasText: '乙' }).waitFor()
  await p.getByText('＋ 共享事项', { exact: true }).first().click()
  await p.locator('[name=familyTitle]').fill('周末打扫')
  await p.locator('[name=assignee]').selectOption({ label: '乙' })
  await p.locator('[name=familyRepeat]').selectOption('weekly')
  await click(p, '保存到家庭')
  await p.getByText('周末打扫').waitFor()
  await click(p, '共享日历')
  await snapshot(p, 'a1-家庭日历')
  await other.bringToFront()
  await click(other, '刷新')
  await other.getByText('周末打扫').waitFor()
  await click(other, '共享日历')
  await snapshot(other, 'a1-手机家庭日历')
  await other.getByLabel('完成共享事项 周末打扫').click()
  await other
    .locator('.familyRows article')
    .getByText(/已完成/)
    .waitFor()
  assert.equal(
    await other.getByLabel('完成共享事项 周末打扫').isChecked(),
    true,
  )
  await click(other, '任务分工')
  await other.getByText('周末打扫').waitFor()
  assert.equal(await other.locator('.familyRows article').count(), 1)
  await other.close()
  await p.bringToFront()
  await saved(p)
  console.log('A1 and family feature checks passed')
}
