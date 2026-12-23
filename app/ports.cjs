'use strict'
// Some computers hand out every number from 1024 on as a free port. Browsers and fetch refuse a few of
// them, whatever answers there, so the app would seem not to start for no reason. Those are passed over.
const REFUSED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080])
// Lets a server listen on a free port that everything may open.
async function listen(server, host = '127.0.0.1', refused = REFUSED) {
  for (let go = 0; ; go++) {
    await new Promise((ok, bad) => {
      server.once('error', bad)
      server.listen(0, host, () => { server.off('error', bad); ok() })
    })
    const { port } = server.address()
    if (!refused.has(port) || go > 50) return port
    await new Promise((ok) => server.close(ok))
  }
}
async function free(host) {
  const s = require('node:net').createServer(), port = await listen(s, host)
  await new Promise((ok) => s.close(ok))
  return port
}
module.exports = { REFUSED, listen, free }
