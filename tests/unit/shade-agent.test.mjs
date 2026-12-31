import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answer, shadeServer } from '../../shade-agent.mjs'

const ask = (content, request) =>
  answer(
    [
      { role: 'system', content: 'private notes' },
      { role: 'user', content },
    ],
    request,
  )
const sample = () => ({
  enabled: true,
  deadline: Math.floor(Date.now() / 1000) + 240,
  fee: '300000000000000',
  liquidityFee: '10000000000000',
  reserve: '30750',
  result: {
    output: '1634000000000000',
    impact: 0.01,
    poolFee: 0.6,
    bridgeState: { paused: false, reason: '' },
  },
})

test('only an explicit quote passes a normalized amount to Shade', async () => {
  const calls = []
  const request = async (...args) => {
    calls.push(args)
    return sample()
  }
  for (const text of [
    'pay 1 ETH',
    'quote 0 ETH',
    'quote 0.0000000000000000001 ETH',
    'quote 1 ETH\nextra',
    'swap 1 ETH',
    'quote 1 ETH to address',
  ])
    assert.match(await ask(text, request), /Read only/)
  const result = await ask(
    'Recent conversation in this octra cli home chat (continue directly from this thread):\nsecret quote 1 ETH\n\nLatest user message:\nquote 0.002 ETH',
    request,
  )
  assert.deepEqual(calls, [
    ['quote', { input: '2000000000000000', liquidity: true }],
  ])
  assert.match(result, /0.001634 ETH out/)
  assert.match(result, /Gas & relay 0.00029 ETH/)
})

test('blocked and expired estimates are withheld', async () => {
  for (const patch of [
    { enabled: false },
    { deadline: 1 },
    { warning: 'pause' },
    { result: { bridgeState: { reason: 'limit' } } },
  ])
    assert.doesNotMatch(
      await ask('quote 1 eth', async () => ({ ...sample(), ...patch })),
      /ETH out/,
    )
})

test('reject browser origins and do not echo provider errors or chat data', async (t) => {
  const server = shadeServer(async () => {
    throw Error('private data')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const send = (headers) =>
    fetch(
      'http://127.0.0.1:' + server.address().port + '/v1/chat/completions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          model: 'shade',
          messages: [{ role: 'user', content: 'status' }],
        }),
      },
    )
  assert.equal((await send({ Origin: 'https://example.com' })).status, 403)
  const result = await (await send()).json()
  assert.match(result.choices[0].message.content, /Check Approvals/)
  assert.doesNotMatch(JSON.stringify(result), /private data/)
})
