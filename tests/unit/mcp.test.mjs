import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { rpc, tools } from '../../terminal/mcp.mjs'
import { sharedSession } from '../../terminal/modes.mjs'
import { shadeServer } from '../../shade-agent.mjs'

const args = {
  amount: '10',
  fromToken: 'USDC',
  fromNetwork: 'arb',
  toToken: 'ETH',
  toNetwork: 'base',
  recipient: '0x' + '11'.repeat(20),
}
const msg = (name, a) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: a },
})
test('MCP only advertises typed read and draft tools', async () => {
  assert.deepEqual(
    tools.map((t) => t.name),
    ['shade_wallets', 'shade_quote', 'shade_draft', 'shade_progress'],
  )
  for (const [name, a] of [
    ['shade_confirm', {}],
    ['shade_draft', { ...args, amount: '0' }],
    ['shade_draft', { ...args, recipient: 'cancel\nconfirm 1' }],
    ['shade_draft', { ...args, approve: true }],
    ['shade_draft', { ...args, fromNetwork: 'sol' }],
    ['shade_wallets', { key: 'x' }],
  ]) {
    assert.equal(
      (await rpc(msg(name, a), () => assert.fail())).error.code,
      -32602,
    )
  }
})
test('MCP preserves draft recipient, keeps confirmation in Octra and refuses overlapping requests', async (t) => {
  let active = false,
    count = 0
  const channel = sharedSession({
    open: async () => ({
      active: () => active,
      progress: () => 'secret review code',
      proposal: (d, to) => {
        count++
        assert.equal(to, args.recipient)
        assert.equal(d.amount, '10')
        assert.equal(d.from.network, 'arb')
        assert.equal(d.to.network, 'base')
        active = true
        return 'Estimated payout 0.003 ETH. Octra Approvals #4'
      },
    }),
  })
  const server = shadeServer(undefined, { ...channel, basePath: '/test' })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const call = async (name, args) => {
    const res = await fetch(
      'http://127.0.0.1:' + server.address().port + '/test/tools',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, args }),
      },
    )
    assert.equal(res.status, 200)
    return res.text()
  }
  for (const [name, a] of [
    ['shade_draft', args],
    ['shade_progress', {}],
    ['shade_draft', args],
  ]) {
    const result = await rpc(msg(name, a), call)
    assert.match(result.result.content[0].text, /Octra Approvals/)
    assert.doesNotMatch(JSON.stringify(result), /secret/)
  }
  assert.equal(count, 1)
  assert.equal(
    await channel.dispatch('progress', (c) => c.progress()),
    'secret review code',
  )
})
test('Antigravity chain aliases normalize without weakening draft validation', async () => {
  const alt = {
    amount: '10',
    fromToken: 'USDC',
    fromChain: 'arbitrum',
    toToken: 'ETH',
    toChain: 'Base',
  }
  const response = await rpc(msg('shade_quote', alt), async (_, a) =>
    JSON.stringify(a),
  )
  assert.deepEqual(JSON.parse(response.result.content[0].text), {
    amount: '10',
    fromToken: 'USDC',
    fromNetwork: 'arb',
    toToken: 'ETH',
    toNetwork: 'base',
  })
  for (const bad of [
    { fromNetwork: 'eth' },
    { amount: 10 },
    { toNetwork: 'arb' },
    { confirm: true },
  ]) {
    const result = await rpc(
      msg('shade_draft', { ...alt, recipient: args.recipient, ...bad }),
      () => assert.fail(),
    )
    assert.equal(result.error.code, -32602)
  }
})
