import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { app, startServer } from './src/server.ts'
import { createApp } from './src/app.ts'

export { app, createApp, startServer }

const isDirectRun =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  startServer()
}