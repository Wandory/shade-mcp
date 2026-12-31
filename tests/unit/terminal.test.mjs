import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeFunctionData, erc20Abi } from 'viem'
import { propose, wallets } from '../../terminal/octra.mjs'
import { estimateRoute, route } from '../../terminal/quote.mjs'
import { answer } from '../../shade-agent.mjs'
const addr = (n) => '0x' + String(n).repeat(40)
const wallet = { address: addr(1), chain: 'base', name: 'test', id: 8453 }
const order = {
  to: addr(2),
  amount: '3000000',
  token: addr(3),
  until: Date.now() + 240000,
}
const tx = {
  chainId: '0x2105',
  from: wallet.address,
  to: order.token,
  value: '0x0',
  data: encodeFunctionData({
    abi: erc20Abi,
    functionName: 'transfer',
    args: [order.to, 3000000n],
  }),
}
const hash = '0x' + 'a'.repeat(64)
function fixture(...states) {
  let n = 0
  const call = async (name, args) => {
    if (name === 'cloud_wallet_list')
      return {
        wallets: [
          { ...wallet, has_signer: true, rpc_url: 'secret' },
          { ...wallet, has_signer: false },
        ],
      }
    if (name === 'cloud_wallet_propose_tx') {
      n++
      assert.equal(args.data, tx.data)
      return {
        ok: true,
        proposal_id: 4,
        from: wallet.address,
        chain: 'base',
        to: tx.to,
        simulation_ok: true,
      }
    }
    assert.equal(name, 'cloud_wallet_proposals')
    const status = states.shift()
    if (!status) throw Error('offline')
    return {
      proposals: [
        {
          kind: 'tx',
          id: 4,
          wallet: wallet.name,
          address: wallet.address,
          agent: 'shade',
          chain: 'base',
          prepared: {
            to: tx.to,
            amount_raw: '0',
            chain_id: 8453,
            data: status === 'wrong' ? '0x' : tx.data,
          },
          status,
          result: { ok: true, tx_hash: hash },
        },
      ],
    }
  }
  return {
    call,
    count: () => n,
    run: (t = tx, o = order) =>
      propose(
        call,
        wallet,
        t,
        o,
        () => {},
        async () => {},
      ),
  }
}
test('Octra approval waits for the matching executed transfer', async () => {
  const f = fixture('pending', 'processing', 'executed')
  assert.deepEqual(await wallets(f.call), [wallet])
  assert.equal(await f.run(), hash)
  assert.equal(f.count(), 1)
})
test('rejection, lost response and unrelated results never queue a replacement', async () => {
  for (const status of ['rejected', 'wrong', 'failed', undefined]) {
    const f = fixture(status)
    await assert.rejects(
      f.run(),
      (e) => status !== 'rejected' || e.code === 4001,
    )
    assert.equal(f.count(), 1)
  }
})
test('mismatched token, amount, network, recipient or expired order cannot propose', async () => {
  const f = fixture()
  for (const patch of [
    { token: addr(5) },
    { amount: '1' },
    { to: addr(7) },
    { until: 0 },
  ])
    await assert.rejects(f.run(tx, { ...order, ...patch }))
  await assert.rejects(f.run({ ...tx, chainId: '0x1' }))
  assert.equal(f.count(), 0)
})
test('only an explicit local draft command can open the private form', async () => {
  let drafts = 0
  const run = (content) =>
    answer([{ role: 'user', content }], undefined, { draft: () => ++drafts })
  await run('swap 0 USDC base to ETH arb')
  await run('swap 3 USDC base to ETH arb\nextra')
  await run('swap 3 USDC base to ETH arb ' + addr(1))
  assert.equal(drafts, 0)
  await run('swap 3 USDC base to ETH arbitrum')
  assert.equal(drafts, 1)
})
test('both 1Click legs stay dry, reserve is deducted once', async () => {
  let legs = 0
  const api = async (url, body) => {
    if (url.endsWith('tokens'))
      return [
        { blockchain: 'arb', symbol: 'USDC', assetId: 'arb', decimals: 6 },
        { blockchain: 'base', symbol: 'ETH', assetId: 'base', decimals: 18 },
      ]
    if (body.method === 'eth_gasPrice') return { result: '0x1' }
    assert.equal(body.dry, true)
    legs++
    return {
      quoteRequest: body,
      quote: {
        amountIn: body.amount,
        minAmountOut: '10000000000000000',
        amountOut: '10000000000000000',
      },
    }
  }
  const s = async (path, q) => {
    assert.equal(path, 'quote')
    assert.equal(q.input, '9999999999100000')
    return {
      enabled: true,
      fee: '1',
      deadline: Date.now() / 1000 + 120,
      result: {
        output: '9500000000000000',
        impact: 0,
        poolFee: 0.6,
        bridgeState: {},
      },
    }
  }
  assert.match(
    await estimateRoute(route('quote 8 USDC arb to ETH base'), s, api),
    /0.01 ETH/,
  )
  assert.equal(legs, 2)
})

