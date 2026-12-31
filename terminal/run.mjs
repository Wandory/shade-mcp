import { proposalReview } from './proposal.mjs'
import { execFile } from 'node:child_process'
import { dialogue, confirmationCode } from './dialogue.mjs'
import { formatUnits } from 'viem'
import { assets, estimateRoute } from './quote.mjs'
import { endpoints, networks, portfolio, funds, money, ether } from './funds.js'
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { createInterface } from 'node:readline/promises'
import { randomBytes } from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'
import { connect, wallets, propose } from './octra.mjs'
import { shadeServer } from '../shade-agent.mjs'
import { rpcOrigins } from '../holdings.js'

const origin = 'https://shade-local.invalid'
const root = fileURLToPath(new URL('../.build/terminal/', import.meta.url))
const allowed = new Set([
  ...rpcOrigins,
  ...Object.values(endpoints),
  'https://octra.network',
  'https://relayer-002838819188.octra.network',
  'https://1click.chaindefuser.com',
])
export const paths = [
  process.env.CHROME,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
const clean = (x) =>
  stripVTControlCharacters(String(x)).replace(
    /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
    '',
  )
export async function companion({
  call,
  profile,
  headless = false,
  ask,
  mode,
  popup,
}) {
  const chat = mode === 'shared' ? dialogue('@shade') : null
  const prompt = chat?.ask || popup || ask
  function report(text) {
    if (chat) return chat.publish(text)
    if (popup) return popup(text)
    console.log(text)
  }
  const executablePath = paths.find((p) => p && existsSync(p))
  if (!executablePath)
    throw Error('Set CHROME to your local Chromium executable')
  mkdirSync(profile, { recursive: true, mode: 0o700 })
  const context = await chromium.launchPersistentContext(profile, {
    executablePath,
    headless,
    chromiumSandbox: true,
    serviceWorkers: 'block',
    viewport: null,
  })
  try {
    const page = context.pages()[0] || (await context.newPage())
    const trusted = ({ frame }) =>
      frame === page.mainFrame() && new URL(frame.url()).origin === origin
    let request
    const completed = new Set()
    await page.exposeBinding('shadeComplete', (source, id) => {
      if (!trusted(source) || !id || completed.has(id)) return
      completed.add(id)
      const title = 'Shade Swap'
      const body = 'Swap complete'
      const done = (error) => {
        if (error) console.warn('Desktop notification unavailable')
      }
      if (process.platform === 'win32') {
        const script = `
          $ErrorActionPreference = 'Stop'
          [Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime] > $null
          $xml = [Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom.XmlDocument,ContentType=WindowsRuntime]::new()
          $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>Shade Swap</text><text>Swap complete</text></binding></visual></toast>')
          $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
          [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($toast)`
        execFile(
          'powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-EncodedCommand',
            Buffer.from(script, 'utf16le').toString('base64'),
          ],
          { windowsHide: true, timeout: 10000 },
          done,
        )
      } else if (process.platform === 'darwin') {
        execFile(
          'osascript',
          [
            '-e',
            'display notification "Swap complete" with title "Shade Swap"',
          ],
          done,
        )
      } else execFile('notify-send', [title, body], done)
    })
    if (prompt)
      await page.exposeBinding(
        'shadeConfirm',
        async (source, text, details) => {
          if (!trusted(source)) return false
          if (request) return request.capture(clean(text), details)
          const code = confirmationCode()
          return (
            (await prompt(
              clean(text) +
                '\nType ' +
                code +
                ' to request approval, or cancel: ',
              'confirm',
              code,
            )) === code
          )
        },
      )
    await page.exposeBinding('shadeWallets', async (source) => {
      if (!trusted(source)) throw Error()
      return wallets(call)
    })
    await page.exposeBinding('shadePay', async (source, w, tx, order) => {
      if (!trusted(source)) throw Error()
      try {
        const pending = request
        if (pending) order = await pending.bind(w, order)
        return {
          hash: await propose(call, w, tx, order, (id) =>
            report(
              pending
                ? pending.message(id, order.until)
                : 'Review deposit #' + id + ' in Octra Approvals.',
            ),
          ),
        }
      } catch (e) {
        return { rejected: e.code === 4001 }
      }
    })
    await context.route('**/*', async (r) => {
      try {
        const req = r.request(),
          url = new URL(req.url())
        if (url.origin !== origin) {
          if (
            !allowed.has(url.origin) ||
            !['xhr', 'fetch', 'preflight', 'other'].includes(req.resourceType())
          )
            return r.abort()
          return r.continue()
        }
        if (url.pathname.startsWith('/service/')) {
          if (
            !/^\/service\/(ready|quote|market|prepare|relay|activity|liquidity)$/.test(
              url.pathname,
            )
          )
            return r.abort()
          const res = await fetch('https://shadeswapp.xyz' + url.pathname, {
            method: req.method(),
            headers: { 'Content-Type': 'application/json' },
            body: req.postDataBuffer() ?? undefined,
            redirect: 'error',
            signal: AbortSignal.timeout(94000),
          })
          return r.fulfill({
            status: res.status,
            contentType: 'application/json',
            body: await res.text(),
          })
        }
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
        if (
          !/^[a-zA-Z0-9._\/-]+$/.test(file) ||
          file.includes('..') ||
          file.startsWith('/')
        )
          return r.abort()
        return await r.fulfill({
          path: join(root, file),
          headers: {
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Cross-Origin-Embedder-Policy': 'require-corp',
            // Nested Emscripten workers cannot load through the intercepted
            // terminal origin. Select the single-thread engine before startup.
            'Permissions-Policy': 'cross-origin-isolated=()',
            'Content-Security-Policy':
              "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' " +
              [...allowed].join(' ') +
              "; img-src 'self' data:; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
            'Cache-Control': 'no-store',
          },
        })
      } catch {
        await r.abort().catch(() => {})
      }
    })
    if (!headless)
      page.on('dialog', async (dialog) => {
        if (dialog.type() !== 'confirm' || !process.stdin.isTTY)
          return dialog.dismiss()
        const owner = createInterface({
          input: process.stdin,
          output: process.stdout,
        })
        const code = randomBytes(3).toString('hex')
        try {
          console.log(clean(dialog.message()))
          if (
            (await owner.question(
              'Confirm in Shade by typing ' +
                code +
                ' or press Enter to cancel: ',
            )) === code
          )
            return await dialog.accept()
          await dialog.dismiss()
        } finally {
          owner.close()
        }
      })
    await page.goto(origin)
    await page.waitForFunction(() => !!window.shadeLocal, null, {
      timeout: 15000,
    })
    const label = (w) =>
      (/^[a-z0-9_.-]{1,32}$/i.test(w.name) ? w.name : 'Wallet') +
      ' (' +
      networks[w.id] +
      ')'
    let reviewing = false
    async function check(d, w, tokens) {
      const matches = tokens.filter(
        (t) =>
          t.blockchain === d.from.network &&
          t.symbol.toUpperCase() === d.from.symbol,
      )
      if (matches.length !== 1) throw Error()
      const t = matches[0]
      const f = await funds(w, t, d.amount)
      const eth = ether(
        tokens.find((x) => x.assetId === 'nep141:eth.omft.near')?.price,
      )
      const report = [
        label(w),
        'Balance ' + money(f.balance, t),
        'Wallet gas reserve ~' + money(f.gas, eth),
        'Max ' + money(f.maximum, t),
        f.problem,
      ]
        .filter(Boolean)
        .join('\n')
      return {
        ...f,
        amount: formatUnits(f.raw, t.decimals),
        report: clean(report),
      }
    }
    async function review(d, destination) {
      const list = await wallets(call)
      const choices = list
        .map((w, i) => ({ w, i }))
        .filter(({ w }) => networks[w.id] === d.from.network)
      if (!choices.length) return 'Add a matching signer in Octra Wallets.'
      if (destination && choices.length !== 1)
        return 'Multiple matching signers. Start the swap in Octra and choose a wallet.'
      const index =
        choices.length === 1
          ? choices[0].i
          : choices[
              Number(
                await prompt(
                  choices.map(({ w }, i) => i + 1 + ' ' + label(w)).join('\n') +
                    '\nWallet number: ',
                  'wallet',
                ),
              ) - 1
            ]?.i
      if (!list[index]) return 'Draft cancelled.'
      const result = await check(d, list[index], await assets()).catch(
        () => null,
      )
      if (!result) return 'Could not verify balance and gas. No order created.'
      if (result.problem) return result.report
      d = { ...d, amount: result.amount }
      const recipient =
        destination ||
        (
          await prompt(
            result.report +
              '\n' +
              d.amount +
              ' ' +
              d.from.symbol +
              ' to ' +
              d.to.symbol +
              ' (' +
              d.to.network +
              ')\n' +
              (mode === 'shared'
                ? 'Shared chat can expose both addresses to other agents.\n'
                : '') +
              'Payout address: ',
            'recipient',
          )
        ).trim()
      if (!recipient || !/^[!-~]{1,256}$/.test(recipient))
        return 'Draft cancelled.'
      const msg = await page.evaluate(
        ([d, index, recipient, owner]) =>
          window.shadeLocal.enter(d, index, recipient, owner),
        [d, index, recipient, list[index].address],
      )
      return clean(msg || 'Check progress and Approvals.')
    }
    const terminal = {
      mode,
      active: () => chat?.active() || reviewing,
      command: chat?.command,
      async quote(d, request) {
        const max = d.amount === 'max'
        const [tokens, list] = await Promise.all([
          assets(),
          wallets(call).catch(() => null),
        ])
        const matching = list?.filter((w) => networks[w.id] === d.from.network)
        const checks = await Promise.all(
          (matching || []).map((w) => check(d, w, tokens).catch(() => null)),
        )
        const info = !list
          ? 'Wallet unavailable. Balance not checked.'
          : !matching.length
            ? 'No signer on this network. Balance not checked.'
            : checks
                .map(
                  (f, i) =>
                    f?.report ??
                    label(matching[i]) + '\nCould not verify balance and gas.',
                )
                .join('\n\n')
        const privateReply =
          'Check Shade Private for balances and the max estimate.'

        if (max && (checks.length !== 1 || !checks[0] || checks[0].problem)) {
          const reason =
            info +
            (checks.length > 1
              ? '\nChoose a matching wallet with swap max.'
              : '')
          if (chat) return reason
          void report(reason)
          return privateReply
        }
        const quote = await estimateRoute(
          max ? { ...d, amount: checks[0].amount } : d,
          request,
          undefined,
          tokens,
        ).catch(() => 'Quote unavailable. Check the amount and route.')
        if (chat) return info + '\n\n' + clean(quote)
        void report(info + (max ? '\n\n' + clean(quote) : ''))
        if (max) {
          return privateReply
        }
        return (
          clean(quote) + '\nCheck Shade Private for balance and gas warnings.'
        )
      },
      async wallets() {
        const list = await wallets(call).catch(() => null)
        if (!list)
          return 'Unlock Octra in the same profile as Shade, then run @shade wallets again.'
        if (!list.length)
          return 'No EVM signers. Add an Ethereum, Base or Arbitrum signer in Octra.'
        await page.evaluate(() => {
          const s = document.querySelector('select[aria-label="Octra wallet"]')
          if (s?.length === 1) return window.shadeLocal.refill()
        })
        const tokens = await assets().catch(() => [])
        const reports = await Promise.all(
          list.map(async (w) => {
            const report = await portfolio(w, tokens).catch(
              () => 'Balances unavailable.',
            )
            return clean(label(w) + '\n' + report)
          }),
        )
        if (chat) return reports.join('\n\n')
        void report(reports.join('\n\n'))
        return 'Check Shade Private for wallet balances.'
      },
      async proposal(d, destination, valid) {
        if (!chat || chat.active() || !destination) throw Error()
        return chat.start(async () => {
          request = proposalReview(d, destination, valid)
          try {
            const result = await review(d, destination)
            if (request.submitted()) return result
            return result.startsWith('Add a matching') ||
              result.startsWith('Multiple matching')
              ? result
              : 'Could not verify the swap. Check balance, network, recipient and Octra Approvals before retrying.'
          } finally {
            request = undefined
          }
        })
      },
      async draft(d, destination) {
        if (!['eth', 'arb', 'base'].includes(d.from.network))
          return 'Octra signing supports Ethereum, Base and Arbitrum here.'
        try {
          if (chat) return chat.start(() => review(d, destination))
          if (prompt) {
            if (reviewing) return 'A local review is already open.'
            reviewing = true
            void review(d)
              .then(report, () =>
                report('Review interrupted. Check Approvals before retrying.'),
              )
              .finally(() => {
                reviewing = false
              })
            return 'Continue in Shade Private. No payment submitted.'
          }
          if (d.amount === 'max') {
            const matches = (await wallets(call)).filter(
              (w) => networks[w.id] === d.from.network,
            )
            if (matches.length !== 1)
              return 'Use the private TTY to choose one matching wallet for max.'
            const result = await check(d, matches[0], await assets())
            if (result.problem) return result.problem
            d = { ...d, amount: result.amount, owner: matches[0].address }
          }
          await page.evaluate((d) => window.shadeLocal.draft(d), d)
          await page.bringToFront()
          return 'Draft opened. Check the assets, choose a wallet and enter the recipient in the local Shade window. No payment submitted.'
        } catch {
          return 'Check the local Shade window. Close any open review and check the token pair.'
        }
      },
      progress: () =>
        chat?.status() || page.evaluate(() => window.shadeLocal.status()),
      async resume() {
        await page.bringToFront()
        await page.evaluate(() => window.shadeLocal.resume())
        return terminal.progress()
      },
    }
    return { context, page, terminal }
  } catch (e) {
    await context.close()
    throw e
  }
}

