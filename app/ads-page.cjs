'use strict'
// Runs beside every page of the browser. The lists hide places of adverts by their names, and there are far too many to try them all.
// So the page's own names are told to the app, each of them once. ads.cjs answers with a style.
const { ipcRenderer } = require('electron')
const known = new Set()
let fresh = null, due = 0
const note = (kind, name) => {
  if (!name || known.has(kind + name)) return
  known.add(kind + name);
  (fresh ??= { ids: [], classes: [], hrefs: [] })[kind].push(name)
}
const look = (e) => {
  note('ids', e.getAttribute('id'))
  for (const c of (e.getAttribute('class') || '').split(/\s+/)) note('classes', c)
  if (e.localName === 'a') note('hrefs', e.getAttribute('href'))
}
new MutationObserver((all) => {
  for (const m of all) {
    if (m.type === 'attributes') look(m.target)
    else for (const e of m.addedNodes) if (e.nodeType === 1) { look(e); e.querySelectorAll('[id], [class], a[href]').forEach(look) }
  }
  if (fresh) due ||= setTimeout(() => { ipcRenderer.send('fc-ads', fresh); fresh = null; due = 0 }, 50)
}).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['id', 'class', 'href'] })
