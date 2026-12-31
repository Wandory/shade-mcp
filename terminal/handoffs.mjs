import { validate } from './mcp.mjs'
import { route, estimateRoute } from './quote.mjs'
import { readFileSync } from 'node:fs'
export async function publishInstructions(call, { circle, owner }) {
  const s = await call('cloud_status')
  if (s.circle_id !== circle || s.address !== owner)
    throw Error(
      'Unlock the specified Octra circle and owner before publishing.',
    )
  const slot = 'shade.md'
  const body = readFileSync(
    new URL('./handoff-playbook.md', import.meta.url),
    'utf8',
  )
  const existing = await call('cloud_get_context', { slot })
  if (existing) {
    if (existing.body === body && existing.pinned && !existing.archived) return
    throw Error('Existing shade.md left unchanged.')
  }
  const result = await call('cloud_put_context', {
    slot,
    body,
    expected_rev: 0,
    pin: true,
    title: 'Shade swap tools',
    agent: 'shade',
  })
  if (!result?.ok) throw Error('Check Octra Memory before retrying.')
}

export function options(argv) {
  const i = argv.indexOf('--handoffs')
  if (i === -1) return
  const [circle, owner, count, ...extra] = argv.slice(i + 1)
  if (
    extra.length ||
    ![circle, owner].every((x) => /^oct[1-9A-HJ-NP-Za-km-z]{40,48}$/.test(x)) ||
    !/^([1-9]|10)$/.test(count)
  )
    throw Error(
      'Use --handoffs CIRCLE OWNER REPLIES (1-10). Replies spend OCT.',
    )
  return { circle, owner, limit: Number(count) }
}

export function parseTask(task, owner, start, now) {
  if (
    !task ||
    !Number.isSafeInteger(task.hid) ||
    task.hid <= 0 ||
    task.status !== 'open' ||
    task.private ||
    task.locked ||
    task.author !== owner ||
    task.to_agent !== 'shade' ||
    task.title !== 'Shade v1' ||
    typeof task.body !== 'string' ||
    task.body.length > 1024
  )
    return
  const t = Date.parse(task.created_at)
  if (!Number.isFinite(t) || t < start || t > now + 5000 || now - t > 120000)
    return
  try {
    const obj = JSON.parse(task.body)
    if (
      Object.keys(obj).length !== 2 ||
      !['shade_quote', 'shade_draft', 'shade_progress'].includes(obj.tool) ||
      !validate(obj.tool, obj.args)
    )
      return
    return obj
  } catch {}
}

export function worker({
  circle,
  owner,
  limit,
  call,
  execute,
  now = Date.now,
}) {
  const start = now(),
    seen = new Set()
  let busy = false,
    stopped = false
  const valid = () => !stopped && seen.size < limit && now() - start < 3600000
  async function matches() {
    const s = await call('cloud_status')
    return s.circle_id === circle && s.address === owner
  }
  async function tick() {
    if (!valid() || busy) return
    busy = true
    try {
      if (!(await matches())) return
      const { handoffs } = await call('cloud_list_handoffs', {
        status: 'open',
        to_agent: 'shade',
        limit: 25,
      })
      for (const row of handoffs) {
        if (seen.has(row.hid) || !parseTask(row, owner, start, now())) continue
        const get = () => call('cloud_get_handoff', { hid: row.hid })
        const task = await get()
        const spec = parseTask(task, owner, start, now())
        if (!spec || task.hid !== row.hid || task.body !== row.body || !valid())
          continue
        // Reserve before doing work. Never resend after an ambiguous RPC response.
        seen.add(task.hid)
        const stillOpen = async () => {
          const current = await get()
          return (
            !!parseTask(current, owner, start, now()) &&
            current.hid === task.hid &&
            current.body === task.body &&
            (await matches()) &&
            !stopped &&
            now() - start < 3600000
          )
        }
        let body
        try {
          body = await execute(spec, stillOpen)
        } catch {
          body = 'Shade unavailable. Check progress in Octra before retrying.'
        }
        if (!(await stillOpen())) return
        await call('cloud_complete_handoff', {
          hid: task.hid,
          status: 'done',
          agent: 'shade',
          summary: 'Shade response, not payment confirmation',
          body,
        })
        return
      }
    } finally {
      busy = false
    }
  }
  return {
    tick,
    valid,
    stop() {
      stopped = true
    },
  }
}

export async function executeTask(
  { tool, args },
  channel,
  service,
  estimate = estimateRoute,
  valid,
) {
  if (tool === 'shade_progress')
    return channel.dispatch(
      tool,
      async (client) => {
        const text = await client.progress()
        if (text.startsWith('Swap complete. Received ')) return 'Swap complete'
        return /^(No local routes\.|Waiting for ETH deposit or local recovery\. Do not send again\.|Deposit detected\.|Waiting for the deposit\.|Recovered|Swap complete|Delivering via NEAR Intents)$/.test(
          text,
        )
          ? text
          : 'Route status unavailable. Check Octra Approvals before retrying.'
      },
      true,
    )
  const { amount, fromToken, fromNetwork, toToken, toNetwork, recipient } = args
  const d = route(
    [
      tool === 'shade_quote' ? 'quote' : 'swap',
      amount,
      fromToken,
      fromNetwork,
      'to',
      toToken,
      toNetwork,
    ].join(' '),
  )
  if (!d) throw Error()
  if (tool === 'shade_quote') return estimate(d, service)
  return channel.dispatch(
    tool,
    (client) => client.proposal(d, recipient, valid),
    true,
  )
}