async function main() {
  const profile = resolve(homedir(), '.shade-swap', 'terminal')
  const tty = process.argv.includes('--tty')
  if (tty && (!process.stdin.isTTY || !process.stdout.isTTY))
    throw Error('Interactive terminal required')
  const mcp = await connect()
  const rl = tty
    ? createInterface({ input: process.stdin, output: process.stdout })
    : null
  let local
  try {
    local = await companion({
      call: mcp.call,
      profile,
      headless: tty,
      ask: tty ? (prompt) => rl.question(prompt) : null,
    })
    rl?.on('SIGINT', () => local.context.close())
    const server = shadeServer(undefined, local.terminal)
    const closed = once(local.context, 'close')
    server.listen(47892, '127.0.0.1')
    await once(server, 'listening')
    try {
      console.log(
        'Shade ready. Open Octra CLI and enter @shade help. Keep Shade running.',
      )
      let last
      const timer = setInterval(async () => {
        const current = await local.terminal.progress().catch(() => null)
        if (current && current !== last) console.log(clean(current))
        last = current
      }, 5000)
      local.context.once('close', () => clearInterval(timer))
      process.once('SIGINT', () => local.context.close())
      await closed
    } finally {
      server.close()
    }
  } finally {
    rl?.close()
    await local?.context.close()
    mcp.stop()
  }
}
if (import.meta.main) await main()
