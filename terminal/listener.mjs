import { createConnection, createServer } from 'node:net'
export function listening() {
  const port =
    process.env.SHADE_MENU_HOME && process.env.SHADE_TEST_PORT
      ? Number(process.env.SHADE_TEST_PORT)
      : 47902
  return new Promise((resolve, reject) => {
    const socket = createConnection(port, '127.0.0.1')
    // Some WSL loopback configurations silently drop probes to unused ports.
    // Verify that the port really is free before starting another adapter.
    socket.setTimeout(1500, () => {
      socket.destroy()
      const probe = createServer()
      probe.once('error', (error) =>
        error.code === 'EADDRINUSE' ? resolve(true) : reject(error),
      )
      probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(false)))
    })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', (error) =>
      error.code === 'ECONNREFUSED' ? resolve(false) : reject(error),
    )
  })
}
