import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerClient, clients } from '../../terminal/clients.mjs'
import { chooseHandoffs } from '../../terminal/choice.mjs'

for (const id of clients)
  test(id + ' registers once and preserves existing servers', () => {
    let n = 0
    function run(bin, args) {
      if (bin === 'which') return '/bin/' + id
      assert.equal(bin, id)
      if (args[1] === 'list')
        return id === 'codex'
          ? JSON.stringify(n ? [{ name: 'shade' }] : [])
          : n
            ? 'shade (stdio)'
            : ''
      assert.deepEqual(args, [
        'mcp',
        'add',
        'shade',
        '--',
        '/node path',
        '/shade file',
      ])
      n++
      return ''
    }
    assert.equal(
      registerClient(id, '/node path', '/shade file', run),
      'registered',
    )
    assert.match(registerClient(id, '/other', '/other', run), /preserved/)
    assert.equal(n, 1)
    assert.match(
      registerClient(id, 'node', 'entry', () => null),
      /not found/,
    )
    assert.match(
      registerClient(id, 'node', 'entry', (b) =>
        b === 'which' ? 'bin' : null,
      ),
      /inspect/,
    )
  })

test('handoffs require explicit choice, unlocked workspace and bounded paid reply consent', async () => {
  const circle_id = 'oct' + 'A'.repeat(44),
    address = 'oct' + 'B'.repeat(44)
  let calls = 0
  const connect = async () => ({
    call: async (name) => {
      assert.equal(name, 'cloud_status')
      calls++
      return { circle_id, address }
    },
    stop() {},
  })
  assert.deepEqual(await chooseHandoffs(async () => '', connect), [])
  assert.equal(calls, 0)
  assert.equal(
    await chooseHandoffs(
      async () => 'y',
      async () => {
        throw Error('locked')
      },
    ),
    null,
  )
  for (const count of ['', '0', '11', '3']) {
    const answers = ['yes', count]
    assert.deepEqual(
      await chooseHandoffs(async () => answers.shift(), connect),
      count === '3'
        ? ['--pin-shade', '--handoffs', circle_id, address, count]
        : [],
    )
  }
})
