// Use a production bundle with isolated browser storage and no external requests.
import { preview } from 'vite'
import { chromium, webkit } from 'playwright-core'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
export async function checkBrowser(data, test, model = () => ({})) {
  const server = await preview({
    preview: { host: '127.0.0.1', port: 0, open: false },
  })
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  const engine = process.argv.includes('--webkit') ? webkit : chromium
  let browser, page
  const output = process.env.TICKROOM_SCREENSHOTS
  try {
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
    const errors = [],
      requests = []
    page = await browser.newPage({
      viewport: { width: 1440, height: 940 },
      timezoneId: 'Asia/Shanghai',
    })
    page.setDefaultTimeout(engine === webkit ? 30000 : 10000)
    page.on('pageerror', (err) => errors.push(err.message))
    await page.route('**/*', (r) => {
      const url = r.request().url()
      if (url === origin + '/mock/chat/completions') {
        const { messages } = r.request().postDataJSON()
        requests.push(messages)
        return r.fulfill({
          json: {
            choices: [
              {
                message: {
                  content: JSON.stringify(model(messages, requests.length)),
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
      ({ origin, data }) => {
        if (location.origin !== origin) return
        if (!localStorage.getItem('tickroom.workspace.v1'))
          localStorage.setItem(
            'tickroom.workspace.v1',
            JSON.stringify({ state: { data }, version: 1 }),
          )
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
      { origin, data },
    )
    const read = () =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tickroom.workspace.v1')).state.data,
      )
    const click = (name, context = page) =>
      context.getByRole('button', { name, exact: true }).first().click()
    const nav = (name) => click(name, page.locator('.sidebar'))
    const snap = async (name) => {
      await page.evaluate(() => document.fonts.ready)
      if (output)
        await page.screenshot({
          path: join(output, name + '.png'),
          animations: 'disabled',
        })
      const tooWide = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            'dialog[open],.dialogBody,.drawer,.main>.scroll',
          ),
        ]
          .filter((x) => x.scrollWidth > x.clientWidth + 2)
          .map((e) => e.className + ' ' + (e.scrollWidth - e.clientWidth)),
      )
      assert.deepEqual(tooWide, [], name + ' overflow ' + tooWide.join(', '))
    }
    await page.goto(origin)
    await page.locator('.app.studio').waitFor()
    await test({ page, read, click, nav, snap, requests, origin })
    assert.deepEqual(errors, [])
    console.log('Passed', engine.name(), process.argv[1].split(/[\\/]/).at(-1))
  } catch (err) {
    if (page && !page.isClosed())
      console.error(
        (
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-600),
      )
    throw err
  } finally {
    await browser?.close()
    await new Promise((done) => server.httpServer.close(done))
  }
}
