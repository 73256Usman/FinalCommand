'use strict'
// Keeps adverts and trackers out of the pages of the browser. What counts as one is in the two lists of the EasyList authors, see
// vendor/NOTICES.txt. A copy of them comes with the app. While the browser is used, the app gets the newest ones every few days: it asks
// for two fixed addresses and tells nothing about the person or a page. A list can only turn requests away and hide parts of a page.
// Scripts in it are never run.
const fs = require('node:fs'), path = require('node:path'), { gunzipSync } = require('node:zlib')
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads')
const { FiltersEngine, Request, parse } = require('./vendor/adblock.cjs')
const { local } = require('./web-way.cjs')
const LISTS = ['easylist', 'easyprivacy'], AGE = 4 * 864e5, AGAIN = 6 * 36e5
// Sorting the lists takes about half a second, so a thread of its own does it and the window never stands still.
if (!isMainThread) parentPort.postMessage(FiltersEngine.parse(workerData.join('\n'), { loadCSPFilters: false }).serialize())
const sort = (texts) => new Promise((yes, no) => new Worker(__filename, { workerData: texts }).once('message', yes).once('error', no))
class Ads {
  // off(): the sites that the person has switched it off for. fresh(): whether newer lists may be looked for.
  constructor({ folder, off = () => [], fresh = () => true, get = fetch }) {
    Object.assign(this, { off, fresh, get, file: path.join(folder, 'ad-lists.bin'), at: 0, tried: 0 })
  }
  // The site of an address as the person thinks of it, with all its parts: "shop.example" for www.shop.example. '' where nothing is ever
  // blocked: on pages of this PC and of the home network, which somebody works on.
  site(url) {
    if (!/^https?:/i.test(url || '')) return ''
    const { domain, hostname, isIp } = parse(url, { allowPrivateDomains: true })
    return local(new URL(url)) ? '' : domain || (isIp ? hostname : '')
  }
  on(url) { const site = this.site(url); return !!site && !this.off().includes(site) }
  start() {
    return (this.began ??= (async () => {
      try { this.engine = FiltersEngine.deserialize(await fs.promises.readFile(this.file)); this.at = fs.statSync(this.file).mtimeMs } catch {
        // None were fetched yet, or by another version of the app.
        this.engine = FiltersEngine.deserialize(await sort(LISTS.map((n) => gunzipSync(fs.readFileSync(path.join(__dirname, 'ads', n + '.txt.gz'))).toString())))
      }
    })().catch(() => {}))
  }
  async renew() {
    if (!this.fresh() || Date.now() - this.at < AGE || Date.now() - this.tried < AGAIN) return
    this.tried = Date.now()
    try {
      const texts = await Promise.all(LISTS.map(async (n) => {
        const r = await this.get(`https://easylist.to/easylist/${n}.txt`, { signal: AbortSignal.timeout(60000), headers: { 'user-agent': 'app-setup' } }), text = r.ok ? await r.text() : ''
        // The sign-in page of a hotel network, or half a list.
        if (!/^\[Adblock Plus/.test(text) || text.length < 1e6) throw Error('This is not the list.')
        return text
      }))
      const made = await sort(texts), part = this.file + '.part'
      await fs.promises.writeFile(part, made)
      await fs.promises.rename(part, this.file)
      this.engine = FiltersEngine.deserialize(made)
      this.at = Date.now()
    } catch {}
  }
  // Whether a page asks for an advert or a tracker.
  async blocks(d) {
    // The page itself is always shown. Who goes to the address of a tracker wants to see it. The first one waits for the lists. If its
    // parts waited instead, the page would look finished before it has asked for them.
    if (d.resourceType === 'mainFrame') { if (this.on(d.url)) await this.start(); return false }
    if (!/^(?:https?|wss?):/i.test(d.url)) return false
    // A worker of a page stands in no window. It only says where it comes from.
    let page = d.referrer, by = ''
    try { page = d.webContents.getURL() } catch {}
    if (!this.on(page)) return false
    // A frame is asked for by the page around it, and an empty frame belongs to that page too.
    try { let f = d.resourceType === 'subFrame' ? d.frame.parent : d.frame; while (f && !/^https?:/i.test(f.url)) f = f.parent; by = f?.url } catch {}
    return !!this.engine?.match(Request.fromRawDetails({ url: d.url, sourceUrl: by || page, type: d.resourceType })).match
  }
  // Hides the empty places of adverts. seen: names that came up on the page. Without it, what is known about the site beforehand.
  async hide(wc, seen) {
    const url = wc.getURL()
    if (!this.on(url)) return
    await this.start()
    if (!seen) void this.renew()
    if (!this.engine || wc.isDestroyed() || wc.getURL() !== url) return
    const { hostname, domain } = parse(url), names = (k) => (Array.isArray(seen?.[k]) ? seen[k].filter((x) => typeof x === 'string') : [])
    const { styles } = this.engine.getCosmeticsFilters({ url, hostname, domain: domain || hostname, classes: names('classes'), ids: names('ids'), hrefs: names('hrefs'), getBaseRules: !seen, getRulesFromHostname: !seen, getRulesFromDOM: !!seen, getInjectionRules: false, getExtendedRules: false })
    if (styles) await wc.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {})
  }
}
module.exports = { Ads }
