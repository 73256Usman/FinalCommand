'use strict'
const states = new Set([
  'connected',
  'connecting',
  'failed',
  'waiting-credentials',
  'waiting-authorization',
  'closed',
  'disabled',
  'running',
  'enabled',
  'disconnected',
])
function accept(map, m) {
  const update = (kind, item) => {
    if (
      !states.has(item?.status) ||
      typeof item.name !== 'string' ||
      !/^[@a-zA-Z0-9_\-./]{1,160}$/.test(item.name)
    )
      return
    const id = kind + '/' + item.name
    if (['closed', 'disabled'].includes(item.status)) {
      map.delete(id)
      return
    }
    if (map.size >= 128 && !map.has(id)) return
    const label = item.name
      .split('/')
      .pop()
      .replace(/^dsh-(?:experimental-)?(?:connector-)?/i, '')
      .replace(/-bundle$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (x) => x.toUpperCase())
      .trim()
    if (!label || label === 'Plugin Market' || label === 'Client Ui Connectors') return
    map.set(id, {
      id,
      kind,
      label: item.name === 'lab' ? 'Text utilities' : label,
      status: item.status,
      count: Number.isSafeInteger(item.count) ? item.count : 0,
    })
  }
  if (m?.type === 'fc-mcp') update('connector', m)
  if (m?.type === 'fc-plugins' && Array.isArray(m.list)) {
    for (const k of [...map.keys()]) if (k.startsWith('plugin/')) map.delete(k)
    for (const item of m.list) update('plugin', item)
  }
}
module.exports = { accept }
