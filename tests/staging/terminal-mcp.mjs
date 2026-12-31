// No profile, keys, RPCs or real transactions. Only the owner test fixture resolves proposals.
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { connect, register, wallets, propose } from '../../terminal/octra.mjs'
import { proposalReview } from '../../terminal/proposal.mjs'
const cli = resolve(process.argv[2] || '../octra-cli')
const home = mkdtempSync(join(tmpdir(), 'shade-approvals-'))
process.env.OCTRA_HOME = home
process.env.SHADE_NATIVE_WINDOWS = '1'
process.env.OCTRA_CLI = join(cli, 'cli/cloud.mjs')
delete process.env.OCTRA_SOCK
delete process.env.OCTRA_CLOUD_SOCK
const { startSessionServer, sessionCall } = await import(
  pathToFileURL(join(cli, 'lib/session.mjs'))
)
const from = '0x' + '11'.repeat(20),
  to = '0x' + '22'.repeat(20),
  hash = '0x' + 'ab'.repeat(32)
const wallet = { address: from, chain: 'evm', name: 'local', has_signer: true }
let sent = 0,
  server,
  mcp
try {
  register()
  register()
  server = await startSessionServer(
    {
      signer: { address: 'fixture' },
      listWallets: async () => ({ wallets: [wallet] }),
      prepareWalletTx: async (p) => ({
        wallet: p.name,
        address: from,
        chain: 'evm',
        prepared: {
          from,
          to: p.to,
          data: p.data,
          chain_id: 1,
          amount_raw: '1000000000000000',
          simulation_ok: true,
        },
      }),
      executePreparedWalletTx: async () => {
        sent++
        return { ok: true, tx_hash: hash }
      },
    },
    { ownerToken: 'test-only' },
  )
  mcp = await connect()
  const [w] = await wallets(mcp.call)
  assert.equal(w.address, from)
  const tx = { from, to, chainId: '0x1', value: '0x38d7ea4c68000' }
  const order = { amount: '1000000000000000', to, until: Date.now() + 240000 }
  for (const action of ['reject', 'approve']) {
    let decision
    const recipient = '0x' + '33'.repeat(20)
    const pair = { network: 'eth', symbol: 'ETH' }
    const review = proposalReview(
      { amount: '0.001', from: pair, to: pair },
      recipient,
    )
    assert(
      await review.capture('Review Shade deposit from ' + from, {
        source: from,
        dest: recipient,
        amount: '0.001',
        raw: order.amount,
        from: 'eth',
        to: 'eth',
        input: 'ETH',
        output: 'ETH',
      }),
    )
    const run = propose(
      mcp.call,
      w,
      tx,
      await review.bind(w, order),
      (id) => {
        assert.equal(sent, 0)
        decision = mcp.call('cloud_wallet_proposals').then(({ proposals }) => {
          const item = proposals.find((p) => p.id === id)
          assert.equal(item.status, 'pending')
          assert(item.reason.includes(recipient))
          assert.equal(item.prepared.to, to)
          return sessionCall(
            'wallet_' + action,
            { id, owner_token: 'test-only' },
            server.sockPath,
          )
        })
      },
      () => decision,
    )
    if (action === 'reject') await assert.rejects(run, (e) => e.code === 4001)
    else assert.equal(await run, hash)
  }
  assert.equal(sent, 1)
  console.log(
    'PASS isolated registration, MCP wallet list, rejected and executed proposals (mock signer)',
  )
} finally {
  mcp?.stop()
  await server?.close()
  rmSync(home, { recursive: true, force: true })
}
