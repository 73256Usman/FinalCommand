'use strict'
// The ad blocker without a window: what it turns away, and how its lists stay up to date. Its work on real pages is in BrowserWindowChecks.cjs.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path')
const { Ads } = require('../app/ads.cjs')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-ads-')), old = path.join(dir, 'ad-lists.bin')
const on = (page) => ({ webContents: { getURL: () => page }, frame: { url: page } })
const LIST = '[Adblock Plus 2.0]\n' + '! filler\n'.repeat(120000) + '/kites/advert.js$script\n'
let bad = 0
const check = async (name, run) => { try { await run(); console.log('ok   ' + name) } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + e.stack) } }
;(async () => {
  await check('A site is what stands before its ending, and pages of this PC or the home network are none', () => {
    const a = new Ads({ folder: dir })
    for (const [u, s] of [['https://www.shop.co.uk/x', 'shop.co.uk'], ['http://news.example:8080/', 'news.example'], ['http://8.8.8.8/', '8.8.8.8'], ['http://localhost:3000/', ''], ['http://127.0.0.1/', ''], ['http://192.168.1.4/', ''], ['http://nas.local/', ''], ['http://nas:5000/', ''], ['http://[::1]:80/', ''], ['about:blank', ''], ['', ''], [undefined, '']]) assert.equal(a.site(u), s, u)
  })
  await check('An advert is turned away, and the page itself, other sites and a site without the blocker are not', async () => {
    const off = [], a = new Ads({ folder: dir, off: () => off, fresh: () => false }), url = 'https://static.example/ads/footer.js', page = on('https://www.news.example/')
    assert.equal(await a.blocks({ url: 'https://www.news.example/', resourceType: 'mainFrame', ...on('') }), false); assert(a.engine)
    assert.equal(await a.blocks({ url, resourceType: 'script', ...page }), true)
    assert.equal(await a.blocks({ url: 'https://static.example/app.js', resourceType: 'script', ...page }), false)
    assert.equal(await a.blocks({ url, resourceType: 'mainFrame', ...page }), false)
    assert.equal(await a.blocks({ url, resourceType: 'script', ...on('http://localhost:3000/') }), false)
    // A worker has no window, only the address it comes from.
    assert.equal(await a.blocks({ url, resourceType: 'script', referrer: 'https://news.example/' }), true)
    assert.equal(await a.blocks({ url, resourceType: 'script' }), false)
    off.push('news.example'); assert.equal(await a.blocks({ url, resourceType: 'script', ...page }), false)
    assert(!fs.existsSync(old))
  })
  await check('Robot checks, sign-ins, payments, reviews and questions about cookies reach the page, counters do not', async () => {
    const a = new Ads({ folder: dir, fresh: () => false }), page = on('https://shop.example/'); await a.start(); const blocked = (url) => a.blocks({ url, resourceType: /\.html|anchor|iframe|embed/.test(url) ? 'subFrame' : 'script', ...page })
    for (const u of ['www.google.com/recaptcha/api.js', 'www.google.com/recaptcha/api2/anchor?k=1', 'hcaptcha.com/1/api.js', 'challenges.cloudflare.com/turnstile/v0/api.js', 'geo.captcha-delivery.com/captcha/?x=1', 'accounts.google.com/gsi/client', 'accounts.google.com/gsi/iframe/select', 'appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js', 'connect.facebook.net/en_US/sdk.js', 'js.stripe.com/v3/', 'js.stripe.com/v3/elements-inner-card.html', 'www.paypal.com/sdk/js?client-id=1', 'cdn.cookielaw.org/scripttemplates/otSDKStub.js', 'consent.cookiebot.com/uc.js', 'widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js', 'www.youtube.com/embed/x', 'maps.googleapis.com/maps/api/js']) assert.equal(await blocked('https://' + u), false, u)
    for (const u of ['www.google-analytics.com/analytics.js', 'www.googletagmanager.com/gtm.js?id=1', 'securepubads.g.doubleclick.net/tag/js/gpt.js']) assert.equal(await blocked('https://' + u), true, u)
  })
  await check('Newer lists come from two fixed addresses, nothing is told there, and they are kept', async () => {
    const asked = [], get = async (url, how) => { asked.push([url, how.headers]); return { ok: true, text: async () => LIST } }
    const a = new Ads({ folder: dir, get }), d = { url: 'https://static.example/kites/advert.js', resourceType: 'script', ...on('https://news.example/') }
    await a.start(); assert.equal(await a.blocks(d), false); await a.renew()
    assert.deepEqual(asked, ['easylist', 'easyprivacy'].map((n) => [`https://easylist.to/easylist/${n}.txt`, { 'user-agent': 'app-setup' }]))
    assert.equal(await a.blocks(d), true); await a.renew(); assert.equal(asked.length, 2)
    const next = new Ads({ folder: dir, get }); await next.start(); assert.equal(await next.blocks(d), true); await next.renew(); assert.equal(asked.length, 2)
    // Four days later.
    fs.utimesSync(old, new Date(), new Date(Date.now() - 5 * 864e5)); const later = new Ads({ folder: dir, get }); await later.start(); await later.renew(); assert.equal(asked.length, 4)
  })
  await check('Where no newer lists are wanted, or something else comes back, the ones that are there stay', async () => {
    fs.rmSync(old); const d = { url: 'https://static.example/ads/footer.js', resourceType: 'script', ...on('https://news.example/') }
    let asked = 0
    for (const [fresh, get] of [[false, async () => asked++], [true, async () => ({ ok: true, text: async () => '<html>Sign in to the hotel network' })], [true, async () => ({ ok: true, text: async () => LIST.slice(0, 5000) })], [true, async () => ({ ok: false })], [true, async () => { throw Error('offline') }]]) {
      const a = new Ads({ folder: dir, fresh: () => fresh, get }); await a.start(); await a.renew(); assert.equal(await a.blocks(d), true); assert(!fs.existsSync(old))
    }
    assert.equal(asked, 0)
    fs.writeFileSync(old, 'half a file'); const a = new Ads({ folder: dir, fresh: () => false }); await a.start(); assert.equal(await a.blocks(d), true)
  })
  fs.rmSync(dir, { recursive: true, force: true })
  process.exitCode = bad ? 1 : 0
})()
