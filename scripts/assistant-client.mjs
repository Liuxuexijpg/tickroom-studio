// End-to-end stdio test client. Connect only to a copy placed in a disposable test profile.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { join } from 'node:path'

export function testAssistant(profile, client) {
  const child = spawn(
    process.execPath,
    [join(profile, 'tickroom-bridge.cjs'), client],
    { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true },
  )
  const lines = createInterface({ input: child.stdout })
  let count = 0
  const pending = new Map()
  lines.on('line', (text) => {
    const frame = JSON.parse(text)
    const fn = pending.get(frame.id)
    if (!fn) return
    pending.delete(frame.id)
    fn(frame)
  })
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++count
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Error('No response for ' + method))
      }, 13000)
      pending.set(id, (value) => {
        clearTimeout(timer)
        resolve(value)
      })
      child.stdin.write(
        JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n',
      )
    })
  async function call(name, args = {}, fail = false) {
    const { result, error } = await request('tools/call', {
      name,
      arguments: args,
    })
    assert.ok(!error, error?.message || 'invalid reply')
    assert.equal(
      result.isError,
      fail,
      result.isError ? result.content[0].text : 'Unexpected tool success',
    )
    return fail ? result.content[0].text : JSON.parse(result.content[0].text)
  }
  return {
    request,
    call,
    async init() {
      const { result } = await request('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      })
      assert.equal(result.serverInfo.name, 'tickroom')
      child.stdin.write(
        '{"jsonrpc":"2.0","method":"notifications/initialized"}\n',
      )
      const list = await request('tools/list', {})
      assert.equal(list.result.tools.length, 13)
      for (const t of list.result.tools)
        assert.equal(t.inputSchema.additionalProperties, false)
    },
    close() {
      child.stdin.end()
      lines.close()
      child.kill()
    },
  }
}
