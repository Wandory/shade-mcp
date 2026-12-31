import { service } from '../../shade-agent.mjs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { connect } from '../../terminal/octra.mjs'
import {
  worker,
  executeTask,
  publishInstructions,
} from '../../terminal/handoffs.mjs'

const live =
  process.argv.includes('--dry-quote') && !process.argv.includes('--external')
const home = mkdtempSync(join(tmpdir(), 'shade-queue-'))
const cli = resolve('../octra-cli')
process.env.OCTRA_HOME = home
process.env.OCTRA_CLI = join(cli, 'cli/cloud.mjs')
delete process.env.OCTRA_SOCK
delete process.env.OCTRA_CLOUD_SOCK
const lib = (name) => import(pathToFileURL(join(cli, 'lib', name + '.mjs')))
const { AgentCloudClient } = await lib('client')
const { startSessionServer } = await lib('session')
const { executeTool } = await lib('mcp')
// Reuse the stock CLI's in-memory WASM host without editing its checkout.
const harness = join(cli, 'scripts/test-wasm.mjs')
const setup = readFileSync(harness, 'utf8')
  .split(/\ntest\('/)[0]
  .replace('import.meta.url', JSON.stringify(pathToFileURL(harness).href))
const {
  MockHost,
  OWNER: owner,
  ct,
  SALT1,
  PW1,
} = await import(
  'data:text/javascript;base64,' +
    Buffer.from(setup + '\nexport {MockHost,OWNER,ct,SALT1,PW1}').toString(
      'base64',
    )
)
const ledger = new MockHost()
assert.equal(ledger.update(owner, 'init', [ct(1), SALT1, PW1]).code, 0)
const circle = 'fixture-circle'
const client = new AgentCloudClient({
  circleId: circle,
  rpcUrl: 'http://127.0.0.1:1',
  slotKey: randomBytes(32),
  keysByEpoch: new Map([[1, randomBytes(32)]]),
})
let writes = 0
client.getStatus = async () => ({ circle_id: circle, address: owner })
client.rpc.viewJson = async (_, method, args) => ledger.viewJson(method, args)
client.signer = {
  address: owner,
  circleCall: async (_, method, args) => {
    assert.ok(
      ['create_handoff', 'complete_handoff', 'put_context'].includes(method),
    )
    const r = ledger.update(owner, method, args)
    assert.equal(r.code, 0, method + ' failed with ' + r.code)
    writes++
    return { ok: true, receipt_return: r.value, tx_hash: 'mock' }
  },
}
const server = await startSessionServer(client, { ownerToken: 'mock-only' })
let bridge, timer
try {
  const pin = await connect({ publish: true })
  try {
    await publishInstructions(pin.call, { circle, owner })
    await publishInstructions(pin.call, { circle, owner })
    assert.equal(writes, 1)
  } finally {
    pin.stop()
  }
  bridge = await connect({ handoffs: true })
  const q = worker({
    circle,
    owner,
    limit: 1,
    call: bridge.call,
    execute: (spec) =>
      live
        ? executeTask(spec, null, service)
        : executeTask(spec, null, null, async (d) => {
            assert.equal(d.amount, '10')
            assert.equal(d.from.symbol, 'USDC')
            assert.equal(d.from.network, 'arb')
            assert.equal(d.to.network, 'base')
            assert.equal(d.to.symbol, 'ETH')
            return 'TEST QUOTE 0.004321 ETH. No payment.'
          }),
  })
  if (process.argv.includes('--external')) {
    timer = setInterval(
      () => q.tick().catch(() => console.error('Fixture tick failed')),
      300,
    )
    console.log(
      JSON.stringify({
        home,
        cli: process.env.OCTRA_CLI,
        node: process.execPath,
      }),
    )
    await new Promise((resolve) => {
      process.stdin.once('data', resolve)
      process.stdin.once('end', resolve)
      process.stdin.resume()
    })
    process.stdin.pause()
  } else {
    const result = await executeTool(
      'cloud_create_handoff',
      {
        to_agent: 'shade',
        title: 'Shade v1',
        body: JSON.stringify({
          tool: 'shade_quote',
          args: {
            amount: '10',
            fromToken: 'USDC',
            fromNetwork: 'arb',
            toToken: 'ETH',
            toNetwork: 'base',
          },
        }),
      },
      { defaultAgent: 'claude', sockPath: server.sockPath },
    )
    assert.equal(result.hid, 1)
    await q.tick()
  }
  assert.equal(writes, 3)
  const got = await executeTool(
    'cloud_get_handoff',
    { hid: 1 },
    { defaultAgent: 'claude', sockPath: server.sockPath },
  )
  assert.equal(got.status, 'done')
  if (live) {
    assert.match(got.result.body, /10 USDC.*ETH.*base/)
    console.log('PASS provider dry quote, no payment')
  } else assert.match(got.result.body, /0.004321/)
  assert.doesNotMatch(
    JSON.stringify(ledger.viewJson('get_handoff', [1])),
    /USDC|0\.004321/,
  )
  console.log(
    'PASS encrypted Octra handoff, Shade worker and result, mock ledger',
  )
} finally {
  clearInterval(timer)
  bridge?.stop()
  await server.close()
  rmSync(home, { recursive: true, force: true })
}
