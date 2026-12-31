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
  await browser.page.context().route('**/proof-worker.js', (route) =>
    route.fulfill({
      path: 'terminal/proof-worker.js',
      contentType: 'text/javascript',
      headers: { 'Cross-Origin-Embedder-Policy': 'require-corp' },
    }),
  )
  const check = async (blocked) => {
    const result = await browser.page.evaluate(async (blocked) => {
      const { parallelWorker } = await import('/proof-worker.js')
      let falls = 0
      const worker = parallelWorker(() => falls++, {
        startupMs: blocked ? 1500 : 15000,
      })
      try {
        const call = (id) =>
          new Promise((resolve, reject) => {
            const timeout = setTimeout(
              () => reject(Error('Prover timed out')),
              22000,
            )
            worker.onmessage = ({ data }) => {
              clearTimeout(timeout)
              resolve({ address: data.address, lanes: data.lanes })
            }
            worker.onerror = () => {
              clearTimeout(timeout)
              reject(Error('Worker failed'))
            }
            worker.postMessage({
              id,
              op: 'identity',
              seed: btoa(String.fromCharCode(...new Uint8Array(32).fill(1))),
            })
          })
        return {
          first: await call(1),
          next: await call(2),
          falls,
          cores: navigator.hardwareConcurrency,
          isolated: crossOriginIsolated,
        }
      } finally {
        worker.terminate()
      }
    }, blocked)
    assert.equal(result.isolated, true)
    const expected = blocked || result.cores < 4 ? 1 : 4
    assert.deepEqual(result.first, {
      lanes: expected,
      address: 'oct4XmjKEd9A96KhoMX94zWJmd28dcPisbWGYWtad1dQ9v5',
    })
    assert.deepEqual(result.next, result.first)
    assert.equal(result.falls, expected === 4 ? 0 : 1)
    console.log('PASS terminal prover', expected, 'lanes, blocked =', blocked)
  }
  await check(false)
  await browser.page.context().route('**/parallel.mjs', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      headers: { 'Cross-Origin-Embedder-Policy': 'require-corp' },
      body: 'export default () => new Promise(()=>{})',
    }),
  )
  await check(true)
} finally {
  await browser?.context.close()
  rmSync(profile, { recursive: true, force: true })
}
