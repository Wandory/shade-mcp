import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Use a disposable CI runner')
const cwd = mkdtempSync(join(tmpdir(), 'shade-package-'))
const env = {
  ...process.env,
  HOME: cwd,
  CODEX_HOME: join(cwd, 'codex'),
  OCTRA_HOME: join(cwd, 'octra'),
  npm_config_yes: 'true',
}
mkdirSync(env.CODEX_HOME)
mkdirSync(env.OCTRA_HOME)
const exec = (command, args, input) =>
  execFileSync(command, args, {
    cwd,
    env,
    input,
    encoding: 'utf8',
    timeout: 150000,
    stdio: ['pipe', 'pipe', 'inherit'],
  })
const shade = (cmd) => console.log(exec('npx', ['shade-mcp', cmd]))
try {
  shade('install')
  const config = () =>
    JSON.parse(exec('codex', ['mcp', 'get', 'shade', '--json'])).transport
  const server = config()
  assert.equal(server.type, 'stdio')
  assert.ok(existsSync(server.args[0]))
  const messages = [
    {
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'ci', version: '1' },
      },
    },
    { method: 'tools/list' },
    { method: 'tools/call', params: { name: 'shade_progress', arguments: {} } },
  ]
  const input =
    messages
      .map((m, id) => JSON.stringify({ jsonrpc: '2.0', id, ...m }))
      .join('\n') + '\n'
  const replies = exec(server.command, server.args, input)
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  assert.equal(replies[1].result.tools.length, 4)
  assert.match(replies[2].result.content[0].text, /No local routes/)
  console.log(
    'PASS npm package, Codex registration, four tools and empty status',
  )
  shade('install')
  assert.deepEqual(config(), server)
  console.log('PASS repeat installation')
} finally {
  shade('disable')
  await delay(3500)
  assert.equal(existsSync(join(cwd, '.shade-swap', 'octra-menu.json')), false)
}
