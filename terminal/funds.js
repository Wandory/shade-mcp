import {
  createPublicClient,
  http,
  formatUnits,
  parseUnits,
  erc20Abi,
  encodeFunctionData,
} from 'viem'
import { estimateL1Fee } from 'viem/op-stack'
import { batch } from '../holdings.js'

export const networks = { 1: 'eth', 8453: 'base', 42161: 'arb' }
export const endpoints = {
  eth: 'https://ethereum-rpc.publicnode.com',
  base: 'https://base-rpc.publicnode.com',
  arb: 'https://arbitrum-one-rpc.publicnode.com',
}
export function rpc(w) {
  return createPublicClient({
    transport: http(endpoints[networks[w.id]], {
      timeout: 8000,
      retryCount: 0,
    }),
  })
}
export function usd(amount, price) {
  const n = Number(amount) * Number(price)
  if (!(price > 0) || !Number.isFinite(n)) return ' (USD unavailable)'
  return (
    ' (' +
    (n > 0 && n < 0.01
      ? '<$0.01'
      : n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })) +
    ')'
  )
}
export function money(raw, t) {
  const amount = formatUnits(raw, t.decimals)
  return amount + ' ' + t.symbol + usd(amount, t.price)
}
export const ether = (price) => ({ symbol: 'ETH', price, decimals: 18 })
export async function portfolio(w, tokens, c = rpc(w)) {
  const network = networks[w.id]
  if ((await c.getChainId()) !== w.id) throw Error()
  const assets = tokens.filter((t) => t.blockchain === network)
  const values = await batch(assets, network, w.address, (method, params) =>
    c.request({ method, params }),
  )
  const lines = assets
    .filter(
      (t) =>
        values.get(t.assetId) > 0n ||
        (!t.contractAddress && t.symbol === 'ETH'),
    )
    .map((t) =>
      values.has(t.assetId)
        ? money(values.get(t.assetId), t)
        : t.symbol + ' unavailable',
    )
  if (values.size < assets.length) lines.push('Some balances unavailable.')
  return lines.join('\n') || 'Balances unavailable.'
}
export function spendable(token, eth, balance, gas, amount) {
  const maximum = token.contractAddress ? balance : eth > gas ? eth - gas : 0n
  const raw = amount === 'max' ? maximum : parseUnits(amount, token.decimals)
  const problem =
    eth < gas
      ? 'Not enough ETH for wallet gas.'
      : !raw || raw > maximum
        ? 'Insufficient ' + token.symbol + ' after reserving wallet gas.'
        : ''
  return { maximum, raw, problem }
}
export async function funds(w, t, amount, c = rpc(w)) {
  if (
    networks[w.id] !== t.blockchain ||
    (!t.contractAddress && (t.symbol !== 'ETH' || t.decimals !== 18)) ||
    (amount.split('.')[1]?.length || 0) > t.decimals
  )
    throw Error()
  const account = w.address
  const [id, eth, price, tip, token] = await Promise.all([
    c.getChainId(),
    c.getBalance({ address: account, blockTag: 'pending' }),
    c.getGasPrice(),
    c
      .request({ method: 'eth_maxPriorityFeePerGas' })
      .then(BigInt)
      .catch(() => 1000000000n),
    t.contractAddress
      ? c.readContract({
          address: t.contractAddress,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [account],
          blockTag: 'pending',
        })
      : null,
  ])
  if (id !== w.id || price <= 0n || tip < 0n) throw Error()
  const balance = token ?? eth
  const raw = amount === 'max' ? balance : parseUnits(amount, t.decimals)
  // No deposit address exists yet. Estimate a transfer to a fresh EOA.
  const target = '0x' + 'ab'.repeat(20)
  const tx = t.contractAddress
    ? {
        to: t.contractAddress,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: 'transfer',
          args: [target, raw],
        }),
      }
    : { to: target, value: 1n }
  const estimate = await c.estimateGas({ account, ...tx }).catch(() => null)
  if (!estimate && eth > 0n && raw <= balance && raw > 0n) throw Error()
  const gasLimit = estimate ? (estimate * 12n) / 10n : 150000n
  const l1 =
    w.id === 8453
      ? await estimateL1Fee(c, {
          ...tx,
          ...(!t.contractAddress && { value: raw }),
          gas: gasLimit,
        })
      : 0n
  const gas = gasLimit * (2n * price + tip) + 2n * l1
  if (gas <= 0n) throw Error()
  return { gas, balance, eth, ...spendable(t, eth, balance, gas, amount) }
}
