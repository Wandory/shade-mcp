import { test } from 'node:test'
import assert from 'node:assert/strict'
import { proposalReview } from '../../terminal/proposal.mjs'

const source = '0x' + '11'.repeat(20)
const dest = '0x' + '22'.repeat(20)
const wallet = { id: 42161, address: source }
const d = {
  amount: '10.0',
  from: { network: 'arb', symbol: 'USDC' },
  to: { network: 'base', symbol: 'ETH' },
}
const details = {
  source,
  dest,
  amount: '10',
  raw: '10000000',
  token: '0x' + '33'.repeat(20),
  from: 'arb',
  to: 'base',
  input: 'USDC',
  output: 'ETH',
}
const order = { amount: details.raw, token: details.token }
const text =
  '10 USDC from ' + source + '\nEstimated payout 0.003 ETH to ' + dest

test('one tool review queues at most one matching token deposit', async () => {
  const request = proposalReview(d, dest)
  assert(await request.capture(text, details))
  const bound = await request.bind(wallet, order)
  assert(bound.review.includes(dest))
  await assert.rejects(request.bind(wallet, order))
  const answer = request.message(11, Date.now() + 240000)
  assert(answer.includes(dest) && answer.includes('Approvals #11'))
  assert(!answer.includes(source))
})
test('modified inputs and deposits are rejected', async () => {
  for (const patch of [
    { dest: source },
    { to: 'eth' },
    { amount: '11' },
    { input: 'USDT' },
  ])
    assert.equal(
      await proposalReview(d, dest).capture(text, { ...details, ...patch }),
      false,
    )
  for (const patch of [{ amount: '1' }, { token: null }]) {
    const request = proposalReview(d, dest)
    assert(await request.capture(text, details))
    await assert.rejects(request.bind(wallet, { ...order, ...patch }))
  }
})
test('a cancelled handoff cannot queue a proposal after review', async () => {
  let open = true
  const request = proposalReview(d, dest, async () => open)
  assert(await request.capture(text, details))
  open = false
  await assert.rejects(request.bind(wallet, order))
})
