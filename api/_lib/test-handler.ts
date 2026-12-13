import { createServer } from 'node:http'
import { afterAll, beforeAll } from 'vitest'
import type { ApiRequest, ApiResponse } from './types.js'

// Exercise actual streamed requests, download headers, and error responses
// through a loopback server with the same adapters as the Vite middleware.
export function testHandler(handler: (req: ApiRequest, res: ApiResponse) => Promise<unknown>, route: string) {
  let url: string
  const server = createServer((req, res) => {
    const wrapped = res as ApiResponse
    wrapped.status = (code: number) => {
      wrapped.statusCode = code
      return wrapped
    }
    wrapped.json = (body) => wrapped.end(JSON.stringify(body))
    void handler(req, wrapped).catch((error) => res.destroy(error))
  })
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw new Error('Server failed to start')
    url = `http://127.0.0.1:${addr.port}/api/${route}`
  })
  afterAll(() => {
    server.close()
  })
  return (init?: RequestInit, query = '') => fetch(url + query, init)
}
