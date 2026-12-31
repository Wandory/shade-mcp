import { money, ether, usd } from './funds.js'
import { formatUnits, parseUnits } from 'viem'
import { depositReserve } from '../deposit.js'
const aliases = {
  ethereum: 'eth',
  arbitrum: 'arb',
  robinhood: 'hood',
  optimism: 'op',
  polygon: 'pol',
  solana: 'sol',
  bitcoin: 'btc',
}
export function route(text) {
  const m =
    /^(quote|swap) +(max|\d{1,18}(?:\.\d{1,18})?) +([a-z0-9.]+) +([a-z0-9]+) +to +([a-z0-9.]+) +([a-z0-9]+)$/i.exec(
      text,
    )
  if (!m || (!/^max$/i.test(m[2]) && !/[1-9]/.test(m[2]))) return
  const token = (symbol, chain) => ({
    symbol: symbol.toUpperCase(),
    network: aliases[chain.toLowerCase()] ?? chain.toLowerCase(),
  })
  return {
    action: m[1].toLowerCase(),
    amount: m[2].toLowerCase(),
    from: token(m[3], m[4]),
    to: token(m[5], m[6]),
  }
}
async function json(url, body) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
    ...(body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  if (!res.ok) throw Error()
  return res.json()
}
export const assets = (api = json) =>
  api('https://1click.chaindefuser.com/v0/tokens')
export async function estimateRoute(
  d,
  service,
  api = json,
  tokens = undefined,
) {
  const url = 'https://1click.chaindefuser.com/v0/'
  tokens ??= await assets(api)
  function find(t) {
    const list = tokens.filter(
      (x) => x.blockchain === t.network && x.symbol.toUpperCase() === t.symbol,
    )
    if (
      list.length !== 1 ||
      !Number.isInteger(list[0].decimals) ||
      list[0].decimals < 0 ||
      list[0].decimals > 80
    )
      throw Error()
    return list[0]
  }
  const a = find(d.from),
    b = find(d.to),
    eth = 'nep141:eth.omft.near'
  if ((d.amount.split('.')[1]?.length || 0) > a.decimals) throw Error()
  async function dry(from, to, x) {
    const body = {
      dry: true,
      swapType: 'EXACT_INPUT',
      slippageTolerance: 300,
      originAsset: from,
      destinationAsset: to,
      amount: String(x),
      depositType: 'ORIGIN_CHAIN',
      recipientType: 'DESTINATION_CHAIN',
      refundType: 'ORIGIN_CHAIN',
      recipient: '0x' + 'ab'.repeat(20),
      refundTo: '0x' + 'cd'.repeat(20),
      deadline: new Date(Date.now() + 7200000).toISOString(),
    }
    const { quote: q, quoteRequest: r } = await api(url + 'quote', body)
    if (
      !r.dry ||
      r.originAsset !== from ||
      r.destinationAsset !== to ||
      q.amountIn !== body.amount ||
      !/^\d+$/.test(q.minAmountOut) ||
      BigInt(q.minAmountOut) <= 0n ||
      BigInt(q.amountOut) < BigInt(q.minAmountOut)
    )
      throw Error()
    return q
  }
  const raw = parseUnits(d.amount, a.decimals)
  const incoming =
    a.assetId === eth
      ? raw
      : BigInt((await dry(a.assetId, eth, raw)).minAmountOut)
  const gas = await api('https://ethereum-rpc.publicnode.com', {
    jsonrpc: '2.0',
    id: 1,
    method: 'eth_gasPrice',
    params: [],
  })
  const reserve = depositReserve(BigInt(gas.result))
  if (reserve <= 0n || incoming <= reserve) throw Error()
  const q = await service('quote', {
    input: String(incoming - reserve),
    liquidity: true,
  })
  if (
    q.enabled !== true ||
    q.warning ||
    !q.result?.bridgeState ||
    q.result.bridgeState.reason ||
    q.result.bridgeState.paused
  )
    throw Error()
  const out = BigInt(q.result.output)
  const received =
    b.assetId === eth ? out : BigInt((await dry(eth, b.assetId, out)).amountOut)
  if (received <= 0n || !(q.deadline * 1000 > Date.now())) throw Error()
  const lp = BigInt(q.liquidityFee || 0)
  const nativePrice = tokens.find((t) => t.assetId === eth)?.price
  const cost = (x) => money(x, ether(nativePrice))
  return [
    d.amount +
      ' ' +
      d.from.symbol +
      usd(d.amount, a.price) +
      ' (' +
      d.from.network +
      ') → Octra → ≈ ' +
      formatUnits(received, b.decimals) +
      ' ' +
      d.to.symbol +
      usd(formatUnits(received, b.decimals), b.price) +
      ' (' +
      d.to.network +
      ')',
    'Swap · Gas & relay ' +
      cost(BigInt(q.fee) - lp) +
      '\nLP fee · wOCT/ETH ' +
      cost(lp) +
      '\nDeposit reserve ' +
      cost(reserve),
    'Pool trading fees ≈ ' +
      Number(q.result.poolFee) +
      '% | Price impact ' +
      Number(q.result.impact) +
      '%',
    'Estimate only. Source wallet gas is extra. Final payout may differ significantly. No order created.',
  ].join('\n')
}
