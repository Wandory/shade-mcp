import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  worker,
  executeTask,
  parseTask,
  options,
  publishInstructions,
} from '../../terminal/handoffs.mjs'
const args = {
  amount: '10',
  fromToken: 'USDC',
  fromNetwork: 'arb',
  toToken: 'ETH',
  toNetwork: 'base',
}
const t = Date.now()
const task = {
  hid: 4,
  status: 'open',
  to_agent: 'shade',
  author: 'alice',
  created_at: new Date(t).toISOString(),
  title: 'Shade v1',
  body: JSON.stringify({ tool: 'shade_quote', args }),
}
function fixture({
  execute = async () => 'quote',
  complete = async () => {},
  limit = 2,
} = {}) {
  let state = { circle_id: 'circle', address: 'alice' },
    rows = [task],
    calls = 0,
    writes = 0
  const q = worker({
    owner: 'alice',
    circle: 'circle',
    limit,
    now: () => t,
    execute: async (spec) => {
      calls++
      return execute(spec)
    },
    call: async (name, p) => {
      if (name === 'cloud_status') return state
      if (name === 'cloud_list_handoffs') return { handoffs: rows }
      if (name === 'cloud_get_handoff') return rows.find((r) => r.hid === p.hid)
      if (name === 'cloud_complete_handoff') {
        writes++
        return complete(p)
      }
      throw Error(name)
    },
  })
  return { q, state, rows, count: () => [calls, writes] }
}
test('only explicit bounded worker options enable on-chain replies', () => {
  assert.equal(options([]), undefined)
  const a = 'oct' + 'a'.repeat(44)
  assert.equal(options(['--handoffs', a, a, '2']).limit, 2)
  for (const v of ['0', '11', 'NaN', '-1'])
    assert.throws(() => options(['--handoffs', a, a, v]))
})
test('reject other authors, expired, malformed, private, unrelated and non-route tasks', () => {
  for (const patch of [
    { author: 'bob' },
    { to_agent: 'any' },
    { private: true },
    { status: 'cancelled' },
    { locked: true },
    { hid: 0 },
    { created_at: new Date(t - 121000).toISOString() },
    { body: 'bad' },
    { body: JSON.stringify({ tool: 'shade_wallets', args: {} }) },
    { body: JSON.stringify({ tool: 'shade_confirm', args: { code: '123' } }) },
  ])
    assert.equal(
      parseTask({ ...task, ...patch }, 'alice', t - 150000, t),
      undefined,
    )
  assert.equal(parseTask(task, 'alice', t + 1, t + 2), undefined)
})
test('single-flight processing and reply budget survive duplicate polls', async () => {
  const x = fixture({ limit: 1 })
  x.rows.push({ ...task, hid: 5 })
  await Promise.all([x.q.tick(), x.q.tick()])
  await x.q.tick()
  assert.deepEqual(x.count(), [1, 1])
})
test('lost completion response never causes another write', async () => {
  const x = fixture({
    complete: async () => {
      throw Error('timeout')
    },
  })
  await assert.rejects(x.q.tick())
  await x.q.tick()
  assert.deepEqual(x.count(), [1, 1])
})
test('changed circle and cancellation prevent reply', async () => {
  for (const change of [
    (x) => (x.state.circle_id = 'other'),
    (x) => (x.rows.length = 0),
    (x) => x.q.stop(),
  ]) {
    const x = fixture({
      execute: async () => {
        change(x)
        return 'test'
      },
    })
    await x.q.tick()
    assert.deepEqual(x.count(), [1, 0])
  }
})
test('draft never returns wallet details or confirmation code to circle', async () => {
  const recipient = '0x' + 'ab'.repeat(20)
  const response = await executeTask(
    { tool: 'shade_draft', args: { ...args, recipient } },
    {
      dispatch: (name, fn) =>
        fn({
          active: () => true,
          proposal: async (d, to) => {
            assert.equal(to, recipient)
            assert.equal(d.amount, '10')
            return 'Estimated payout 0.003 ETH. Octra Approvals #8'
          },
        }),
    },
  )
  assert.match(response, /Estimated payout.*Octra Approvals #8/)
  assert.doesNotMatch(response, /abcdef|balance|0xab/)
})
test('instructions never replace a pre-existing note', async () => {
  const calls = []
  await assert.rejects(
    publishInstructions(
      async (name) => {
        calls.push(name)
        return name === 'cloud_status'
          ? { circle_id: 'c', address: 'a' }
          : { body: 'mine' }
      },
      { circle: 'c', owner: 'a' },
    ),
  )
  assert.deepEqual(calls, ['cloud_status', 'cloud_get_context'])
})
