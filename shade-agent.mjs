import { validate } from './terminal/mcp.mjs'
import { usd } from './terminal/funds.js'
import { route, estimateRoute, assets } from './terminal/quote.mjs'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { formatEther, parseEther, formatUnits } from 'viem'

const help = [
  'Shade Swap | Read only',
  'quote 0.01 ETH   Ethereum → Octra → Ethereum',
  'status           Check relay availability',
  'lp               Check the wOCT/ETH vault',
  'No transfers or signatures. Never paste keys or recovery phrases.',
].join('\n')

export async function service(path, body) {
  const response = await fetch('https://shadeswapp.xyz/service/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  if (!response.ok) throw Error()
  return response.json()
}

function uint(value) {
  if (typeof value !== 'string' || !/^\d{1,78}$/.test(value)) throw Error()
  return BigInt(value)
}

export async function answer(messages, request = service, terminal) {
  const last = messages?.at(-1)
  if (last?.role !== 'user' || typeof last.content !== 'string') return help
  let text = last.content.trim()
  // Octra CLI 0.6.4 may include chat history in the same user message.
  if (
    text.startsWith(
      'Recent conversation in this octra cli home chat (continue directly from this thread):',
    )
  ) {
    const parts = text.split('\n\nLatest user message:\n')
    if (parts.length !== 2) return help
    text = parts[1].trim()
  }
  if (terminal?.dispatch)
    return terminal.dispatch(text, (target) =>
      answer([{ role: 'user', content: text }], request, target),
    )
  const short = terminal && /^quote +(max|[0-9.]+) +eth$/i.test(text)
  const d = route(short ? text + ' eth to ETH eth' : text)
  if (d?.action === 'quote' && terminal?.quote)
    return terminal.quote(d, request)
  if (d?.amount === 'max' && !terminal)
    return 'Start the local Shade terminal to use max.'
  if (d?.action === 'quote') return estimateRoute(d, request)
  if (terminal) {
    if (terminal.command && /^(wallet |recipient |confirm |cancel$)/.test(text))
      return terminal.command(text)
    if (d?.action === 'swap') return terminal.draft(d)
    if (/^(wallets|progress|resume)$/i.test(text))
      return terminal[text.toLowerCase()]()
    if (!/^(status|lp|quote +[0-9.]+ +eth)$/i.test(text))
      return [
        'Shade Swap',
        'wallets / status / lp / progress / resume',
        'quote 10 USDC arb to ETH base',
        'quote max ETH eth to ETH base | swap max also supported',
        'swap 10 USDC arb to ETH base',
        terminal.command
          ? 'Shared chat. Other agents and providers may see payment details. Never paste keys.'
          : 'Enter the recipient only in Shade Private. Never paste secrets into chat.',
      ].join('\n')
  }
  if (/^status$/i.test(text))
    return (await request('ready')).enabled === true
      ? 'Shade relay enabled. Route availability depends on the quote.'
      : 'Shade relay disabled.'
  if (/^lp$/i.test(text)) {
    const [p, tokens] = await Promise.all([
      request('liquidity'),
      request === service ? assets().catch(() => []) : [],
    ])
    const price = tokens.find(
      (t) => t.assetId === 'nep141:eth.omft.near',
    )?.price
    if (
      ![p.balance, p.batch].every((x) => /^\d{1,60}(\.\d{1,18})?$/.test(x)) ||
      !Number.isSafeInteger(p.block)
    )
      throw Error()
    return [
      'wOCT/ETH | Ethereum block ' + p.block,
      'Vault balance ' + p.balance + ' ETH' + usd(p.balance, price),
      'Batch threshold ' + p.batch + ' ETH' + usd(p.batch, price),
      'Positions recorded ' + p.positions.length,
    ].join('\n')
  }
  const match = /^quote +(\d{1,18}(?:\.\d{1,18})?) +eth$/i.exec(text)
  if (!match || !parseEther(match[1])) return help
  const input = parseEther(match[1])
  const q = await request('quote', { input: String(input), liquidity: true })
  const r = q.result
  if (
    q.enabled !== true ||
    q.warning ||
    !r?.bridgeState ||
    r.bridgeState.reason ||
    r.bridgeState.paused
  )
    return 'Route unavailable. No payment started.'
  if (!Number.isSafeInteger(q.deadline) || q.deadline * 1000 <= Date.now())
    return 'Quote expired. Request a fresh quote.'
  const lp = uint(q.liquidityFee ?? '0'),
    fee = uint(q.fee),
    output = uint(r.output)
  if (
    fee >= input ||
    lp > fee ||
    !output ||
    ![r.impact, r.poolFee].every(Number.isFinite)
  )
    throw Error()
  return [
    'Ethereum → Octra → Ethereum | Estimate only',
    formatEther(input) + ' ETH in → ≈ ' + formatEther(output) + ' ETH out',
    'Swap · Gas & relay ' +
      formatEther(fee - lp) +
      ' ETH\nLP fee · wOCT/ETH ' +
      formatEther(lp) +
      ' ETH',
    'Octra reserve ' +
      formatUnits(uint(q.reserve), 6) +
      ' OCT | Pool trading fees ≈ ' +
      r.poolFee +
      '% | Price impact ' +
      r.impact +
      '%',
    'Quote expires ' + new Date(q.deadline * 1000).toISOString(),
    'Deposit gas is extra. Unused service reserves are not refunded. Payout can change significantly. No swap started.',
  ].join('\n')
}

async function callTool(name, args, terminal, request) {
  return terminal.dispatch(
    name,
    async (client) => {
      if (name === 'shade_wallets') return client.wallets()
      if (name === 'shade_progress') return client.progress()
      const { amount, fromToken, fromNetwork, toToken, toNetwork, recipient } =
        args
      const draft = name === 'shade_draft'
      const d = route(
        [
          draft ? 'swap' : 'quote',
          amount,
          fromToken,
          fromNetwork,
          'to',
          toToken,
          toNetwork,
        ].join(' '),
      )
      if (!d) throw Error()
      if (!draft) return client.quote(d, request)
      return client.proposal(d, recipient)
    },
    true,
  )
}
export function shadeServer(request = service, terminal) {
  const model = 'shade'
  return createServer({ requestTimeout: 10000 }, async (req, res) => {
    const tool =
      terminal?.dispatch &&
      terminal.basePath &&
      req.url === terminal.basePath + '/tools'
    res.setHeader('Cache-Control', 'no-store')
    if (
      req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
      req.headers.origin ||
      req.headers['sec-fetch-site'] ||
      req.method !== 'POST' ||
      (!tool &&
        req.url !== (terminal?.basePath || '/v1') + '/chat/completions') ||
      req.headers['content-type']?.split(';')[0] !== 'application/json'
    )
      return res.writeHead(403).end()
    let body
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 1048576) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      body = JSON.parse(Buffer.concat(chunks).toString())
      if (tool) {
        if (!validate(body.name, body.args)) return res.writeHead(400).end()
        const text = await callTool(
          body.name,
          body.args,
          terminal,
          request,
        ).catch(() => null)
        if (!text) return res.writeHead(503).end()
        return res
          .writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
          .end(text)
      }
      if (body.model !== model || !Array.isArray(body.messages) || body.stream)
        throw Error()
    } catch {
      return res.writeHead(400).end()
    }
    const content = await answer(body.messages, request, terminal).catch(
      () =>
        'Shade could not complete the request. Check the route and your unlocked Octra session. Check Approvals before retrying.',
    )
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        id: 'chatcmpl-' + randomUUID(),
        object: 'chat.completion',
        created: Math.floor(Date.now() / 1000),
        model,
        choices: [
          {
            index: 0,
            finish_reason: 'stop',
            message: { role: 'assistant', content },
          },
        ],
      }),
    )
  })
}

if (import.meta.main) {
  shadeServer().listen(47892, '127.0.0.1', () => {
    console.log(
      'Shade ready (read only). Keep this process running. Register once in another terminal:',
    )
    console.log(
      'octra agent add shade --type openai --url http://127.0.0.1:47892/v1 --model shade',
    )
  })
}
