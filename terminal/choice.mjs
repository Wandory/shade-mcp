import { options } from './handoffs.mjs'

// A TTY-only choice. No pin, paid reply or automatic renewal by default.
export async function chooseHandoffs(ask, connect) {
  const answer = await ask(
    'Enable Octra Handoffs for Claude and other agents? Requires an unlocked Circle and costs OCT. [y/N] ',
  )
  if (!/^y(es)?$/i.test(answer.trim())) return []
  let bus, status
  try {
    bus = await connect({ publish: true })
    status = await bus.call('cloud_status')
    options(['--handoffs', status.circle_id, status.address, '1'])
  } catch {
    return null
  } finally {
    bus?.stop()
  }
  const { circle_id: circle, address: owner } = status
  console.log(
    [
      'Circle ' + circle,
      'Owner ' + owner,
      'Shade will pin shade.md if needed. The pin, requests and replies each cost OCT.',
      'Your Circle and model providers may see amounts and addresses. Other agents acting as you can consume replies.',
      'The limit covers reply attempts only, for one hour. No automatic renewal. Payments still require approval.',
    ].join('\n'),
  )
  const count = (
    await ask(
      'Authorize the instruction pin and 1-10 paid reply attempts. Enter a number or press Enter to skip: ',
    )
  ).trim()
  if (!/^([1-9]|10)$/.test(count)) return []
  return ['--pin-shade', '--handoffs', circle, owner, count]
}
