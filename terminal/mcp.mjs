import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const token = { type: 'string', pattern: '^[a-zA-Z0-9.]{1,24}$' }
const pair = {
  amount: { type: 'string', pattern: '^[0-9]{1,18}(\\.[0-9]{1,18})?$' },
  fromToken: token,
  fromNetwork: { type: 'string', enum: ['eth', 'arb', 'base'] },
  toToken: token,
  toNetwork: { type: 'string', pattern: '^[a-zA-Z0-9]{1,24}$' },
}
const specs = [
  [
    'shade_wallets',
    'Show Octra EVM signer balances for a requested Shade swap. This reveals balances to the model.',
    {},
  ],
  [
    'shade_quote',
    'Estimate a Shade swap via Octra with USD values and fees. Supply amount as a decimal string, fromToken, fromNetwork (eth, arb or base), toToken and toNetwork. No payment.',
    pair,
  ],
  [
    'shade_draft',
    'Prepare one Shade swap for human review only. Use only a recipient explicitly provided by the user. Never sign, confirm or pay. This creates a pending Octra proposal. Show the full review and proposal ID. Only the owner may approve in Octra Approvals.',
    {
      ...pair,
      recipient: { type: 'string', pattern: '^[a-zA-Z0-9:._-]{3,256}$' },
    },
  ],
  [
    'shade_progress',
    'Check the latest Shade route. Do not retry an uncertain payment.',
    {},
  ],
]
export const tools = specs.map(([name, description, properties]) => ({
  name,
  description,
  inputSchema: {
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  },
  annotations: { readOnlyHint: name !== 'shade_draft', destructiveHint: false },
}))
export function validate(name, args) {
  const schema = tools.find((t) => t.name === name)?.inputSchema
  if (
    !schema ||
    !args ||
    typeof args !== 'object' ||
    Array.isArray(args) ||
    Object.keys(args).length !== schema.required.length
  )
    return false
  return schema.required.every((k) => {
    const v = args[k],
      p = schema.properties[k]
    return (
      typeof v === 'string' &&
      !/[\r\n]/.test(v) &&
      (p.enum ? p.enum.includes(v) : new RegExp(p.pattern).test(v)) &&
      (k !== 'amount' || /[1-9]/.test(v))
    )
  })
}

async function invoke(name, args) {
  const root =
    process.argv[2] ||
    process.env.SHADE_MENU_HOME ||
    join(homedir(), '.shade-swap')
  const { path } = JSON.parse(
    readFileSync(join(root, 'octra-menu.json'), 'utf8'),
  )
  if (!/^\/[0-9a-f]{48}\/v1$/.test(path)) throw Error()
  const r = await fetch(
    'http://127.0.0.1:' +
      (process.env.SHADE_MENU_HOME && process.env.SHADE_TEST_PORT
        ? Number(process.env.SHADE_TEST_PORT)
        : 47902) +
      path +
      '/tools',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, args }),
      redirect: 'error',
      signal: AbortSignal.timeout(90000),
    },
  )
  if (!r.ok) throw Error()
  return r.text()
}
// Some clients emit fromChain/toChain even when the schema asks for Network.
// Reject ambiguous or extra fields. Never coerce amounts or recipients.
function normalize(name, input) {
  if (
    !['shade_quote', 'shade_draft'].includes(name) ||
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input)
  )
    return input
  const args = { ...input }
  for (const side of ['from', 'to']) {
    const key = side + 'Network',
      alias = side + 'Chain'
    if (Object.hasOwn(args, alias) && !Object.hasOwn(args, key)) {
      args[key] = args[alias]
      delete args[alias]
    }
    if (typeof args[key] === 'string') {
      const network = args[key].toLowerCase()
      args[key] =
        network === 'arbitrum'
          ? 'arb'
          : network === 'ethereum'
            ? 'eth'
            : network
    }
  }
  return args
}
export async function rpc(msg, call = invoke) {
  const { id, method, params } = msg || {}
  if (id === undefined) return
  const reply = { jsonrpc: '2.0', id }
  const fail = (code, message) => ({ ...reply, error: { code, message } })
  if (msg.jsonrpc !== '2.0') return fail(-32600, 'Invalid request')
  if (method === 'initialize')
    return {
      ...reply,
      result: {
        protocolVersion: [
          '2024-11-05',
          '2025-03-26',
          '2025-06-18',
          '2025-11-25',
        ].includes(params?.protocolVersion)
          ? params.protocolVersion
          : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'shade', version: '1.0.0' },
        instructions:
          'Use Shade only for explicit user requests. Shared chat and providers can link both addresses. Never approve transactions or ask for keys. Review in Octra.',
      },
    }
  if (method === 'ping') return { ...reply, result: {} }
  if (method === 'tools/list') return { ...reply, result: { tools } }
  if (method !== 'tools/call') return fail(-32601, 'Unknown method')
  const name = params?.name,
    args = normalize(name, params?.arguments ?? {})
  if (!validate(name, args))
    return fail(
      -32602,
      ['shade_quote', 'shade_draft'].includes(name)
        ? 'Invalid Shade arguments. Use strings for amount, fromToken, fromNetwork (eth, arb, base), toToken, toNetwork' +
            (name === 'shade_draft' ? ', recipient' : '') +
            '. Do not repeat the same request.'
        : 'Unknown Shade tool or invalid arguments',
    )
  try {
    return {
      ...reply,
      result: { content: [{ type: 'text', text: await call(name, args) }] },
    }
  } catch {
    return {
      ...reply,
      result: {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Shade unavailable. Check your unlocked Octra session and Octra Approvals before retrying.',
          },
        ],
      },
    }
  }
}
export async function stdio() {
  for await (const line of createInterface({ input: process.stdin })) {
    let result
    try {
      result = await rpc(JSON.parse(line))
    } catch {
      result = {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      }
    }
    if (result) process.stdout.write(JSON.stringify(result) + '\n')
  }
}

if (import.meta.main) await stdio()
