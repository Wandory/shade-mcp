import {
  options,
  publishInstructions,
  worker as handoffWorker,
  executeTask,
} from './handoffs.mjs'
import { execFileSync, fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { cli, connect } from './octra.mjs'
import { companion } from './run.mjs'
import { shadeServer, service } from '../shade-agent.mjs'
import { sharedSession } from './modes.mjs'

const root = process.env.SHADE_MENU_HOME || join(homedir(), '.shade-swap')
const file = join(root, 'octra-menu.json')
const base = (port) => 'http://127.0.0.1:' + port
const port = process.env.SHADE_MENU_HOME && process.env.SHADE_TEST_PORT ? Number(process.env.SHADE_TEST_PORT) : 47902
const shared = base(port),
  local = base(47903)
const legacy = base(47892) + '/v1'
const config = () => {
  const [bin, ...args] = cli()
  return (...flags) =>
    JSON.parse(
      execFileSync(bin, [...args, ...flags], {
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    )
}
function read() {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (!/^\/[0-9a-f]{48}\/v1$/.test(data.path))
      throw Error('Invalid Shade configuration')
    return data
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

function owned(slot, path) {
  return (
    !!path &&
    slot.local_model?.url === local + path &&
    slot.local_model.model === 'shade-local' &&
    !slot.local_model.token_secret
  )
}
async function serve({ handoffs, ...state }) {
  let mcp, browser
  const channel = sharedSession({
    open: async () => {
      mcp ??= await connect()
      browser = await companion({
        call: mcp.call,
        profile: join(root, 'terminal'),
        headless: true,
        mode: 'shared',
      })
      return browser.terminal
    },
  })
  const server = shadeServer(undefined, { ...channel, basePath: state.path })
  let queue, timer, bridge
  function poll() {
    queue = handoffWorker({
      ...handoffs,
      call: async (name, args) => {
        bridge ??= await connect({ handoffs: true })
        return bridge.call(name, args)
      },
      execute: (spec, valid) =>
        executeTask(spec, channel, service, undefined, valid),
    })
    async function run() {
      let wait = 5000
      try {
        await queue.tick()
      } catch {
        bridge?.stop()
        bridge = null
        wait = 15000
      }
      if (queue.valid()) timer = setTimeout(run, wait)
      else bridge?.stop()
    }
    void run()
  }
  async function stop() {
    queue?.stop()
    clearTimeout(timer)
    bridge?.stop()
    server.close()
    await browser?.context.close()
    mcp?.stop()
  }
  // Removing the local registration retires this worker without killing an unrelated PID.
  const watcher = setInterval(() => {
    if (!process.connected && read()?.path !== state.path) {
      clearInterval(watcher)
      void stop()
    }
  }, 3000)
  watcher.unref()
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  try {
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
    process.send?.('ready')
    if (handoffs)
      process.once('message', (msg) => {
        if (msg === 'enable-handoffs') poll()
      })
  } catch (e) {
    await stop()
    throw e
  }
}

async function enable() {
  const handoffs = options(process.argv)
  const pin = process.argv.includes('--pin-shade')
  if (pin && !handoffs)
    throw Error('Specify --handoffs with the expected circle and owner.')
  const run = config()
  const old = read()
  const agent = run('agent', 'ls').agents.find(
    (a) => a.id === 'shade',
  )?.manifest
  if (
    agent &&
    (agent.type !== 'openai' ||
      agent.default_model !== 'shade' ||
      ![legacy, old && shared + old.path].includes(agent.url))
  )
    throw Error('Another @shade is configured. Left unchanged.')
  const state = {
    prior: old?.prior ?? !!agent,
    path: old?.path || '/' + randomBytes(24).toString('hex') + '/v1',
  }
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const worker = fork(new URL('./background.mjs', import.meta.url), ['serve'], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  try {
    await new Promise((resolve, reject) => {
      worker.once('error', reject)
      worker.once('exit', () =>
        reject(
          Error(
            'Shade ports unavailable. Finish any swap and stop the previous adapter first.',
          ),
        ),
      )
      worker.once('message', (msg) =>
        msg === 'ready' ? resolve() : reject(Error('Could not start Shade')),
      )
      worker.send({ ...state, handoffs })
    })
    writeFileSync(file, JSON.stringify(state), { mode: 0o600 })
    if (old && owned(run('local', 'show'), old.path)) run('local', 'clear')
    if (agent?.url !== shared + state.path)
      run(
        'agent',
        'add',
        'shade',
        '--type',
        'openai',
        '--url',
        shared + state.path,
        '--model',
        'shade',
      )
    if (pin) {
      const bus = await connect({ publish: true })
      try {
        await publishInstructions(bus.call, handoffs)
      } finally {
        bus.stop()
      }
    }
    if (handoffs) worker.send('enable-handoffs')
    if (handoffs)
      console.log(
        'Handoffs enabled for up to one hour. OCT-funded response limit ' +
          handoffs.limit,
      )
    worker.disconnect()
    worker.unref()
    console.log(
      'Shade ready. Open Octra normally and type @shade start. Background PID ' +
        worker.pid,
    )
  } catch (e) {
    worker.kill()
    throw Error(
      e.status !== undefined
        ? 'Octra setup failed. Check the profile and retry.'
        : e.message,
    )
  }
}

function disable() {
  const state = read()
  if (!state) return
  const run = config()
  const slot = run('local', 'show').local_model
  if (
    slot?.url === local + state.path &&
    slot.model === 'shade-local' &&
    !slot.token_secret
  )
    run('local', 'clear')
  const agent = run('agent', 'ls').agents.find(
    (a) => a.id === 'shade',
  )?.manifest
  if (agent?.url === shared + state.path && agent.default_model === 'shade')
    state.prior
      ? run(
          'agent',
          'add',
          'shade',
          '--type',
          'openai',
          '--url',
          legacy,
          '--model',
          'shade',
        )
      : run('agent', 'rm', 'shade')
  unlinkSync(file)
  console.log(
    'Shade menu disabled. The background adapter will stop within three seconds.',
  )
}

if (process.argv[2] === 'serve') {
  if (process.send) process.once('message', serve)
  else if (read()) await serve(read())
} else if (process.argv[2] === 'disable') disable()
else await enable()
