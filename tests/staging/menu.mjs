import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
const home = mkdtempSync(join(tmpdir(), 'octra-menu-'))
const win = process.platform === 'win32'
const env = {
  ...process.env,
  SHADE_MENU_HOME: join(home, '.shade-swap'),
  OCTRA_HOME: home,
  SHADE_TEST_PORT: '48962',
}
if (win)
  env.SHADE_WSL_HOME = execFileSync(
    'wsl.exe',
    ['--exec', 'wslpath', '-u', home],
    { encoding: 'utf8' },
  ).trim()
const run = (...args) =>
  execFileSync(
    process.execPath,
    [args.length ? 'terminal/background.mjs' : 'terminal/install.mjs', ...args],
    {
      env,
      encoding: 'utf8',
    },
  )
let enabled = false
try {
  const existing = { model: 'my-model', url: 'http://127.0.0.1:11434/v1' }
  writeFileSync(
    join(home, 'config.json'),
    JSON.stringify({ local_model: existing }),
  )
  if (process.argv.includes('--install')) {
    execFileSync(
      win ? 'cmd.exe' : 'npm',
      win ? ['/d', '/c', 'npm run shade:install'] : ['run', 'shade:install'],
      { env, stdio: 'inherit' },
    )
  } else run()
  enabled = true
  const get = (name) => JSON.parse(readFileSync(join(home, name), 'utf8'))
  const a = get('agents/shade.json'),
    b = get('config.json').local_model
  assert.deepEqual(b, existing)
  async function send(url, model, content) {
    const res = await fetch(url + '/chat/completions', {
      signal: AbortSignal.timeout(35000),
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages: [{ role: 'user', content }] }),
    })
    assert.equal(res.status, 200)
    return (await res.json()).choices[0].message.content
  }
  assert.match(await send(a.url, 'shade', 'wallets'), /@shade start/)
  const welcome = await send(a.url, 'shade', 'start')
  assert.match(welcome, /providers/)
  assert.doesNotMatch(welcome, /@local|@shade shared/)
  assert.match(await send(a.url, 'shade', 'local'), /providers/)
  assert.match(await send(a.url, 'shade', 'help'), /providers/)
  assert.deepEqual(get('config.json').local_model, existing)
  const frames = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
    {
      id: 3,
      method: 'tools/call',
      params: { name: 'shade_progress', arguments: {} },
    },
  ]
  const output = execFileSync(process.execPath, ['terminal/mcp.mjs'], {
    env,
    encoding: 'utf8',
    input:
      frames.map((f) => JSON.stringify({ jsonrpc: '2.0', ...f })).join('\n') +
      '\n',
  })
  const replies = output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(replies[0].result.serverInfo.name, 'shade')
  assert.equal(replies[1].result.tools.length, 4)
  assert.match(replies[2].result.content[0].text, /No local routes/)
  console.log(
    'PASS isolated Octra registration, routing, local headless companion',
  )
} finally {
  if (enabled) {
    run('disable')
    await delay(4000)
  }
  rmSync(home, { recursive: true, force: true })
}
