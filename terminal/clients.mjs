import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const clients = ['codex', 'kimi', 'agy']
export function runClient(command, args) {
  const wsl = process.platform === 'win32'
  const result = spawnSync(
    wsl ? 'wsl.exe' : command,
    wsl
      ? ['--exec', 'bash', '-lc', 'exec "$@"', 'shade', command, ...args]
      : args,
    {
      encoding: 'utf8',
      timeout: 20000,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  )
  return result.status === 0 ? result.stdout.trim() : null
}

// Probe before writing. Never replace a user's existing MCP definition.
export function registerClient(id, node, entry, run = runClient) {
  if (!clients.includes(id)) throw Error('Unsupported client')
  if (!run('which', [id])) {
    if (
      id === 'agy' &&
      process.platform === 'win32' &&
      run === runClient &&
      run('which', ['agy.exe'])
    ) {
      const result = registerClient(id, process.execPath, entry, (cmd, args) =>
        run(
          cmd === 'agy' ? 'agy.exe' : cmd,
          cmd === 'which' ? ['agy.exe'] : args,
        ),
      )
      return result + ' (Windows). Octra in WSL requires agy on its PATH.'
    }
    return 'not found'
  }
  if (id === 'kimi' && /^v?2[.]/.test(run(id, ['--version']) || '')) {
    const helper = asClientPath(
      fileURLToPath(new URL('./kimi.mjs', import.meta.url)),
    )
    return (
      run('node', [helper, node, entry]) || 'could not update Kimi Code config'
    )
  }
  const list = run(id, ['mcp', 'list', ...(id === 'codex' ? ['--json'] : [])])
  if (list === null) return 'could not inspect configuration'
  if (id === 'codex') {
    let servers
    try {
      servers = JSON.parse(list)
    } catch {
      return 'unknown configuration format'
    }
    if (!Array.isArray(servers)) return 'unknown configuration format'
    if (servers.some((s) => s?.name === 'shade'))
      return 'existing registration preserved'
  } else if (/(^|[^\w-])shade([^\w-]|$)/im.test(list))
    return 'existing registration preserved'
  if (run(id, ['mcp', 'add', 'shade', '--', node, entry]) === null)
    return 'registration failed'
  return 'registered'
}

export function asClientPath(path, run = runClient) {
  if (process.platform !== 'win32') return path
  const result = run('wslpath', ['-u', path])
  if (!result?.startsWith('/'))
    throw Error('Check WSL and its Windows drive mounts.')
  return result
}

export function allowDraft(node, entry) {
  const helper = asClientPath(
    fileURLToPath(new URL('./codex-setup.py', import.meta.url)),
  )
  return runClient('python3', [helper, '--new-client', node, entry]) !== null
}
