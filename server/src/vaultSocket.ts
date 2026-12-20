import { createServer, request, type IncomingMessage } from 'node:http'
import { fileRequest, type FileCall, type FileRequest } from './vaultFiles.ts'

async function json(stream: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw Error('Too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString()) as unknown
}

// IPC only. The bridge accepts no URL paths, account tokens or arbitrary writes.
// Its socket must be private to the Tickroom application service.
export function fileServer(call: FileCall) {
  const server = createServer(
    { requestTimeout: 10000, headersTimeout: 5000 },
    async (req, res) => {
      res.setHeader('content-type', 'application/json')
      if (
        req.method !== 'POST' ||
        req.url !== '/' ||
        req.headers['content-type'] !== 'application/json'
      ) {
        res.writeHead(400).end('{}')
        return
      }
      try {
        const parsed = fileRequest.safeParse(await json(req, 2 * 1024 * 1024))
        if (!parsed.success) {
          res.writeHead(422).end('{}')
          return
        }
        res.end(JSON.stringify(await call(parsed.data)))
      } catch {
        res.writeHead(404).end('{}')
      }
    },
  )
  server.setTimeout(15000, (socket) => socket.destroy())
  return server
}

export function socketFiles(socketPath: string): FileCall {
  return ((message: FileRequest) =>
    new Promise<unknown>((resolve, reject) => {
      const operation = request(
        {
          socketPath,
          method: 'POST',
          path: '/',
          agent: false,
          headers: { 'content-type': 'application/json' },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume()
            reject(Error('Unavailable'))
            return
          }
          json(res, 8 * 1024 * 1024).then(resolve, reject)
        },
      )
      operation.on('error', reject)
      operation.setTimeout(8000, () =>
        operation.destroy(Error('File service timeout')),
      )
      operation.end(JSON.stringify(message))
    })) as FileCall
}
