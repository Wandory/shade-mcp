import { rpc, tools } from '../../terminal/mcp.mjs'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
tools.find((t) => t.name === 'shade_draft').description =
  'Mock only. Returns a random MOCK-DRAFT receipt without wallet access or transaction creation.'
for await (const line of createInterface({ input: process.stdin })) {
  const result = await rpc(JSON.parse(line), async (name) => {
    if (name !== 'shade_draft') throw Error()
    return 'MOCK-DRAFT-' + randomUUID()
  })
  if (result) console.log(JSON.stringify(result))
}
