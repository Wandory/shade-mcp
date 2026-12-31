import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sharedSession } from '../../terminal/modes.mjs'
import { answer } from '../../shade-agent.mjs'
test('start warns before wallet access, without a mode selection', async () => {
  let time = 0,
    opens = 0,
    active = false
  const session = sharedSession({
    now: () => time,
    open: async () => {
      opens++
      return { active: () => active, wallets: () => 'balance' }
    },
  })
  const send = (content) =>
    answer([{ role: 'user', content }], undefined, session)
  assert.match(await send('wallets'), /@shade start/)
  const welcome = await send('start')
  assert.match(welcome, /providers/)
  assert.doesNotMatch(welcome, /@local|@shade shared|@shade local/)
  assert.equal(await send('local'), welcome)
  assert.equal(opens, 0)
  assert.equal(await send('wallets'), 'balance')
  time += 1800001
  assert.match(await send('wallets'), /@shade start/)
  await send('start')
  active = true
  assert.match(await send('exit'), /cancel/)
  active = false
  await send('exit')
  assert.match(await send('wallets'), /@shade start/)
})
test('concurrent commands never open two companions', async () => {
  let opens = 0
  const s = sharedSession({
    open: async () => {
      opens++
      return {}
    },
  })
  await s.dispatch('start')
  const first = s.dispatch('wallets', () => 'balance')
  assert.match(await s.dispatch('wallets'), /busy/)
  assert.equal(await first, 'balance')
  assert.equal(opens, 1)
})