import { funds, spendable, usd } from '../../terminal/funds.js'
test('max keeps wallet gas separate from the deposit and respects the selected chain', async () => {
  const t = { blockchain: 'eth', symbol: 'ETH', decimals: 18 }
  const c = {
    getChainId: async () => 1,
    getGasPrice: async () => 10n,
    getBalance: async () => 1000000n,
    request: async () => '0x2',
    estimateGas: async () => 21000n,
  }
  const w = { id: 1, address: addr(1) }
  const f = await funds(w, t, 'max', c)
  assert.equal(f.gas, 25200n * 22n)
  assert.equal(f.raw, 1000000n - f.gas)
  assert.equal(f.problem, '')
  assert.match((await funds(w, t, '0.000000000001', c)).problem, /Insufficient/)
  await assert.rejects(funds(wallet, t, 'max', c))
  await assert.rejects(
    funds(w, t, 'max', {
      ...c,
      getBalance: async () => {
        throw Error()
      },
    }),
  )
})
test('token max uses the full token balance and separately requires native fees', () => {
  const t = { symbol: 'USDC', decimals: 6, contractAddress: addr(3) }
  assert.equal(spendable(t, 200n, 5000000n, 200n, 'max').raw, 5000000n)
  assert.match(spendable(t, 199n, 5000000n, 200n, 'max').problem, /ETH/)
  assert.match(spendable(t, 200n, 5000000n, 200n, '5.000001').problem, /USDC/)
  assert.equal(route('swap MAX USDC arb to ETH base').amount, 'max')
  assert.equal(route('quote maxx ETH eth to ETH base'), undefined)
  assert.equal(usd('0.005', 1600), ' ($8.00)')
  assert.equal(usd('0.000001', 1600), ' (<$0.01)')
  assert.equal(usd('1', undefined), ' (USD unavailable)')
})
import { dialogue } from '../../terminal/dialogue.mjs'
for (const prefix of ['@local', '@shade']) {
  test(
    prefix + ' requires a fresh review before requesting native approval',
    async () => {
      const chat = dialogue(prefix)
      let proposals = 0
      const first = await chat.start(async () => {
        const recipient = await chat.ask('Payout address', 'recipient')
        if (!recipient) return 'Cancelled'
        const answer = await chat.ask('Review', 'confirm', 'abc123')
        if (answer !== 'abc123') return 'Cancelled'
        proposals++
        return 'Open Approvals'
      })
      assert.ok(first.includes(prefix + ' recipient'))
      const review = await chat.command('recipient ' + addr(1))
      assert.ok(review.includes(prefix + ' confirm abc123'))
      assert.equal(await chat.command('confirm stale'), review)
      assert.equal(proposals, 0)
      assert.equal(await chat.command('confirm abc123'), 'Open Approvals')
      await chat.command('confirm abc123')
      assert.equal(proposals, 1)
    },
  )
  test(prefix + ' cancel invalidates the current prompt', async () => {
    const chat = dialogue(prefix)
    await chat.start(
      async () => (await chat.ask('Confirm', 'confirm', 'ab12')) || 'Cancelled',
    )
    assert.equal(await chat.command('cancel'), 'Cancelled')
    assert.doesNotMatch(await chat.command('confirm ab12'), /Confirm ab12/)
  })
}
