// Production bundle. Only loopback browser and an intercepted model response.
import { preview } from 'vite'
import { chromium, webkit } from 'playwright-core'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const output = process.env.TICKROOM_SCREENSHOTS
const server = await preview({
  preview: { host: '127.0.0.1', port: 0, open: false },
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
const data = {
  title: '问题与风险',
  summary: '先辨认事件发生的时间。',
  feedback: '说明影响后要确认跟进人。',
  branches: [
    {
      relation: '事实',
      point: '已发生的问题',
      example: '接口环境今天已失约。',
    },
    {
      relation: '不确定性',
      point: '未来的风险',
      example: '联调可能影响最终验收。',
    },
    {
      relation: '措施',
      point: '安排负责人',
      example: '今天核实环境恢复时间。',
    },
  ],
  recall: [
    { prompt: '测试数据已经丢失，应该记在哪里？', answer: '问题日志。' },
    { prompt: '验收材料可能晚到，应该记在哪里？', answer: '风险登记册。' },
  ],
}
const old = {
  version: 1,
  priority: 'pm',
  minutes: 15,
  log: [
    {
      title: '旧笔记',
      day: '2026-01-02',
      id: 'pm0',
      minutes: 5,
      elapsed: 40000,
      note: '保留的私人心得',
      choice: 2,
    },
  ],
  extras: [],
  marks: ['pm0'],
  drafts: {},
}
let browser
try {
  for (const engine of process.argv.includes('--webkit')
    ? [webkit]
    : [chromium]) {
    browser = await engine.launch({
      headless: true,
      executablePath:
        engine === chromium
          ? [
              process.env.CHROME,
              'C:/Program Files/Google/Chrome/Application/chrome.exe',
              '/usr/bin/chromium',
            ].find((p) => p && existsSync(p))
          : undefined,
    })
    const errors = []
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      timezoneId: 'Asia/Shanghai',
    })
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(engine === webkit ? 35000 : 10000)
    const requests = []
    await page.route('**/*', async (r) => {
      const url = r.request().url()
      if (url === origin + '/mock/chat/completions') {
        const payload = r.request().postDataJSON()
        requests.push(payload.messages)
        return r.fulfill({
          json: {
            choices: [
              {
                message: {
                  content: requests.length === 1 ? '{}' : JSON.stringify(data),
                },
              },
            ],
          },
        })
      }
      if (url.startsWith(origin + '/')) return r.continue()
      return r.abort()
    })
    await page.addInitScript(
      ({ origin }) => {
        if (location.origin === origin)
          localStorage.setItem(
            'tickroom.ai.settings.v2',
            JSON.stringify({
              mode: 'local',
              profiles: {
                local: { baseUrl: origin + '/mock', model: 'fixture' },
              },
            }),
          )
      },
      { origin },
    )
    const click = (n) =>
      page.getByRole('button', { name: n, exact: true }).first().click()
    const snapshot = async (name) => {
      await page.evaluate(() => document.fonts.ready)
      if (output)
        await page.screenshot({
          path: join(output, 'v18-' + name + '.png'),
          animations: 'disabled',
        })
      const bad = await page
        .locator(
          '.main>.scroll,.practicePage,.practiceMain,.exerciseOptions,.practiceSurface,.studyViewTabs,.practiceRail,.logicTree,.microNav',
        )
        .evaluateAll((nodes) =>
          nodes
            .filter((n) => n.scrollWidth > n.clientWidth + 2)
            .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
        )
      assert.deepEqual(bad, [], name + ' overflow ' + JSON.stringify(bad))
    }
    await page.goto(origin)
    await page.locator('.practiceLead').first().click()
    await page.locator('.exerciseOptions').waitFor()
    await snapshot('desktop')
    await page.setViewportSize({ width: 390, height: 844 })
    await snapshot('phone')
    await click('收藏这道题')
    await page
      .locator('.exerciseOptions button')
      .filter({ hasText: '尚未发生' })
      .click()
    await page.locator('.answerWhy').waitFor()
    await snapshot('answer')
    await click('逻辑图自测')
    await click('遮住要点自测')
    assert.equal(await page.locator('.logicLimb span').count(), 0)
    await page.locator('.logicLimb button').first().click()
    assert.equal(await page.locator('.logicLimb span').count(), 1)
    await click('逻辑图自测')
    await page.locator('.answerNote summary').click()
    await page.locator('.answerNote textarea').fill('绝对不应出现在 AI 输入')
    await click('保存心得')
    await click('让 AI 讲透')
    assert.equal(requests.length, 0)
    await click('请 AI 讲这道题')
    await page.locator('.coachBox [role=alert]').waitFor()
    await click('请 AI 讲这道题')
    await page.locator('.coachResult .logicTree').waitFor()
    assert.equal(requests.length, 2)
    assert.ok(!JSON.stringify(requests).includes('绝对不应出现在'))
    await page.setViewportSize({ width: 320, height: 720 })
    await snapshot('coach-narrow')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.locator('.coachResult').first().scrollIntoViewIfNeeded()
    await snapshot('coach')
    await page.locator('.coachResult label').last().click()
    await click('保留讲解并加入 1 道题')
    await click('现在试一题')
    await page.locator('.practiceOpen textarea').fill('问题日志')
    await click('看参考答案并自评')
    await click('记得')
    await click('今天就到这')
    await page.reload()
    await page.locator('.practiceLead.learned').first().click()
    await page.locator('.practiceFinish').waitFor()
    await click('练习偏好')
    await page.locator('.microTrack button').nth(1).click()
    await page.locator('.microImport summary').click()
    await page
      .locator('.microImport input[type=file]')
      .setInputFiles({
        name: 'study.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(old)),
      })
    await click('确认导入')
    await click('保存并开始')
    await page.getByText(/雅思 · 阅读/).waitFor()
    await click('练习偏好')
    await page.locator('.microTrack button').nth(2).click()
    await click('保存并开始')
    await page.getByText(/雅思 · 阅读/).waitFor()
    await page.getByText(/Evening classes begin/).waitFor()
    await page
      .locator('.microNav button')
      .filter({ hasText: '学习足迹' })
      .click()
    await page.getByText(/旧版小步学习/).click()
    await page.getByText(/保留的私人心得/).waitFor()
    await click('AI 提炼材料')
    await page.getByLabel('学习材料', { exact: true }).fill('只发送此段')
    await click('生成总结和逻辑图')
    await page.locator('.coachResult').waitFor()
    assert.equal(requests.length, 3)
    assert.equal(JSON.parse(requests[2][1].content).材料, '只发送此段')
    await click('另存为内置笔记')
    await page.locator('.pad textarea').first().waitFor()
    assert.equal(errors.length, 0, errors.join(' / '))
    console.log(
      engine.name(),
      'passed question, recall, privacy, AI retry, custom card, history, import, A/G tracks and note export',
    )
    await browser.close()
  }
} finally {
  await browser?.close()
  await new Promise((done) => server.httpServer.close(done))
}
