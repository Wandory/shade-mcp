#!/usr/bin/env node
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'
import {
  asClientPath,
  clients,
  registerClient,
  allowDraft,
  runClient,
} from './clients.mjs'
import { chooseHandoffs } from './choice.mjs'
import { listening } from './listener.mjs'

const source = fileURLToPath(new URL('../', import.meta.url))
const meta = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
const base = process.env.SHADE_MENU_HOME || join(homedir(), '.shade-swap')
const home = join(base, 'npm')
const runtime = join(home, meta.version)
const entry = join(home, 'shade-server.mjs')
const config = join(home, 'runtime.json')
const menu = join(base, 'octra-menu.json')
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const run = (dir, ...args) =>
  execFileSync(
    process.execPath,
    [join(dir, 'terminal/background.mjs'), ...args],
    { cwd: dir, stdio: 'inherit' },
  )
async function install() {
  const active = await listening()
  const previous = existsSync(config) && read(config)
  if (
    active &&
    (!previous || previous.version !== meta.version || !existsSync(menu))
  )
    throw Error(
      'A different adapter is running. Finish all routes, disable it from its original installation, then retry.',
    )
  if (!existsSync(join(source, '.build/runtime-lock.json')))
    throw Error('Use the published package or run npm pack first.')
  const { paths } = await import('./run.mjs')
  if (!paths.some((p) => p && existsSync(p)))
    throw Error('Install Chrome or Chromium, or set CHROME to its executable.')
  const { cli } = await import('./octra.mjs')
  const [bin, ...args] = cli()
  try {
    execFileSync(bin, [...args, 'agent', 'ls'], {
      stdio: 'ignore',
      timeout: 30000,
    })
  } catch {
    throw Error(
      'Octra CLI unavailable. Check octra on PATH and Node 24.9+ (in WSL on Windows).',
    )
  }
  mkdirSync(home, { recursive: true, mode: 0o700 })
  if (!existsSync(runtime)) {
    const temp = mkdtempSync(join(home, 'setup-'))
    for (const name of [...meta.files, 'package.json'])
      cpSync(join(source, name), join(temp, name), { recursive: true })
    copyFileSync(
      join(temp, '.build/runtime-lock.json'),
      join(temp, 'package-lock.json'),
    )
    const npm = process.env.npm_execpath
    const flags = [
      'ci',
      '--omit=dev',
      '--ignore-scripts',
      '--no-fund',
      '--no-audit',
    ]
    if (npm)
      execFileSync(process.execPath, [npm, ...flags], {
        cwd: temp,
        stdio: 'inherit',
      })
    else execFileSync('npm', flags, { cwd: temp, stdio: 'inherit' })
    renameSync(temp, runtime)
  }
  if (!active) {
    let flags = []
    if (process.stdin.isTTY) {
      const { connect } = await import('./octra.mjs')
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      })
      try {
        flags = await chooseHandoffs((q) => rl.question(q), connect)
      } finally {
        rl.close()
      }
      if (!flags)
        console.warn(
          'Handoffs skipped. Unlock Octra before enabling paid replies.',
        )
    }
    run(runtime, ...(flags || []))
  } else
    console.log(
      'Already running. Existing session and Handoff limits preserved.',
    )
  const settings = { version: meta.version, env: {} }
  for (const key of [
    'OCTRA_CLI',
    'OCTRA_HOME',
    'SHADE_WSL_HOME',
    'CHROME',
    'SHADE_MENU_HOME',
    'SHADE_TEST_PORT',
  ])
    if (process.env[key]) settings.env[key] = process.env[key]
  writeFileSync(config + '.new', JSON.stringify(settings), { mode: 0o600 })
  renameSync(config + '.new', config)
  copyFileSync(join(runtime, 'terminal/managed.mjs'), entry + '.new')
  renameSync(entry + '.new', entry)
  const node = asClientPath(process.execPath)
  console.log(
    'Registered clients can read wallet data and queue proposals. Approve payments only in Octra.',
  )
  for (const id of clients) {
    const status = registerClient(id, node, entry)
    console.log(id + ' - ' + status)
    if (id === 'codex' && status === 'registered' && process.stdin.isTTY) {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      })
      try {
        const yes = await rl.question(
          'Allow Codex to queue Shade drafts without an extra tool prompt in this profile? Octra payment approval is still required. [y/N] ',
        )
        if (/^y(es)?$/i.test(yes.trim()) && !allowDraft(node, entry))
          console.warn(
            'Codex policy unchanged. Check Python 3.11+ and your config.',
          )
      } finally {
        rl.close()
      }
    }
  }
  console.log(
    'Claude in Octra uses optional Handoffs. For direct commands use @shade start.',
  )
  console.log(
    'Restart Octra. Ask a registered agent to quote a swap through Shade Swap. Client permissions may apply.',
  )
}
try {
  const cmd = process.argv[2]
  if (cmd === 'install') await install()
  else if (cmd === 'disable' && existsSync(config)) {
    const settings = read(config)
    Object.assign(process.env, settings.env)
    run(join(home, settings.version), 'disable')
  } else console.log('Usage: npx shade-mcp install | disable')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
