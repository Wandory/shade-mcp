import { funds, rpc, money, ether, usd } from './funds.js'
import { toHex, parseUnits } from 'viem'
import { mainnet, base, arbitrum } from 'viem/chains'

const networks = { eth: mainnet, base, arb: arbitrum }
const key = 'shade.native.'
const pending = (all = false) =>
  Object.keys(localStorage).filter(
    (k) => k.startsWith(key) && (all || !JSON.parse(localStorage[k]).archived),
  )
export function install({
  $,
  client,
  newDeposit,
  startFrom,
  erase,
  progress,
  labels,
  pendingExit,
  deliveredAmount,
  readWallet,
  near,
  reset,
  note,
  running,
  resumeAll,
  takeBack,
}) {
  let wallet,
    chain,
    paying = false,
    editing = false
  const selector = document.createElement('select')
  selector.style.cssText =
    'max-width:42vw;border:0;padding:9px;border-radius:10px;background:#e6eaf4;color:#192b49'
  selector.ariaLabel = 'Octra wallet'
  selector.add(new Option('Select Octra wallet', ''))
  selector.onfocus = () => {
    if (selector.length === 1 && !wallet)
      void refill().catch(() => note('Unlock Octra and try again.', 'warn'))
  }
  $('wallet').before(selector)
  const request = async ({ method, params = [] }) => {
    if (!wallet) throw Error('Select your Octra wallet first.')
    if (['eth_accounts', 'eth_requestAccounts'].includes(method))
      return [wallet.address]
    if (method === 'eth_chainId') return toHex(wallet.id)
    if (
      method === 'wallet_switchEthereumChain' &&
      Number(params[0].chainId) === wallet.id
    )
      return null
    if (
      [
        'eth_getBalance',
        'eth_call',
        'eth_gasPrice',
        'eth_estimateGas',
        'eth_blockNumber',
      ].includes(method)
    )
      return chain.request({ method, params })
    throw Error('Select a matching Octra wallet for this network.')
  }
  async function refill() {
    const list = await window.shadeWallets()
    selector.length = 1
    list.forEach((w, i) =>
      selector.add(new Option(w.name + ' · ' + w.chain, String(i))),
    )
    selector.onchange = async () => {
      if (paying) return
      reset()
      wallet = list[selector.value]
      if (!wallet) return
      chain = rpc(wallet)
      if ((await chain.getChainId()) !== wallet.id) {
        wallet = null
        return note('RPC chain mismatch', 'warn')
      }
      await readWallet(true)
    }
  }
  const checkWallet = (a, from) => {
    if (pending().length) throw Error('Check the pending ETH deposit first.')
    if (
      !wallet ||
      wallet.id !== networks[a.blockchain]?.id ||
      wallet.address.toLowerCase() !== from?.toLowerCase()
    )
      throw Error(
        'Connect a matching Ethereum, Base or Arbitrum signer in Octra.',
      )
  }
  async function send(tx, order) {
    if (paying) throw Error('Check Octra Approvals.')
    paying = selector.disabled = true
    note(
      'Review the deposit in Octra Approvals. Never approve a second payment.',
    )
    try {
      const result = await window.shadePay(wallet, tx, order)
      if (result.hash) return result.hash
      throw Object.assign(
        Error(
          result.rejected
            ? 'Payment rejected.'
            : 'Check Octra Approvals. Do not send twice.',
        ),
        { code: result.rejected ? 4001 : 0 },
      )
    } finally {
      paying = selector.disabled = false
    }
  }
  async function checkFunds(a, source, amount) {
    checkWallet(a, source)
    const result = await funds(wallet, a, amount, chain).catch(() => null)
    checkWallet(a, source)
    if (!result)
      throw Error('Cannot verify balance and wallet gas. Check your network.')
    if (result.problem)
      throw Error(result.problem + ' Max ' + money(result.maximum, a))
    return result.gas
  }
  function review({
    a,
    b,
    amount,
    dest,
    out,
    source,
    reserve,
    middle,
    loss,
    gasBudget,
    ethPrice,
  }) {
    const cost = (x) => money(x, ether(ethPrice))
    checkWallet(a, source)
    const dialog = document.createElement('dialog')
    dialog.style.cssText =
      'max-width:min(480px,95vw);padding:24px;border:0;border-radius:20px;overflow:auto'
    const body = document.createElement('div')
    body.style.cssText =
      'white-space:pre-line;overflow-wrap:anywhere;line-height:1.55'
    body.textContent = [
      'Review Shade deposit',
      amount +
        ' ' +
        a.symbol +
        usd(amount, a.price) +
        ' (' +
        a.blockchain +
        ') from ' +
        source,
      a.contractAddress || 'Native token',
      'Estimated payout ' +
        out +
        ' ' +
        b.symbol +
        usd(out, b.price) +
        ' (' +
        b.blockchain +
        ') to ' +
        dest,
      b.contractAddress || b.assetId,
      'Swap · Gas & relay ' + cost(middle.fee - middle.lp),
      'LP fee · wOCT/ETH ' + cost(middle.lp),
      'Ethereum deposit reserve ' + cost(reserve),
      'Extra wallet gas reserve ~' + cost(gasBudget),
      'Price impact ' +
        middle.impact +
        '% | Pool trading fees ' +
        middle.poolFee +
        '%',
      'Estimated total loss ' + loss.toFixed(2) + '%.',
      'Payout may change significantly. Up to two automatic retries may spend gas. Experimental. You could lose the entire amount.',
      'Keep this profile open. Local keys cannot be recreated from your Octra wallet. Review within 30 seconds.',
    ].join('\n')
    if (window.shadeConfirm)
      return window.shadeConfirm(body.textContent, {
        source,
        dest,
        amount,
        raw: String(parseUnits(amount, a.decimals)),
        from: a.blockchain,
        to: b.blockchain,
        input: a.symbol,
        output: b.symbol,
        token: a.contractAddress || null,
      })
    dialog.append(body)
    for (const [text, value] of [
      ['Cancel', 'cancel'],
      ['Request Octra approval', 'approve'],
    ]) {
      const button = document.createElement('button')
      button.textContent = text
      button.style.cssText =
        'background:#e6eaf4;padding:12px;border-radius:10px;margin:12px 6px 0 0'
      button.onclick = () => dialog.close(value)
      dialog.append(button)
    }
    document.body.append(dialog)
    return new Promise((resolve) => {
      dialog.onclose = () => {
        dialog.remove()
        resolve(dialog.returnValue === 'approve')
      }
      dialog.showModal()
    })
  }
  const active = new Set()
  async function watch(o) {
    if (active.has(o.id)) return
    active.add(o.id)
    const slot = key + o.id
    try {
      while (localStorage.getItem(slot)) {
        if (
          JSON.parse(localStorage[slot]).archived ||
          Date.now() > o.created + 2 * 3600000
        )
          return
        if (localStorage.getItem('veil.v4.' + o.id)) {
          localStorage.removeItem(slot)
          return
        }
        const balance = await client
          .getBalance({ address: o.req.recipient })
          .catch(() => null)
        if (!pending().includes(slot)) return
        if (balance !== null && balance >= BigInt(o.q.amountIn)) {
          if (running()) {
            await new Promise((r) => setTimeout(r, 5000))
            continue
          }
          await startFrom(o)
          localStorage.removeItem(slot)
          progress(o.id)
          return
        }
        await new Promise((r) => setTimeout(r, 10000))
      }
    } catch {
      note(
        'ETH deposit needs attention. Resume in Shade. Do not send again.',
        'warn',
      )
    } finally {
      active.delete(o.id)
    }
  }
  async function fund({ a, x, owner, dest, final, expected }) {
    checkWallet(a, owner)

    const id = crypto.randomUUID(),
      to = await newDeposit(id),
      amount = String(x)
    const o = {
      id,
      owner,
      a,
      nativeFunding: true,
      created: Date.now(),
      host: location.host,
      req: { recipient: to },
      q: { amountIn: amount, minAmountOut: amount },
      plan: {
        stage: 'in',
        market: true,
        dest,
        final,
        expected: String(expected),
      },
    }
    const slot = key + id
    localStorage.setItem(slot, JSON.stringify(o))
    try {
      o.hash = await send(
        { from: owner, to, value: toHex(x), chainId: '0x1' },
        { to, amount, until: Date.now() + 240000 },
      )
      localStorage.setItem(slot, JSON.stringify(o))
    } catch (e) {
      if (e.code === 4001) {
        localStorage.removeItem(slot)
        await erase(id)
      }
      throw e
    } finally {
      if (localStorage.getItem(slot)) void watch(o)
    }
    note('Waiting for ETH on Ethereum. Do not send again.')
  }
  function status() {
    const items = Object.keys(localStorage)
      .filter((k) => /^(veil\.v4\.|veil\.near\.|shade\.native\.)/.test(k))
      .map((k) => JSON.parse(localStorage[k]))
      .filter((o) => o && !o.continued && !o.automatic && !o.archived)
      .sort((a, b) => b.created - a.created)
    const j = items[0]
    if (!j) return 'No local routes.'
    if (j.step === 'done' && j.onward && !j.recovered && !pendingExit(j)) {
      const amount = deliveredAmount(j)
      if (
        amount &&
        /^[a-z0-9.]{1,24}$/i.test(j.onward.symbol) &&
        /^[a-z0-9 .-]{1,40}$/i.test(j.onward.network)
      )
        return (
          'Swap complete. Received ' +
          amount +
          ' ' +
          j.onward.symbol +
          ' on ' +
          j.onward.network +
          '.'
        )
    }
    if (j.step)
      return (
        pendingExit(j) ||
        (j.recovered ? 'Recovered' : labels[j.step]) ||
        'Check local history.'
      )
    if (localStorage.getItem(key + j.id))
      return 'Waiting for ETH deposit or local recovery. Do not send again.'
    const s = localStorage.getItem('veil.status.' + j.id)
    return (
      {
        PENDING_DEPOSIT: 'Waiting for the deposit.',
        KNOWN_DEPOSIT_TX: 'Deposit detected.',
        PROCESSING: 'NEAR Intents is converting the deposit.',
        REFUNDED: 'Incoming order refunded.',
        FAILED: 'Check the failed incoming order.',
        EXPIRED: 'Order expired. Check the provider before retrying.',
        SUCCESS: 'Deposit converted. Starting the private transfer.',
      }[s] || 'Check the incoming order and Octra Approvals.'
    )
  }
  async function enter(d, index, recipient, owner) {
    if (
      editing ||
      running() ||
      paying ||
      pending().length ||
      document.querySelector('dialog[open]')
    )
      throw Error()
    editing = true
    try {
      await refill()
      selector.value = String(index)
      await selector.onchange()
      if (wallet?.address !== owner) throw Error()
      await near.terminalDraft(d)
      $('recipient').value = recipient
      $('recipient').dispatchEvent(new Event('input'))
      await $('start').onclick()
      return $('msg').textContent
    } finally {
      editing = false
    }
  }
  const resume = () =>
    pending().forEach((k) => void watch(JSON.parse(localStorage[k])))
  const recovery = document.createElement('button')
  recovery.textContent = 'Pending ETH deposit'
  recovery.style.cssText =
    'padding:8px;color:#243960;background:#eef0f6;border-radius:10px'
  selector.before(recovery)
  function update() {
    recovery.hidden = !pending(true).length
  }
  update()
  setInterval(update, 2000)
  recovery.onclick = async () => {
    const slots = pending(true)
    const slot =
      slots.find((k) => !JSON.parse(localStorage[k]).archived) || slots[0]
    if (!slot || paying || running()) return
    const o = JSON.parse(localStorage[slot])
    const balance = await client.getBalance({ address: o.req.recipient })
    if (!balance && !o.archived) {
      if (
        confirm(
          'Stop watching the empty wallet ' +
            o.req.recipient +
            '? First reject any pending proposal in Octra. This will NOT cancel payment. Local recovery keys will be retained.',
        )
      ) {
        localStorage.setItem(slot, JSON.stringify({ ...o, archived: true }))
      }
      return
    }
    if (!balance || active.has(o.id)) {
      note(
        'Waiting for ETH. Check ' +
          o.req.recipient +
          ' and Octra Approvals. Do not send twice.',
        'warn',
      )
      return
    }
    if (
      !confirm(
        'Return ETH from ' +
          o.req.recipient +
          ' to the original wallet ' +
          o.owner +
          ' minus network gas? This links the wallets publicly.',
      )
    )
      return
    active.add(o.id)
    recovery.disabled = true
    try {
      await takeBack(o)
      localStorage.removeItem(slot)
      note('ETH returned.')
    } catch {
      note('Check the return transaction before trying again.', 'warn')
    } finally {
      active.delete(o.id)
      recovery.disabled = false
    }
  }
  window.shadeLocal = {
    enter,
    review,
    checkWallet,
    checkFunds,
    send,
    fund,
    status,
    request,
    async resume() {
      if (!running() && !editing && !paying) {
        resume()
        if (!pending().length && !document.querySelector('dialog[open]'))
          await resumeAll()
      }
    },
    refill,
    async draft(d) {
      if (
        editing ||
        running() ||
        paying ||
        pending().length ||
        document.querySelector('dialog[open]')
      )
        throw Error()
      editing = true
      try {
        if (d.owner && wallet?.address !== d.owner)
          throw Error('Select the matching Octra wallet first.')
        await near.terminalDraft(d)
      } finally {
        editing = false
      }
    },
  }
  resume()
  void refill().catch(() =>
    note('Unlock Octra and reopen Shade to load wallets.', 'warn'),
  )
  return { request }
}
