import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { cli, connect } from './octra.mjs'
import { companion } from './run.mjs'
import { shadeServer } from '../shade-agent.mjs'

const [cmd, ...args] = cli()
const flags = process.argv.slice(2)
const mode = flags[0] || 'private'
if (flags.length > 1 || !['shared', 'private'].includes(mode)) {
  const result = spawnSync(cmd, [...args, ...flags], { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exit(result.status ?? 1)
}
const wsl = cmd === 'wsl.exe'
const unix = (bin, ...params) =>
  wsl ? [cmd, '--exec', bin, ...params] : [bin, ...params]
const file = (name) => {
  const path = fileURLToPath(new URL(name, import.meta.url))
  return wsl
    ? execFileSync(cmd, ['--exec', 'wslpath', '-u', path], {
        encoding: 'utf8',
      }).trim()
    : path
}
const id = 'shade-' + randomBytes(10).toString('hex')
const tmux = (...params) => unix('tmux', '-L', id, ...params)
const overlay = mode === 'private' ? file('overlay.py') : null
let busy = false
async function popup(text, kind) {
  if (busy) return ''
  busy = true
  try {
    const [bin, ...params] = unix('python3', overlay, id)
    const child = spawn(bin, params, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let result = ''
    child.stdout.on('data', (chunk) => {
      result += chunk
    })
    child.stdin.on('error', () => {})
    child.stdin.end(JSON.stringify({ text, input: !!kind }))
    const [code] = await once(child, 'close')
    return code === 0 ? JSON.parse(result) : ''
  } catch {
    return ''
  } finally {
    busy = false
  }
}
if (mode === 'private') {
  for (const bin of ['tmux', 'python3']) {
    const [tool, ...params] = unix(bin, bin === 'tmux' ? '-V' : '--version')
    if (spawnSync(tool, params, { stdio: 'ignore' }).status !== 0)
      throw Error('Private mode needs tmux and Python 3 on Linux or WSL.')
  }
}
const mcp = await connect()
let local, server
try {
  local = await companion({
    call: mcp.call,
    profile: join(homedir(), '.shade-swap', 'terminal'),
    headless: true,
    mode,
    popup: overlay ? popup : null,
  })
  server = shadeServer(undefined, local.terminal)
  server.listen(47892, '127.0.0.1')
  await once(server, 'listening')
  const [bin, ...params] = overlay
    ? tmux(
        '-f',
        file('shade.tmux.conf'),
        'new-session',
        '-s',
        'shade',
        ...(wsl ? args.slice(1) : [cmd, ...args]),
      )
    : [cmd, ...args]
  const child = spawn(bin, params, { stdio: 'inherit' })
  const [status] = await once(child, 'exit')
  process.exitCode = status ?? 1
} finally {
  if (overlay) {
    const [bin, ...params] = tmux('kill-server')
    spawnSync(bin, params, { stdio: 'ignore' })
  }
  server?.close()
  await local?.context.close()
  mcp.stop()
}
