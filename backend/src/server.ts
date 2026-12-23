import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, type AppOptions } from './app.ts'

export const app = createApp()
export { createApp }

export type { AppOptions }

export function startServer(
  port = Number(process.env.PORT ?? 3001),
  host = process.env.HOST ?? '127.0.0.1',
) {
  const server = app.listen(port, host, () => {
    console.log(`Smart Shopping List API listening on http://${host}:${port}`)
  })

  return server
}

const isDirectRun =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  startServer()
}