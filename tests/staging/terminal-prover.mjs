import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { companion } from '../../terminal/run.mjs'

// Use the same intercepted origin as Shade. A stubbed prover hides failures
// starting nested module workers in headless Chromium.
const profile = mkdtempSync(join(tmpdir(), 'shade-prover-'))
let browser
try {
  browser = await companion({
    profile,
    headless: true,
    mode: 'shared',
    call: async () => ({ wallets: [] }),
  })
  const result = await browser.page.evaluate(async () => {
    const worker = new Worker('/prover.mjs', { type: 'module' })
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) =>
          resolve({ address: data.address, error: data.error })
        worker.onerror = () => reject(Error('Prover failed to start'))
        worker.postMessage({
          id: 1,
          lanes: 4,
          jobs: 1,
          op: 'identity',
          seed: btoa(String.fromCharCode(...new Uint8Array(32).fill(1))),
        })
        setTimeout(() => reject(Error('Prover startup timed out')), 15000)
      })
    } finally {
      worker.terminate()
    }
  })
  assert.equal(result.error, undefined)
  assert.equal(
    result.address,
    'oct4XmjKEd9A96KhoMX94zWJmd28dcPisbWGYWtad1dQ9v5',
  )
  console.log('PASS terminal prover startup with public test seed')
} finally {
  await browser?.context.close()
  rmSync(profile, { recursive: true, force: true })
}
