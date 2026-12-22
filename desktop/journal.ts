import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { dateKey } from '../src/domain/dates.ts'
import { scanQuery, type ScanResult } from '../src/domain/workCapture.ts'

let running = false
export async function readToday(home: string, input: unknown) {
  const query = scanQuery.parse(input)
  if (query.day !== dateKey()) throw Error('日期已变化，请重新打开工作记录。')
  if (running) throw Error('正在整理，请稍候。')
  running = true
  try {
    return await new Promise<ScanResult>((resolve, reject) => {
      const thread = new Worker(join(__dirname, 'journal-worker.cjs'), {
        workerData: { home, query },
        resourceLimits: { maxOldGenerationSizeMb: 200 },
      })
      const timer = setTimeout(() => {
        reject(Error('读取超时，请减少来源再试。'))
        void thread.terminate()
      }, 45000)
      thread.once('message', (value: ScanResult) => {
        clearTimeout(timer)
        resolve(value)
      })
      thread.once('error', () => {
        clearTimeout(timer)
        reject(Error('无法读取会话记录，请检查本机应用版本。'))
      })
      thread.once('exit', () => {
        clearTimeout(timer)
        reject(Error('读取中断，请重新尝试。'))
      })
    })
  } finally {
    running = false
  }
}
