import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import {
  isAddress,
  formatEther,
  decodeFunctionData,
  erc20Abi,
  zeroAddress,
} from 'viem'

export function cli() {
  if (
    process.platform === 'win32' &&
    process.env.SHADE_NATIVE_WINDOWS !== '1'
  ) {
    const exec = (...args) =>
      execFileSync('wsl.exe', ['--exec', ...args], { encoding: 'utf8' }).trim()
    const node = exec(
      'bash',
      '-lc',
      'command -v node || find "$HOME/emsdk/node" -name node -type f -executable -print -quit',
    )
    if (!node.startsWith('/')) throw Error('Install Node 24 in WSL')
    const script =
      process.env.OCTRA_CLI ||
      fileURLToPath(new URL('../../octra-cli/cli/cloud.mjs', import.meta.url))
    const args = ['wsl.exe', '--exec']
    if (process.env.SHADE_WSL_HOME)
      args.push('env', 'OCTRA_HOME=' + process.env.SHADE_WSL_HOME)
    if (existsSync(script))
      return [...args, node, exec('wslpath', '-u', resolve(script))]
    return [...args, node, exec('bash', '-lc', 'command -v octra')]
  }
  const local = fileURLToPath(
    new URL('../../octra-cli/cli/cloud.mjs', import.meta.url),
  )
  if (process.env.OCTRA_CLI)
    return [process.execPath, resolve(process.env.OCTRA_CLI)]
  if (existsSync(local)) return [process.execPath, local]
  if (process.platform !== 'win32') return ['octra']
  const prefix = process.env.APPDATA
  const path = join(prefix, 'npm/node_modules/octra-cli/cli/cloud.mjs')
  if (!existsSync(path)) throw Error('Set OCTRA_CLI to cli/cloud.mjs')
  return [process.execPath, path]
}

export function register() {
  const [bin, ...args] = cli()
  const run = (...opts) =>
    JSON.parse(
      execFileSync(bin, [...args, 'agent', ...opts], { encoding: 'utf8' }),
    )
  const url = 'http://127.0.0.1:47892/v1'
  const old = run('ls').agents.find((a) => a.id === 'shade')
  if (old) {
    if (old.manifest?.url !== url || old.manifest?.default_model !== 'shade')
      throw Error('Existing @shade profile differs. Left unchanged.')
    return
  }
  run('add', 'shade', '--type', 'openai', '--url', url, '--model', 'shade')
}

export async function connect({ handoffs = false, publish = false } = {}) {
  const [cmd, ...args] = cli()
  const child = spawn(cmd, [...args, 'mcp-server'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  })
  let seq = 0,
    closed = false
  const pending = new Map()
  const stop = () => {
    if (closed) return
    closed = true
    for (const { fail } of pending.values()) fail()
    child.kill()
  }
  child.once('error', stop)
  child.once('exit', stop)
  child.stdin.on('error', stop)
  createInterface({ input: child.stdout }).on('line', (line) => {
    let msg
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    pending.get(msg.id)?.finish(msg)
  })
  const send = (message) =>
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  function rpc(method, params) {
    if (closed)
      return Promise.reject(Error('Restart Shade to reconnect to Octra.'))
    return new Promise((resolve, reject) => {
      const id = ++seq
      const cleanup = () => {
        clearTimeout(timer)
        pending.delete(id)
      }
      const fail = () => {
        cleanup()
        reject(
          Error(
            'Octra unavailable. Check your unlocked session and Approvals.',
          ),
        )
      }
      const timer = setTimeout(fail, 45000)
      pending.set(id, {
        fail,
        finish(msg) {
          if (msg.error || msg.result?.isError) return fail()
          cleanup()
          resolve(msg.result)
        },
      })
      send({ id, method, params })
    })
  }
  try {
    await rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'shade', version: '1' },
    })
    send({ method: 'notifications/initialized' })
    const available = new Set(
      (await rpc('tools/list', {})).tools.map((t) => t.name),
    )
    return {
      stop,
      async call(name, args = {}) {
        if (
          ![
            ...(publish
              ? ['cloud_status', 'cloud_get_context', 'cloud_put_context']
              : []),
            ...(handoffs
              ? [
                  'cloud_status',
                  'cloud_list_handoffs',
                  'cloud_get_handoff',
                  'cloud_complete_handoff',
                ]
              : []),
            ...(!publish && !handoffs
              ? [
                  'cloud_wallet_list',
                  'cloud_wallet_propose_tx',
                  'cloud_wallet_proposals',
                ]
              : []),
          ].includes(name) ||
          !available.has(name)
        )
          throw Error('Unsupported Octra tool')
        const r = await rpc('tools/call', { name, arguments: args })
        return JSON.parse(r.content[0].text)
      },
    }
  } catch (e) {
    stop()
    throw e
  }
}
export const chains = { evm: 1, base: 8453, arbitrum: 42161 }
export async function wallets(call) {
  const { wallets } = await call('cloud_wallet_list')
  return wallets
    .filter(
      (w) =>
        w.has_signer === true &&
        Object.hasOwn(chains, w.chain) &&
        isAddress(w.address, { strict: false }),
    )
    .map(({ name, address, chain }) => ({
      name,
      address,
      chain,
      id: chains[chain],
    }))
}
const same = (a, b) =>
  typeof a === 'string' && a.toLowerCase() === b.toLowerCase()
