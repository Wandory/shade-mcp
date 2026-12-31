import { randomBytes } from 'node:crypto'

// A draft spans several CLI requests. Only an explicit answer to the current
// prompt can advance it. The final signature always belongs to Octra.
export function dialogue(prefix) {
  let pending,
    response,
    latest = '',
    active = false
  function publish(text) {
    latest = text
    response?.(text)
    response = undefined
  }
  function next() {
    return new Promise((resolve) => {
      response = resolve
    })
  }
  function start(run) {
    if (active) return latest || 'Draft in progress.'
    active = true
    latest = ''
    const reply = next()
    Promise.resolve()
      .then(run)
      .then(
        (msg) =>
          publish(
            msg || 'Draft closed. Check progress before starting another.',
          ),
        () => publish('Review interrupted. Check Approvals before retrying.'),
      )
      .finally(() => {
        active = false
      })
    return reply
  }
  function ask(text, kind, code) {
    const command =
      kind === 'confirm'
        ? kind + ' ' + code
        : kind + ' <' + (kind === 'wallet' ? 'number' : 'address') + '>'
    const timeout = kind === 'confirm' ? 30000 : 120000
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending = undefined
        resolve('')
      }, timeout)
      timer.unref()
      pending = {
        kind,
        code,
        finish(value) {
          clearTimeout(timer)
          pending = undefined
          resolve(value)
        },
      }
      publish(
        text + '\n' + prefix + ' ' + command + ' or ' + prefix + ' cancel',
      )
    })
  }
  function command(text) {
    if (!pending)
      return active ? latest || 'Check progress.' : 'No pending prompt.'
    const [kind, value, extra] = text.split(' ')
    const cancel = text === 'cancel'
    if (
      !cancel &&
      (kind !== pending.kind ||
        !value ||
        extra !== undefined ||
        (kind === 'confirm' && value !== pending.code) ||
        (kind === 'wallet' && !/^[1-9][0-9]*$/.test(value)) ||
        (kind === 'recipient' && !/^[!-~]{1,256}$/.test(value)))
    )
      return latest
    const reply = next()
    latest = ''
    pending.finish(cancel ? '' : value)
    return reply
  }
  return {
    ask,
    command,
    start,
    publish,
    status: () => (active ? latest : ''),
    active: () => active,
  }
}
export const confirmationCode = () => randomBytes(4).toString('hex')
