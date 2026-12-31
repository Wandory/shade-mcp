import { createConnection } from 'node:net'
export function listening() {
  const port =
    process.env.SHADE_MENU_HOME && process.env.SHADE_TEST_PORT
      ? Number(process.env.SHADE_TEST_PORT)
      : 47902
  return new Promise((resolve, reject) => {
    const socket = createConnection(port, '127.0.0.1')
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', (error) =>
      error.code === 'ECONNREFUSED' ? resolve(false) : reject(error),
    )
  })
}
