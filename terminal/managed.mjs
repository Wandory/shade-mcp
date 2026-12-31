// Installed in ~/.shade-swap/npm. Keep the MCP command stable across upgrades.
import { readFileSync, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
const { version, env } = JSON.parse(
  readFileSync(new URL('./runtime.json', import.meta.url), 'utf8'),
)
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Bad Shade runtime version')
Object.assign(process.env, env)
const dir = new URL('./' + version + '/terminal/', import.meta.url)
const { listening } = await import(new URL('listener.mjs', dir))
if (
  existsSync(new URL('../octra-menu.json', import.meta.url)) &&
  !(await listening())
) {
  const worker = spawn(
    process.execPath,
    [fileURLToPath(new URL('background.mjs', dir)), 'serve'],
    {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      cwd: fileURLToPath(dir),
    },
  )
  worker.unref()
  for (let i = 0; i < 80 && !(await listening()); i++) await delay(100)
}
const { stdio } = await import(new URL('mcp.mjs', dir))
await stdio()
