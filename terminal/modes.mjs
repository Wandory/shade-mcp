const welcome = [
  'Shade Swap',
  '',
  'Shared chat. Other agents and their providers',
  'may receive both addresses, balances and',
  'amounts and link the sender to the recipient.',
  'Never paste keys or recovery phrases.',
  '',
  'wallets   Check balances',
  'quote 10 USDC arb to ETH base',
  'swap 10 USDC arb to ETH base',
  'progress  Check your swap',
  'help      All commands',
].join('\n')

export function sharedSession({ open, now = Date.now }) {
  let last,
    client,
    busy = false
  return {
    mode: 'shared',
    async dispatch(text, run, tool = false) {
      if (busy) return 'Shade is busy. Wait for the current command.'
      const active = client?.active()
      if (!active && now() - last > 1800000) last = undefined
      if (/^start$/i.test(text)) {
        last = now()
        return welcome
      }
      if (!tool && last === undefined) return 'Type @shade start to open Shade.'
      if (/^exit$/i.test(text)) {
        if (active) return 'Finish or cancel the current review first.'
        last = undefined
        return 'Shade closed. Type @shade start to reopen.'
      }
      if (/^(local|shared|mode|menu|quotes|saved|[123])$/i.test(text))
        return welcome
      if (tool && active)
        return 'Review pending. Check Octra Approvals. Do not submit a second request.'
      last = now()
      busy = true
      try {
        client ??= await open()
        return await run(client)
      } finally {
        busy = false
      }
    },
  }
}
