import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parallelWorker, proofLanes } from '../../terminal/proof-worker.js'

test('only four or one lane, including unknown and limited machines', () => {
  for (const [cpu, mem, shared, n] of [
    [4, 8, true, 4],
    [32, 16, true, 4],
    [2, 8, true, 1],
    [8, 4, true, 1],
    [12, undefined, true, 1],
    [16, 8, false, 1],
  ])
    assert.equal(proofLanes(cpu, mem, shared), n)
})

for (const mode of ['hang', 'crash', 'memory', 'slow'])
  test('recover once from ' + mode + ' and ignore late results', async () => {
    const workers = [],
      messages = [],
      results = []
    let falls = 0
    const { promise, resolve } = Promise.withResolvers()
    const w = parallelWorker(
      () => {
        falls++
        resolve()
      },
      {
        create: () => {
          const worker = {
            postMessage: (m) => messages.push(m),
            terminate: () => (worker.closed = true),
          }
          workers.push(worker)
          return worker
        },
        startupMs: mode === 'hang' ? 5 : 1000,
        calculationMs: 5,
      },
    )
    w.onmessage = ({ data }) => results.push(data.id)
    w.onerror = () => assert.fail()
    w.postMessage({ id: 1, op: 'key_switch', nonce: 2 })
    const first = workers[0]
    if (mode === 'crash') first.onerror()
    if (mode === 'memory')
      first.onmessage({ data: { id: 1, error: 'bad_alloc' } })
    if (mode === 'slow') first.onmessage({ data: { id: 1, ready: true } })
    await promise
    assert.equal(first.closed, true)
    assert.equal(falls, 1)
    assert.deepEqual(messages[1], { ...messages[0], lanes: 1 })
    first.onmessage({ data: { id: 1 } })
    assert.deepEqual(results, [])
    workers[1].onmessage({ data: { id: 1, ready: true } })
    workers[1].onmessage({ data: { id: 1 } })
    w.postMessage({ id: 2 })
    assert.equal(messages[2].lanes, 1)
    workers[1].onmessage({ data: { id: 2 } })
    assert.deepEqual(results, [1, 2])
    w.terminate()
  })
test('cancellation and ordinary input errors never retry', async () => {
  const fake = { postMessage() {}, terminate() {} }
  const w = parallelWorker(() => assert.fail(), {
    create: () => fake,
    startupMs: 5,
  })
  w.onmessage = ({ data }) => assert.equal(data.error, 'invalid input')
  w.postMessage({ id: 1 })
  fake.onmessage({ data: { id: 1, error: 'invalid input' } })
  w.postMessage({ id: 2 })
  w.terminate()
  fake.onerror()
  await new Promise((resolve) => setTimeout(resolve, 15))
})
