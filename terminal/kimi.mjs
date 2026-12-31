import {
  existsSync,
  lstatSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { homedir } from 'node:os'

export function registerKimi(
  node,
  entry,
  home = process.env.KIMI_CODE_HOME || join(homedir(), '.kimi-code'),
) {
  const file = join(home, 'mcp.json')
  const existing = lstatSync(file, { throwIfNoEntry: false })
  if (existing && !existing.isFile()) throw Error('Unsupported Kimi config')
  const before = existing ? readFileSync(file, 'utf8') : null
  const config = before === null ? {} : JSON.parse(before)
  const object = (value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!object(config)) throw Error('Invalid Kimi config')
  if (!Object.hasOwn(config, 'mcpServers')) config.mcpServers = {}
  if (!object(config.mcpServers)) throw Error('Invalid Kimi servers')
  if (Object.hasOwn(config.mcpServers, 'shade'))
    return 'existing registration preserved'
  config.mcpServers.shade = { command: node, args: [entry], deferred: false }
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const tmp = file + '.' + randomUUID()
  writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  })
  try {
    if ((existsSync(file) ? readFileSync(file, 'utf8') : null) !== before)
      throw Error('Kimi config changed')
    renameSync(tmp, file)
  } finally {
    if (existsSync(tmp)) unlinkSync(tmp)
  }
  return 'registered'
}
if (import.meta.main) {
  try {
    console.log(registerKimi(process.argv[2], process.argv[3]))
  } catch {
    console.log('Kimi configuration unchanged. Check mcp.json.')
  }
}
