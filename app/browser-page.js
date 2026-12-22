/* Runs inside a web page, in a world of its own that the page cannot see.
   Turns the page into short plain text with a number on everything that can be used. */
;(() => {
  if (globalThis.fcPage) return
  const ids = new WeakMap(), byId = new Map()
  let next = 1
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim()
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
  const id = (e) => {
    let n = ids.get(e)
    if (!n) {
      ids.set(e, (n = next++))
      byId.set(n, new WeakRef(e))
    }
    return n
  }
  const seen = (e) => {
    const s = getComputedStyle(e)
    if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false
    if (s.display === 'contents') return true
    const b = e.getBoundingClientRect()
    return b.width > 0 && b.height > 0 ? +s.opacity > 0.02 || !!e.matches('input,select,textarea') : s.overflow === 'visible'
  }
  const ROLE = { A: 'link', BUTTON: 'button', SELECT: 'choice', TEXTAREA: 'field', SUMMARY: 'button' }
  const ACT = 'button link checkbox radio switch tab menuitem menuitemcheckbox menuitemradio option combobox textbox searchbox slider spinbutton treeitem'.split(' ')
  // What belongs to the person alone: passwords, cards and one-time codes.
  const secret = (e) => {
    if (e.tagName !== 'INPUT' && e.tagName !== 'TEXTAREA') return false
    const all = [e.name, e.id, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].join(' ')
    return (
      e.type === 'password' ||
      /\b(?:cc-|one-time-code|(?:current|new)-password)/i.test(e.autocomplete || '') ||
      /pass(?:word|code|phrase|wort)|\bcvv\b|\bcvc\b|security code|card ?number|\biban\b|\bssn\b|social security|\botp\b|one.?time|verification code|2fa|two.?factor|authenticat\w+ code|\bpin\b/i.test(all)
    )
  }
  const kind = (e) => {
    const r = e.getAttribute('role')
    if (ACT.includes(r)) return r === 'textbox' || r === 'searchbox' ? 'field' : r === 'combobox' && e.tagName !== 'INPUT' ? 'choice' : r
    if (e.tagName === 'INPUT') {
      const t = e.type
      return t === 'hidden' ? '' : ['checkbox', 'radio', 'file'].includes(t) ? t : ['button', 'submit', 'reset', 'image'].includes(t) ? 'button' : 'field'
    }
    if (e.tagName === 'A' && !e.hasAttribute('href') && !e.onclick) return ''
    if (ROLE[e.tagName]) return ROLE[e.tagName]
    if (e.isContentEditable && !e.parentElement?.isContentEditable) return 'field'
    if (e.hasAttribute('onclick') || (e.tabIndex >= 0 && e.hasAttribute('tabindex') && getComputedStyle(e).cursor === 'pointer')) return 'button'
    return ''
  }
  // The text of a label without the choices of a list that stands inside it.
  const label = (l) => {
    if (!l.querySelector('select,textarea')) return l.innerText
    const c = l.cloneNode(true)
    c.querySelectorAll('select,textarea').forEach((x) => x.remove())
    return c.textContent
  }
  const option = (o) => clean(o.text) + (o.disabled || o.closest('optgroup')?.disabled ? ' (greyed out)' : '')
  const name = (e) => {
    const by = e.getAttribute('aria-labelledby')
    const said = by ? by.split(/\s+/).map((k) => e.getRootNode().getElementById?.(k)?.innerText || '').join(' ') : ''
    const own = /^(?:INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || e.isContentEditable
      ? [...(e.labels || [])].map(label).join(' ') || e.placeholder || (/^(?:submit|button|reset)$/.test(e.type) ? e.value : '') || e.name
      : e.innerText || e.querySelector('img[alt]')?.alt || e.querySelector('svg title')?.textContent
    return cut(clean(e.getAttribute('aria-label') || said || own || e.title || e.alt), 110)
  }
  const about = (e, k) => {
    let s = `[${id(e)}] ${k} "${name(e)}"`
    if (k === 'field') s += secret(e) ? (e.value ? ' (private, filled in)' : ' (private, only the person fills this in)') : ` = "${cut(clean(e.isContentEditable ? e.innerText : e.value), 90)}"`
    if (k === 'choice' && e.options) s += ` = "${clean(e.selectedOptions[0]?.text)}" of ${e.options.length}: ${cut([...e.options].slice(0, 60).map(option).join(' | '), 900)}`
    if (['checkbox', 'radio', 'switch'].includes(k)) s += (e.checked ?? e.getAttribute('aria-checked') === 'true') ? ' (on)' : ' (off)'
    if (e.getAttribute('aria-expanded') === 'true') s += ' (open)'
    if (e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-current')) s += ' (current)'
    if (e.disabled || e.getAttribute('aria-disabled') === 'true') s += ' (greyed out)'
    return s
  }
  const BLOCK = /^(?:P|DIV|SECTION|ARTICLE|LI|UL|OL|TR|TABLE|H[1-6]|HEADER|FOOTER|MAIN|NAV|ASIDE|FORM|FIELDSET|DL|DT|DD|PRE|BLOCKQUOTE|FIGURE|DETAILS|DIALOG|BR|HR)$/
  const SKIP = /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|HEAD|LINK|META|CANVAS|OBJECT|EMBED)$/i
  function lines() {
    const out = []
    let line = ''
    const end = () => {
      const t = clean(line)
      if (t) out.push(t)
      line = ''
    }
    // While a window lies over the page, only that window can be used.
    const over = [...document.querySelectorAll('dialog[open],[role=dialog][aria-modal=true],[role=alertdialog]')].filter(seen).at(-1)
    const walk = (n) => {
      if (n.nodeType === 3) return void (line += n.data)
      if (n.nodeType !== 1 || SKIP.test(n.tagName) || n.getAttribute('aria-hidden') === 'true' || !seen(n)) return
      const k = kind(n)
      if (k) {
        const s = about(n, k)
        // Many links in a row stay on one line. Everything else gets its own.
        if (k === 'link' && line.length < 400) line += ` ${name(n) || (n.querySelector('img,svg') ? '(picture)' : '(link)')}[${id(n)}]${/ \((?:open|current|greyed out)\)$/.exec(s)?.[0] || ''} `
        else { end(); out.push(s) }
        if (k !== 'link' && k !== 'button' && n.shadowRoot) for (const c of n.shadowRoot.childNodes) walk(c)
        return
      }
      const block = BLOCK.test(n.tagName)
      if (block) end()
      const h = /^H([1-6])$/.exec(n.tagName)
      if (h) line += '#'.repeat(+h[1]) + ' '
      if (n.tagName === 'LI') line += '- '
      if (n.tagName === 'IMG' && clean(n.alt)) line += ` (picture: ${cut(clean(n.alt), 120)}) `
      if (n.tagName === 'VIDEO' || n.tagName === 'AUDIO') line += ` (${n.tagName.toLowerCase()}${n.paused ? ', paused' : ', playing'}) `
      if (n.tagName === 'IFRAME') {
        let inner = null
        try { inner = n.contentDocument?.body } catch {}
        if (inner) walk(inner)
        else if (n.offsetWidth > 60 && n.offsetHeight > 30) line += ` (part from another site: ${cut(clean(n.title || new URL(n.src || location.href, location.href).host), 80)}) `
        return
      }
      const kids = n.shadowRoot ? n.shadowRoot.childNodes : n.tagName === 'SLOT' && n.assignedNodes().length ? n.assignedNodes({ flatten: true }) : n.childNodes
      if (n.tagName === 'PRE') { end(); for (const l of n.innerText.split('\n')) out.push(l.trimEnd()) }
      else for (const c of kids) walk(c)
      if (/^T[DH]$/.test(n.tagName)) line += ' | '
      if (block) end()
    }
    walk(over || document.body || document.documentElement)
    end()
    return { over: !!over, lines: out.filter((l, i) => l !== out[i - 1] && /[^\s|\-#]/.test(l)) }
  }
  const find = (n) => {
    const e = byId.get(+n)?.deref()
    return e?.isConnected ? e : null
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  globalThis.fcPage = {
    read: () => ({ title: document.title, url: location.href, top: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight, ...lines() }),
    // Settled means that nothing on the page changed for a moment.
    settle: (quiet = 350, most = 4000) =>
      new Promise((done) => {
        const end = () => { clearTimeout(a); clearTimeout(b); o.disconnect(); done(true) }
        let a = setTimeout(end, quiet)
        const b = setTimeout(end, most)
        const o = new MutationObserver(() => { clearTimeout(a); a = setTimeout(end, quiet) })
        o.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-expanded', 'disabled'] })
      }),
    // Where to click. Something lying on top of it is reported instead of being clicked by mistake.
    async at(n) {
      const e = find(n)
      if (!e) return { error: 'gone' }
      const say = about(e, kind(e) || 'part')
      if (e.disabled || e.getAttribute('aria-disabled') === 'true') return { error: 'disabled', say }
      e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      await wait(60)
      const b = [...e.getClientRects()].find((r) => r.width > 1 && r.height > 1) || e.getBoundingClientRect()
      let x = b.left + b.width / 2, y = b.top + b.height / 2
      let top = e.ownerDocument.elementFromPoint(x, y)
      while (top?.shadowRoot && top.shadowRoot.elementFromPoint(x, y) !== top) {
        const deeper = top.shadowRoot.elementFromPoint(x, y)
        if (!deeper) break
        top = deeper
      }
      const label = e.labels && [...e.labels].some((l) => l.contains(top))
      const free = !top || e.contains(top) || top.contains(e) || label
      for (let w = e.ownerDocument.defaultView; w !== window && w.frameElement; w = w.parent) {
        const f = w.frameElement.getBoundingClientRect()
        x += f.left; y += f.top
      }
      return { x, y, say, code: e.getAttribute('onclick') || '', name: name(e), kind: kind(e), secret: secret(e), covered: free ? '' : cut(clean(top.innerText || top.getAttribute('aria-label') || top.tagName.toLowerCase()), 80), link: e.closest('a')?.href || '', submit: e.type === 'submit' || (e.tagName === 'BUTTON' && !!e.form && e.type !== 'button') }
    },
    // A window that is hidden or minimised gets no mouse and no keys. So each one is watched for,
    // and done in the page itself when it did not arrive.
    watch(type) {
      const w = (globalThis.fcSeen = { [type]: false })
      const hear = (e) => { if (e.isTrusted) w[type] = true }
      const all = [window, ...[...document.querySelectorAll('iframe')].flatMap((f) => { try { return f.contentWindow.document ? [f.contentWindow] : [] } catch { return [] } })]
      for (const x of all) x.addEventListener(type, hear, { capture: true, once: true })
    },
    async arrived(type, ms = 400) {
      const w = globalThis.fcSeen
      if (!w) return true // Another page is here already, so it did arrive.
      for (const end = Date.now() + ms; !w[type] && Date.now() < end; ) await wait(20)
      return w[type]
    },
    press(n) {
      const e = find(n)
      if (!e) return false
      e.focus?.({ preventScroll: true })
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) e.dispatchEvent(new (t.startsWith('p') ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, composed: true, view: window }))
      e.click()
      return true
    },
    key(key) {
      let e = document.activeElement || document.body
      while (e.shadowRoot?.activeElement) e = e.shadowRoot.activeElement
      const go = e.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, composed: true }))
      if (go && key === 'Enter') {
        if (e.form && e.tagName !== 'TEXTAREA') e.form.requestSubmit(e.form.querySelector('[type=submit],button:not([type])') || undefined)
        else if (/^(?:A|BUTTON|SUMMARY)$/.test(e.tagName)) e.click()
      }
      if (go && key === ' ' && /^(?:BUTTON|INPUT|SUMMARY)$/.test(e.tagName)) e.click()
      e.dispatchEvent(new KeyboardEvent('keyup', { key, code: key, bubbles: true, composed: true }))
      return go
    },
    // Makes a field ready to be typed into, with the old text selected.
    ready(n) {
      const e = find(n)
      if (!e) return { error: 'gone' }
      if (secret(e)) return { error: 'private', say: about(e, 'field') }
      if (e.disabled || e.readOnly) return { error: 'disabled', say: about(e, 'field') }
      e.scrollIntoView({ block: 'center', behavior: 'instant' })
      e.focus()
      if (e.select && /^(?:INPUT|TEXTAREA)$/.test(e.tagName)) { try { e.select() } catch {} }
      else if (e.isContentEditable) getSelection().selectAllChildren(e)
      return { say: about(e, 'field'), type: e.type || '', direct: /^(?:date|time|month|week|datetime-local|color|range|number)$/.test(e.type || '') }
    },
    set(n, value) {
      const e = find(n)
      if (!e || secret(e)) return false
      const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value')
      own?.set ? own.set.call(e, value) : (e.value = value)
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
      return e.value
    },
    choose(n, want) {
      const e = find(n)
      if (!e?.options) return { error: e ? 'no list' : 'gone' }
      const w = clean(want).toLowerCase(), all = [...e.options]
      const o = all.find((x) => clean(x.text).toLowerCase() === w || x.value.toLowerCase() === w) || all.filter((x) => clean(x.text).toLowerCase().includes(w))
      const hit = Array.isArray(o) ? (o.length === 1 ? o[0] : null) : o
      if (!hit) return { error: 'no such choice', choices: all.slice(0, 40).map(option) }
      if (/greyed out/.test(option(hit))) return { error: 'greyed', say: clean(hit.text), choices: all.filter((x) => x.value && !/greyed out/.test(option(x))).slice(0, 40).map((x) => clean(x.text)) }
      hit.selected = true
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
      return { chosen: clean(hit.text) }
    },
    value: (n) => { const e = find(n); return e && !secret(e) ? clean(e.isContentEditable ? e.innerText : e.value) : null },
    scroll(to) {
      const box = [document.scrollingElement, ...document.querySelectorAll('main,[role=main],div,section')].filter((e) => e && e.scrollHeight > e.clientHeight + 40 && (e === document.scrollingElement || /auto|scroll/.test(getComputedStyle(e).overflowY))).sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] || document.scrollingElement
      const step = box.clientHeight * 0.85
      box.scrollTo({ top: to === 'top' ? 0 : to === 'bottom' ? box.scrollHeight : box.scrollTop + (to === 'up' ? -step : step), behavior: 'instant' })
      // A page that is not on the screen does not hear that it was scrolled.
      if (document.hidden || !document.hasFocus()) (box === document.scrollingElement ? document : box).dispatchEvent(new Event('scroll', { bubbles: true }))
      return { at: Math.round(box.scrollTop), of: box.scrollHeight - box.clientHeight }
    },
    // A form that is not complete does not send. The browser says why in a small bubble outside the page.
    missing(n) {
      const f = find(n)?.form
      return f && !f.noValidate && !f.checkValidity() ? [...f.elements].filter((e) => e.willValidate && !e.validity.valid && kind(e)).slice(0, 8).map((e) => `[${id(e)}] ${kind(e)} "${name(e)}": ${e.validationMessage}`) : []
    },
    // What a form is about to send, as a person would read it.
    filled(n) {
      const f = find(n)?.form
      const all = f ? [...f.elements].filter((e) => kind(e) && kind(e) !== 'button' && !e.disabled && (e.type !== 'radio' || e.checked)) : []
      return all.slice(0, 20).map((e) => {
        const k = kind(e), v = k === 'checkbox' ? (e.checked ? 'on' : 'off') : secret(e) ? (e.value ? '(private)' : '') : k === 'choice' ? (e.value ? clean(e.selectedOptions?.[0]?.text) : '') : clean(e.value)
        return { name: name(e) || k, value: cut(v, 120), empty: !v }
      })
    },
    // The button that a filled in form still waits for.
    unsent(n) {
      const f = find(n)?.form
      const b = f && [...f.elements].find((e) => (e.type === 'submit' || e.type === 'image') && seen(e))
      return b ? `[${id(b)}] button "${name(b)}"` : ''
    },
    options: (n) => { const e = find(n); return e?.tagName === 'SELECT' ? [...e.options].filter((o) => o.value && !/greyed out/.test(option(o))).slice(0, 40).map((o) => clean(o.text)) : null },
    // Optional cookies are turned down for the person, the way they would do it themselves.
    noCookies() {
      const e = [...document.querySelectorAll('button,[role=button],a')].find((e) => seen(e) && /^(?:(?:use |allow |accept )?(?:only )?(?:strictly )?(?:necessary|essential|required)(?: cookies)?(?: only)?|(?:reject|decline|refuse|deny)(?: all| optional| non-essential| cookies| all cookies)?|continue without (?:accepting|agreeing)|(?:alle )?ablehnen|nur notwendige(?: cookies)?|tout refuser|rechazar(?: todo)?)$/i.test(name(e)))
      let box = e
      for (let i = 0; box && i < 7 && !/cookie|consent|tracking/i.test(box.innerText || ''); i++) box = box.parentElement
      if (!box || box === document.body || !/cookie|consent|tracking/i.test(box.innerText || '')) return ''
      e.click()
      return name(e)
    },
    // The names a script on this page could have meant.
    ids: () => [...document.querySelectorAll('[id]')].map((e) => e.id).filter(Boolean).slice(0, 40),
    buttons: () => [...document.querySelectorAll('button,[role=button],[onclick],summary,input[type=button]')].filter((e) => seen(e) && kind(e) === 'button').map((e) => ({ n: id(e), name: name(e), form: !!e.form && e.type !== 'button', code: e.getAttribute('onclick') || '', off: !!e.disabled })),
    // Faults that can be seen without pressing anything.
    faults() {
      const all = [], list = (s) => [...document.querySelectorAll(s)]
      if (!document.querySelector('meta[name=viewport]')) all.push('There is no viewport line in the head, so phones show the page tiny: <meta name="viewport" content="width=device-width, initial-scale=1">')
      for (const e of list('img').filter((e) => e.complete && !e.naturalWidth && e.getAttribute('src')).slice(0, 5)) all.push('Picture does not load: ' + cut(e.getAttribute('src'), 120))
      for (const e of list('a[href^="#"]').filter((e) => e.hash.length > 1 && !document.getElementById(decodeURIComponent(e.hash.slice(1))) && !e.onclick).slice(0, 5)) all.push(`Link "${name(e)}" leads to ${e.hash}, which is not on the page`)
      const ids = list('[id]').map((e) => e.id), twice = [...new Set(ids.filter((x, i) => x && ids.indexOf(x) !== i))]
      if (twice.length) all.push('Used more than once as id: ' + twice.slice(0, 6).join(', '))
      const bare = list('input,select,textarea').filter((e) => kind(e) && kind(e) !== 'button' && seen(e) && !name(e))
      if (bare.length) all.push(bare.length + ' form fields have no label')
      return all
    },
    has: (text) => (document.body?.innerText || '').toLowerCase().includes(String(text).toLowerCase()),
  }
})()
