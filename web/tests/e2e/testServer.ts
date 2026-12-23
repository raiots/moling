import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { expect, type APIRequestContext } from '@playwright/test'

const address = '127.0.0.1:18174'
export const serverURL = 'http://' + address

export async function withServer<T>(request: APIRequestContext, data: string, run: () => Promise<T>, password = '') {
  const server = spawn('./bin/kb', [], {
    cwd: '..',
    env: { ...process.env, KB_ADMIN_PASSWORD: password, KB_ADMIN_PASSWORD_HASH: '', KB_DATA_DIR: data, KB_ADDR: address, KB_WEB_DIST_DIR: 'web/dist', KB_FIXTURES_DIR: 'fixtures' },
  })
  let stderr = ''
  server.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
  function checkRunning() {
    if (server.exitCode !== null || server.signalCode !== null) {
      throw new Error(`kb server exited early (${server.exitCode ?? server.signalCode})\n${stderr}`)
    }
  }
  try {
    await once(server, 'spawn')
    await expect.poll(async () => {
      checkRunning()
      const response = await request.get(serverURL + '/healthz', { timeout: 1000 }).catch(() => null)
      checkRunning()
      if (response?.status() !== 200 || !stderr.includes(serverURL)) return null
      return response.json()
    }).toMatchObject({ status: 'ok', mode: 'demo-local' })
    checkRunning()
    const result = await run()
    checkRunning()
    return result
  } finally {
    if (server.pid && server.exitCode === null && server.signalCode === null) {
      const exited = once(server, 'exit')
      server.kill()
      await exited
    }
  }
}
