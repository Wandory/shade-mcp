import { networks } from './funds.js'

const decimal = (x) => x.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')

// One tool request can prepare exactly one deposit. Octra owns the signature.
export function proposalReview(d, recipient, valid = async () => true) {
  let details,
    summary,
    used = false,
    notified = false
  return {
    async capture(text, x) {
      if (
        details ||
        !x ||
        x.dest !== recipient ||
        x.from !== d.from.network ||
        x.to !== d.to.network ||
        x.input.toUpperCase() !== d.from.symbol ||
        x.output.toUpperCase() !== d.to.symbol ||
        decimal(x.amount) !== decimal(d.amount) ||
        !(await valid())
      )
        return false
      details = x
      summary = text
        .replace(' from ' + x.source, '')
        .replace(' Review within 30 seconds.', '')
      if (summary.toLowerCase().includes(x.source.toLowerCase())) {
        details = null
        return false
      }
      return true
    },
    async bind(wallet, order) {
      if (
        used ||
        !details ||
        networks[wallet.id] !== details.from ||
        wallet.address.toLowerCase() !== details.source.toLowerCase() ||
        order.amount !== details.raw ||
        (order.token || '').toLowerCase() !==
          (details.token || '').toLowerCase()
      )
        throw Error('Deposit differs from review')
      used = true
      if (!(await valid())) throw Error('Request expired')
      return {
        ...order,
        review:
          'Shade payout ' +
          d.to.symbol +
          ' (' +
          d.to.network +
          ') to ' +
          recipient +
          '. Deposit ' +
          d.amount +
          ' ' +
          d.from.symbol +
          ' (' +
          d.from.network +
          ').',
      }
    },
    message(id, until) {
      notified = true
      return [
        summary,
        'Octra Approvals #' + id + ' · pending owner approval.',
        'Verify the payout recipient in the reason. The deposit goes to a different address.',
        'Reject after ' + new Date(until).toISOString() + '.',
      ].join('\n')
    },
    submitted: () => notified,
  }
}
