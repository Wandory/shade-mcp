export function proofLanes(cores, memoryGB, shared) {
  return shared && cores >= 4 && memoryGB >= 8 ? 4 : 1
}

// The vault queues the other jobs. Only the current local calculation can be
// retried here. Terminate the old worker and ignore any late messages from it.
export function parallelWorker(
  fallback,
  {
    create = () => new Worker('/prover.mjs', { type: 'module' }),
    startupMs = 15000,
    calculationMs = 600000,
  } = {},
) {
  let worker,
    pending,
    timer,
    stopped = false,
    lanes = 4,
    ready = false
  const stop = () => {
    clearTimeout(timer)
    const old = worker
    worker = undefined
    old?.terminate()
  }
  const fail = () => {
    if (stopped) return
    stop()
    if (lanes === 1) {
      pending = undefined
      stopped = true
      return api.onerror()
    }
    lanes = 1
    ready = false
    fallback()
    if (pending) send()
  }
  const watch = () => {
    clearTimeout(timer)
    if (!ready || lanes === 4)
      timer = setTimeout(fail, ready ? calculationMs : startupMs)
  }
  const send = () => {
    try {
      if (!worker) {
        const active = create()
        worker = active
        active.onerror = active.onmessageerror = () => {
          if (worker === active) fail()
        }
        active.onmessage = (event) => {
          const data = event.data
          if (worker !== active || !pending || data.id !== pending.id) return
          if (data.ready) {
            ready = true
            watch()
            return
          }
          if (
            lanes === 4 &&
            (data.fatal || /bad_alloc|memory/i.test(data.error || ''))
          )
            return fail()
          clearTimeout(timer)
          pending = undefined
          api.onmessage(event)
        }
      }
      watch()
      worker.postMessage({ ...pending, lanes, jobs: 1, notifyReady: !ready })
    } catch {
      fail()
    }
  }
  const api = {
    postMessage(data) {
      if (pending || stopped) throw Error('Proof worker unavailable')
      pending = data
      send()
    },
    terminate() {
      stopped = true
      pending = undefined
      stop()
    },
  }
  return api
}