export async function propose(call, w, tx, order, notify, wait = delay) {
  const current = (await wallets(call)).find((item) => item.name === w.name)
  if (
    !current ||
    current.chain !== w.chain ||
    !same(current.address, w.address) ||
    !same(tx.from, w.address) ||
    Number(tx.chainId) !== chains[w.chain] ||
    !isAddress(tx.to, { strict: false }) ||
    tx.to === zeroAddress ||
    !isAddress(order.to, { strict: false }) ||
    order.to === zeroAddress ||
    !/^\d+$/.test(order.amount) ||
    BigInt(order.amount) <= 0n ||
    !(order.until > Date.now() + 60000)
  )
    throw Error('Check wallet, network and order')
  const data = tx.data || '0x',
    value = BigInt(tx.value)
  if (order.token) {
    const decoded = decodeFunctionData({ abi: erc20Abi, data })
    if (
      data.length !== 138 ||
      decoded.functionName !== 'transfer' ||
      !same(tx.to, order.token) ||
      !same(decoded.args[0], order.to) ||
      decoded.args[1] !== BigInt(order.amount) ||
      value !== 0n
    )
      throw Error('Invalid token payment')
  } else if (
    data !== '0x' ||
    !same(tx.to, order.to) ||
    value !== BigInt(order.amount)
  )
    throw Error('Invalid native payment')
  const result = await call('cloud_wallet_propose_tx', {
    name: w.name,
    to: tx.to,
    data,
    amount: formatEther(value),
    agent: 'shade',
    reason:
      (order.review || 'Shade deposit. Check amount and network.') + ' Reject after ' +
      new Date(order.until).toISOString(),
  })
  if (
    !result.ok ||
    !Number.isSafeInteger(result.proposal_id) ||
    result.chain !== w.chain ||
    !same(result.from, w.address) ||
    !same(result.to, tx.to) ||
    result.simulation_ok !== true
  )
    throw Error('Check Approvals. Reject any unverified proposal.')
  notify(result.proposal_id)
  while (Date.now() < order.until) {
    const { proposals } = await call('cloud_wallet_proposals')
    const p = proposals.find((x) => x.id === result.proposal_id)
    if (
      p?.kind !== 'tx' ||
      p.agent !== 'shade' ||
      p.wallet !== w.name ||
      p.chain !== w.chain ||
      !same(p.address, w.address) ||
      !same(p.prepared.to, tx.to) ||
      p.prepared.chain_id !== chains[w.chain] ||
      p.prepared.amount_raw !== String(value) ||
      p.prepared.data !== data
    )
      throw Error('Check the original proposal in Octra.')
    if (p.status === 'rejected')
      throw Object.assign(Error('Rejected'), { code: 4001 })
    if (
      p.status === 'executed' &&
      p.result?.ok &&
      /^0x[0-9a-f]{64}$/i.test(p.result.tx_hash)
    )
      return p.result.tx_hash
    if (!['pending', 'processing'].includes(p.status)) break
    await wait(3000)
  }
  throw Error(
    'Payment not confirmed. Check Approvals before any further action.',
  )
}
