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
  // What has its place in the page and only fades in on scrolling counts as well. Closed menus and layers lie outside of it.
  // The body can have no height at all, as on YouTube, because everything in it is placed freely. It never cuts anything off: its scroll bar belongs to the window.
  const seen = (e) => {
    const s = getComputedStyle(e)
    if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false
    if (s.display === 'contents') return true
    const b = e.getBoundingClientRect()
    return b.width > 0 && b.height > 0 ? +s.opacity > 0.02 || !!e.matches('input,select,textarea') || !/absolute|fixed/.test(s.position) : s.overflow === 'visible' || e === document.body
  }
  const ROLE = { A: 'link', BUTTON: 'button', SELECT: 'choice', TEXTAREA: 'field', SUMMARY: 'button' }
  const ACT = 'button link checkbox radio switch tab menuitem menuitemcheckbox menuitemradio option combobox textbox searchbox slider spinbutton treeitem'.split(' ')
  // What belongs to the person alone: passwords, cards and one-time codes.
  const secret = (e) => {
    if (e.tagName !== 'INPUT' && e.tagName !== 'TEXTAREA') return false
    let all = [e.name, e.id, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].join(' ')
    // Beside a city, "PIN code" is the postal code, as in India.
    if (/\bpin.?code\b/i.test(all) && !/card|bank|atm/i.test(all) && [...(e.form?.elements || [])].some((x) => x !== e && /(?<![a-z])(?:city|town|street|district)(?![a-z])/i.test([x.name, x.id, x.placeholder, x.labels?.[0]?.innerText].join(' ')))) all = all.replace(/\bpin.?code\b/gi, '')
    return (
      e.type === 'password' ||
      /\b(?:cc-|one-time-code|(?:current|new)-password)/i.test(e.autocomplete || '') ||
      /pass(?:word|code|phrase|wort)|\bcvv\b|\bcvc\b|security code|card ?number|\biban\b|\bssn\b|social security|\botp\b|(?<![a-z])one.?time|verification code|2fa|two.?factor|authenticat\w+ code|\bpin\b/i.test(all)
    )
  }
  // Many pages hang a click on a plain box, and only the hand over it tells. A box that holds other parts stays what it is, and so does a table, except for a day or a sign in it.
  const hand = (e) => {
    if (/^(?:LABEL|TR|UL|OL|DL|TABLE|TBODY|FORM|SECTION|MAIN|BODY|HTML)$/.test(e.tagName) || !e.parentElement || getComputedStyle(e).cursor !== 'pointer' || getComputedStyle(e.parentElement).cursor === 'pointer') return false
    return (e.tagName !== 'TD' || clean(e.innerText).length < 3) && !e.querySelector('a,button,input,select,textarea,label,[role],[onclick],[tabindex]')
  }
  const kind = (e) => {
    const r = e.getAttribute('role')
    if (ACT.includes(r)) return r === 'textbox' || r === 'searchbox' ? 'field' : r === 'combobox' && e.tagName !== 'INPUT' ? 'choice' : r
    if (e.tagName === 'INPUT') {
      const t = e.type
      return t === 'hidden' ? '' : ['checkbox', 'radio', 'file'].includes(t) ? t : ['button', 'submit', 'reset', 'image'].includes(t) ? 'button' : 'field'
    }
    if (ROLE[e.tagName] && !(e.tagName === 'A' && !e.hasAttribute('href') && !e.onclick)) return ROLE[e.tagName]
    if (e.isContentEditable && !e.parentElement?.isContentEditable) return 'field'
    if (e.hasAttribute('onclick') || (e.tabIndex >= 0 && e.hasAttribute('tabindex') && getComputedStyle(e).cursor === 'pointer')) return 'button'
    return hand(e) ? 'button' : ''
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
    // A star or a cross alone says nothing. The note that a person sees over it does.
    const sign = clean(own), told = e.getAttribute('aria-label') || said
    return cut(clean(told || (e.title && !/[\p{L}\p{N}]/u.test(sign) ? e.title : own) || e.title || e.alt), 110)
  }
  // Many buttons can carry the same word. Then the row it stands in tells which one it is.
  let twins = null
  const alike = () => {
    if (twins) return twins
    twins = new Map()
    for (const e of document.querySelectorAll('button,a,input,select,textarea,[role=button],[role=link],[role=checkbox],[onclick]')) if (kind(e) && seen(e)) { const k = kind(e) + name(e); twins.set(k, (twins.get(k) || 0) + 1) }
    setTimeout(() => (twins = null), 0)
    return twins
  }
  const place = (e, k) => {
    const own = name(e)
    if (k === 'radio' || (alike().get(k + own) || 0) < 2) return ''
    for (let p = e.parentElement, i = 0; p && p !== document.body && i < 7; p = p.parentElement, i++) {
      const t = clean([...p.querySelectorAll('button,[role=button],select')].reduce((s, b) => s.replace(clean(b.innerText) || '\u0000', ' '), clean(p.innerText)))
      if (t && t.toLowerCase() !== own.toLowerCase()) return [...p.querySelectorAll(e.tagName)].filter((x) => x !== e && kind(x) === k && name(x) === own).length ? '' : ` for "${cut(t, 60)}"`
    }
    return ''
  }
  const about = (e, k) => {
    let s = `[${id(e)}] ${k} "${name(e)}"${place(e, k)}`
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
    const over = [...document.querySelectorAll('dialog:modal,[role=dialog][aria-modal=true],[role=alertdialog][aria-modal=true]')].filter((e) => seen(e) && +getComputedStyle(e).opacity > 0.02).at(-1)
    const walk = (n) => {
      if (n.nodeType === 3) return void (line += n.data)
      if (n.nodeType !== 1 || SKIP.test(n.tagName) || n.getAttribute('aria-hidden') === 'true' || !seen(n)) return
      // Its words stay text like any other, with the number behind them, so that a list of such boxes can still be read and added up.
      const k = kind(n), soft = k === 'button' && !n.matches('button,summary,input,[role],[onclick],[tabindex]') && clean(n.innerText), from = out.length
      if (k && !soft) {
        const s = about(n, k)
        // Many links in a row stay on one line. Everything else gets its own.
        if (k === 'link' && line.length < 400) line += ` ${name(n) || (n.querySelector('img,svg') ? '(picture)' : '(link)')}[${id(n)}]${/ \((?:open|current|greyed out)\)$/.exec(s)?.[0] || ''} `
        else { end(); out.push(s) }
        if (k !== 'link' && k !== 'button' && n.shadowRoot) for (const c of n.shadowRoot.childNodes) walk(c)
        return
      }
      // A box can be hidden behind a drawn one. Then its label is what a person clicks.
      const box = n.tagName === 'LABEL' && n.control
      if (box && /^(?:checkbox|radio)$/.test(box.type) && !seen(box)) { end(); out.push(about(box, box.type)); if (clean(n.innerText).length <= 110) return }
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
      if (soft && (clean(line) || out.length === from)) line += `[${id(n)}] `
      else if (soft) out[out.length - 1] += `[${id(n)}]`
      if (/^T[DH]$/.test(n.tagName)) line += ' | '
      if (block) end()
    }
    walk(over || document.body || document.documentElement)
    end()
    // What stands behind the other tabs of a page is there already, only not shown.
    if (!over) for (const l of document.querySelectorAll('[role=tablist]')) {
      const tabs = [...l.querySelectorAll('[role=tab]')], panels = [...document.querySelectorAll('[role=tabpanel]')]
      if (!seen(l) || !panels.length) continue
      tabs.forEach((t, i) => {
        const p = (t.getAttribute('aria-controls') && document.getElementById(t.getAttribute('aria-controls'))) || panels.find((x) => t.id && x.getAttribute('aria-labelledby') === t.id) || (panels.length === tabs.length ? panels[i] : null)
        const said = p && !seen(p) ? clean(p.textContent) : ''
        if (said) out.push(`(behind the tab "${name(t)}") ${cut(said, 900)}`)
      })
    }
    return { over: !!over, lines: out.filter((l) => /[^\s|\-#]/.test(l)) }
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
      const spot = e.getClientRects().length ? e : e.labels?.[0] || e
      spot.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      await wait(60)
      const b = [...spot.getClientRects()].find((r) => r.width > 1 && r.height > 1) || spot.getBoundingClientRect()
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
    // Puts files into a field for them, as if the person had picked them.
    give(n, files) {
      const e = find(n)
      if (!e) return { error: 'gone' }
      if (e.disabled) return { error: 'disabled', say: about(e, 'file') }
      if (files.length > 1 && !e.multiple) return { error: 'one' }
      const all = new DataTransfer()
      for (const f of files) all.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }))
      e.files = all.files
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
      return { names: [...e.files].map((x) => x.name) }
    },
    choose(n, want) {
      const e = find(n)
      const w = clean(want).toLowerCase()
      // A choice made of round buttons or boxes is chosen by pressing the right one.
      if (e && ['radio', 'checkbox', 'switch'].includes(kind(e))) {
        const group = e.type === 'radio' && e.name ? [...(e.form || document).querySelectorAll('input[type=radio]')].filter((x) => x.name === e.name) : [e]
        // "10" means "10 pieces" and not "100 pieces". Of several that fit, only the one with the given number is taken.
        const whole = new RegExp('(?<![\\p{L}\\p{N}])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'u')
        const fits = (f) => { const all = w ? group.filter((x) => f(name(x).toLowerCase())) : []; return all.includes(e) ? e : all.length > 1 ? 'several' : all[0] }
        const hit = fits((x) => x === w) || fits((x) => whole.test(x)) || fits((x) => x.includes(w)) || (group.length === 1 || !w || /^(?:on|yes|true|1|x|checked)$/.test(w) ? e : null)
        if (!hit || hit === 'several') return { error: 'no such choice', choices: group.map(name) }
        const on = hit.checked ?? hit.getAttribute('aria-checked') === 'true'
        // Without a word a box is switched over, as a click would do.
        const off = /^(?:off|no|false|0|unchecked|none)$/.test(w) || (!w && on && hit.type !== 'radio')
        return { press: on === off ? id(hit) : 0, chosen: name(hit) + (off ? ' (off)' : ' (on)') }
      }
      if (!e?.options) return { error: e ? 'no list' : 'gone' }
      const all = [...e.options]
      const o = all.find((x) => clean(x.text).toLowerCase() === w || x.value.toLowerCase() === w) || all.filter((x) => clean(x.text).toLowerCase().includes(w))
      const hit = Array.isArray(o) ? (o.length === 1 ? o[0] : null) : o
      if (!hit) return { error: 'no such choice', choices: all.slice(0, 40).map(option) }
      if (/greyed out/.test(option(hit))) return { error: 'greyed', say: clean(hit.text), choices: all.filter((x) => x.value && !/greyed out/.test(option(x))).slice(0, 40).map((x) => clean(x.text)) }
      hit.selected = true
      e.dispatchEvent(new Event('input', { bubbles: true }))
      e.dispatchEvent(new Event('change', { bubbles: true }))
      return { chosen: clean(hit.text) }
    },
    what: (n) => { const e = find(n); return e && { kind: kind(e), name: name(e) || kind(e), typed: kind(e) === 'choice' && !e.options && e.isContentEditable } },
    now: (n) => { const e = find(n), k = e && kind(e); return !e ? 'gone' : secret(e) ? '(private)' : k === 'radio' || k === 'checkbox' || k === 'switch' ? ((e.checked ?? e.getAttribute('aria-checked') === 'true') ? 'on' : 'off') : '"' + cut(clean(e.options ? e.selectedOptions[0]?.text : e.isContentEditable ? e.innerText : e.value), 90) + '"' },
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
    // What a person would look over once more before pressing the button: everything that is empty, open or ticked.
    before(n) {
      const f = find(n)?.form
      if (!f) return null
      const all = [...f.elements].filter((e) => kind(e) && kind(e) !== 'button' && !e.disabled && seen(e))
      if (all.length < 2 || all.some(secret)) return null
      const rows = [], done = new Set()
      let open = 0
      for (const e of all) {
        const k = kind(e), need = e.required ? ', required' : ''
        if (k === 'radio') {
          if (done.has(e.name)) continue
          done.add(e.name)
          const g = all.filter((x) => x.type === 'radio' && x.name === e.name), on = g.find((x) => x.checked)
          if (!on) open++
          rows.push(`${clean(e.closest('fieldset')?.querySelector('legend')?.innerText) || e.name}: ${on ? name(on) : 'NOTHING CHOSEN' + need + ', possible: ' + g.map((x) => `[${id(x)}] ${name(x)}`).join(' | ')}`)
        } else if (k === 'checkbox' || k === 'switch') { open++; rows.push(`[${id(e)}] ${name(e)}: ${(e.checked ?? e.getAttribute('aria-checked') === 'true') ? 'on' + (e.checked && e.defaultChecked ? ' (the page had ticked this by itself; if the person does not want it, choose it with text "off")' : '') : 'off'}`) }
        else {
          const v = k === 'choice' ? (e.value ? clean(e.selectedOptions?.[0]?.text) : '') : k === 'file' ? [...e.files].map((x) => x.name).join(', ') : clean(e.isContentEditable ? e.innerText : e.value)
          if (!v) open++
          rows.push(`[${id(e)}] ${name(e) || k}: ${v ? '"' + cut(v, 90) + '"' : 'EMPTY' + need}`)
        }
      }
      return open ? rows.slice(0, 40) : null
    },
    // Boxes and open choices of a form that nobody has decided yet.
    undecided(n) {
      const f = find(n)?.form, out = [], done = new Set()
      for (const e of f ? f.elements : []) {
        const k = kind(e)
        if (e.disabled || !k || !seen(e) || secret(e)) continue
        if (k === 'checkbox') { if (e.checked === e.defaultChecked) out.push({ n: id(e), kind: 'box', name: cut(name(e), 160), now: e.checked ? 'on' : 'off' }) }
        else if (k === 'radio' && !done.has(e.name)) {
          done.add(e.name)
          const g = [...f.elements].filter((x) => x.type === 'radio' && x.name === e.name && !x.disabled && seen(x))
          if (!g.some((x) => x.checked)) out.push({ n: id(e), kind: 'one', name: cut(clean(e.closest('fieldset')?.querySelector('legend')?.innerText) || e.name, 100), of: g.slice(0, 20).map((x) => cut(name(x), 80)) })
        } else if (e.tagName === 'SELECT' && !e.value && !e.multiple) out.push({ n: id(e), kind: 'one', name: cut(name(e), 100), of: [...e.options].filter((o) => o.value && !o.disabled).slice(0, 40).map((o) => cut(clean(o.text), 80)) })
      }
      return out.filter((x) => x.kind === 'box' || (x.of.length && new Set(x.of).size === x.of.length)).slice(0, 12)
    },
    // Open choices for which the request already names the answer.
    named(n, ask) {
      const f = find(n)?.form, a = ' ' + clean(ask).toLowerCase().replace(/https?:\S+/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ', out = [], done = new Set()
      const said = (s) => { const w = clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return w.length > 2 && a.includes(' ' + w + ' ') }
      for (const e of f ? f.elements : []) {
        if (e.disabled || !seen(e)) continue
        if (e.tagName === 'SELECT' && !e.value) { const o = [...e.options].filter((x) => x.value && said(x.text)); if (o.length === 1) out.push(`[${id(e)}] ${name(e)}: "${clean(o[0].text)}"`) }
        if (e.type === 'radio' && !done.has(e.name)) { done.add(e.name); const g = [...f.elements].filter((x) => x.type === 'radio' && x.name === e.name), o = g.filter((x) => said(name(x))); if (!g.some((x) => x.checked) && o.length === 1) out.push(`[${id(o[0])}] "${name(o[0])}"`) }
      }
      return out
    },
    // What was typed into the other forms of this page. It is lost when the page loads again.
    others(n) {
      const f = find(n)?.form
      window.fcSame = true
      return !f ? [] : [...document.querySelectorAll('input,select,textarea')].filter((e) => e.form !== f && kind(e) && kind(e) !== 'button' && !secret(e) && seen(e) && (/^(?:checkbox|radio)$/.test(e.type) ? e.checked !== e.defaultChecked : e.tagName === 'SELECT' ? [...e.options].some((o) => o.selected && !o.defaultSelected) && [...e.options].some((o) => o.defaultSelected) : e.value !== e.defaultValue)).slice(0, 12).map((e) => `"${name(e) || kind(e)}"${place(e, kind(e))}: ${/^(?:checkbox|radio)$/.test(e.type) ? (e.checked ? 'on' : 'off') : '"' + cut(clean(e.value), 80) + '"'}`)
    },
    // Where Enter would go.
    active() {
      let e = document.activeElement
      while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement
      return e?.form && e.tagName !== 'TEXTAREA' && !/^(?:search)$/.test(e.type) ? id(e) : 0
    },
    // The name of the button that Enter or Space presses here: the one in use, or the send button of the form.
    enters(n, space) {
      let e = n ? find(n) : document.activeElement
      for (let x; (x = e?.shadowRoot?.activeElement || e?.contentDocument?.activeElement); ) e = x
      const k = e ? kind(e) : ''
      if (k === 'button' || (k === 'link' && !space)) return name(e)
      const f = !space && e?.tagName !== 'TEXTAREA' && e?.form, b = f && ([...f.elements].find((x) => x.type === 'submit') || f.querySelector('input[type=image]'))
      return b ? name(b) : ''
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
      // The kinds of cookies to tick are no words about them either.
      const words = (b) => [...b.querySelectorAll('a,button,[role=button],label')].reduce((t, x) => t.replace(clean(x.innerText) || '\u0000', ' '), clean(b.innerText))
      // "Decline" also stands on offers and invoices. The words right beside the button have to be about cookies, in a layer or a box of that name.
      const asks = (e) => {
        let box = e.parentElement, own = false
        for (let i = 0; box && i < 7 && !/\p{L}/u.test(words(box)); i++) box = box.parentElement
        if (!box || box === document.body || !/cookie/i.test(words(box)) || words(box).length > 1500 || box.querySelector('h1,main,nav,footer')) return false
        for (let x = box; x && x !== document.body && !own; x = x.parentElement) own = /fixed|sticky/.test(getComputedStyle(x).position) || x.matches('dialog,[role=dialog],[role=alertdialog]') || /cookie|consent/i.test([x.id, x.getAttribute('class'), x.getAttribute('aria-label')].join(' '))
        return own
      }
      const e = [...document.querySelectorAll('button,[role=button],a')].find((e) => seen(e) && /^(?:(?:use |allow |accept )?(?:only )?(?:strictly )?(?:necessary|essential|required)(?: cookies)?(?: only)?|(?:reject|decline|refuse|deny)(?: all| optional| non-essential| cookies| all cookies)?|continue without (?:accepting|agreeing)|(?:alle )?ablehnen|nur notwendige(?: cookies)?|tout refuser|rechazar(?: todo)?)$/i.test(name(e)) && asks(e))
      e?.click()
      return e ? name(e) : ''
    },
    // The names a script on this page could have meant.
    ids: () => [...document.querySelectorAll('[id]')].map((e) => e.id).filter(Boolean).slice(0, 40),
    buttons: () => [...document.querySelectorAll('button,[role=button],[onclick],summary,input[type=button]')].filter((e) => seen(e) && kind(e) === 'button').map((e) => ({ n: id(e), name: name(e), form: !!e.form && e.type !== 'button', code: e.getAttribute('onclick') || '', off: !!e.disabled })),
    // A button next to an empty field does nothing. For the check of an own page the fields get a word first.
    // Many small servers know no HEAD, and their "501" would look like a fault of the page.
    // A database of the page is not put back after the check, so a page that has one does not count as plain.
    plain: () => fetch(location.href).then(async (r) => { r.body?.cancel(); return r.headers.get('x-plain-site') === '1' && !(await indexedDB.databases()).length }).catch(() => false),
    fill() {
      let n = 0
      for (const e of [...document.querySelectorAll('input,textarea')].filter((e) => seen(e) && !secret(e) && !e.disabled && !e.readOnly && !e.value && /^(?:text|search|textarea|number)$/.test(e.type)).slice(0, 12)) if (this.set(id(e), e.type === 'number' ? '1' : 'Test')) n++
      return n
    },
    // What the check wrote is taken away again.
    stored: () => JSON.stringify([localStorage, sessionStorage].map((s) => Object.entries(s))),
    restore(kept) {
      const all = JSON.parse(kept)
      for (const [i, s] of [localStorage, sessionStorage].entries()) { s.clear(); for (const [k, v] of all[i]) s.setItem(k, v) }
    },
    // Faults that can be seen without pressing anything.
    faults() {
      const all = [], list = (s) => [...document.querySelectorAll(s)]
      if (!document.querySelector('meta[name=viewport]')) all.push('There is no viewport line in the head, so phones show the page tiny: <meta name="viewport" content="width=device-width, initial-scale=1">')
      for (const e of list('img').filter((e) => e.complete && !e.naturalWidth && e.getAttribute('src')).slice(0, 5)) all.push('Picture does not load: ' + cut(e.getAttribute('src'), 120))
      // Every browser goes to the top for #top, and an old page marks its places with a name.
      const place = (e) => { const to = decodeURIComponent(e.hash.slice(1)); return /^top$/i.test(to) || document.getElementById(to) || document.getElementsByName(to).length }
      for (const e of list('a[href^="#"]').filter((e) => e.hash.length > 1 && !place(e) && !e.onclick).slice(0, 5)) all.push(`Link "${name(e)}" leads to ${e.hash}, which is not on the page`)
      const ids = list('[id]').map((e) => e.id), twice = [...new Set(ids.filter((x, i) => x && ids.indexOf(x) !== i))]
      if (twice.length) all.push('Used more than once as id: ' + twice.slice(0, 6).join(', '))
      const bare = list('input,select,textarea').filter((e) => kind(e) && kind(e) !== 'button' && seen(e) && !name(e))
      if (bare.length) all.push(bare.length + ' form fields have no label')
      // Letters that hardly differ from what lies behind them: links in the browser's own dark blue on a dark page, white text on white.
      const colours = (s) => [...String(s).matchAll(/rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:,? ?\/? ?([\d.]+))?\)/g)].map((m) => [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]])
      const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
      const light = (c) => { const [r, g, b] = c.map((x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const apart = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
      // What lies behind a part. A picture, a gradient or a layer there can have any colour, so nobody can tell.
      const known = new Map([[null, /dark/.test(getComputedStyle(document.documentElement).colorScheme) ? null : [255, 255, 255, 1]]])
      const behind = (e) => {
        if (known.has(e)) return known.get(e)
        const s = getComputedStyle(e), c = colours(s.backgroundColor)[0]
        const layer = ['::before', '::after'].some((p) => { const q = getComputedStyle(e, p); return q.content !== 'none' && /absolute|fixed/.test(q.position) && (q.backgroundImage !== 'none' || colours(q.backgroundColor)[0]?.[3] !== 0) })
        const under = !c || layer || s.backgroundImage !== 'none' ? null : c[3] === 1 ? c : behind(e.parentElement)
        known.set(e, under && over(c, under))
        return known.get(e)
      }
      let drawn
      const covered = (e) => {
        drawn ??= list('body *').filter((x) => seen(x) && (/^(?:img|video|canvas|svg|iframe)$/i.test(x.tagName) || getComputedStyle(x).backgroundImage !== 'none' || colours(getComputedStyle(x).backgroundColor)[0]?.[3] !== 0)).map((x) => ({ x, r: x.getBoundingClientRect() }))
        const b = e.getBoundingClientRect(), h = b.left + b.width / 2, v = b.top + b.height / 2
        return drawn.some(({ x, r }) => !x.contains(e) && !e.contains(x) && r.left <= h && r.right >= h && r.top <= v && r.bottom >= v)
      }
      const dim = new Map()
      for (const e of list('body *').slice(0, 4000)) {
        const said = clean([...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' '))
        if (!said || /^(?:SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(e.tagName) || !seen(e) || e.closest('svg,[aria-hidden=true],:disabled')) continue
        const s = getComputedStyle(e), clipped = /text/.test(s.webkitBackgroundClip || s.backgroundClip), own = colours(s.webkitTextFillColor || s.color), clip = clipped && s.backgroundImage !== 'none' && own[0]?.[3] < 0.1
        const back = behind(clipped ? e.parentElement : e), ink = clip ? colours(s.backgroundImage) : own
        if (!back || !ink.length || s.textShadow !== 'none' || (!clip && !ink[0][3])) continue
        const best = Math.max(...ink.map((c) => apart(over(c, back), back)))
        if (best >= 3 || covered(e)) continue
        const key = best.toFixed(1) + ':1, ' + (clip ? 'gradient' : s.color) + ' on rgb(' + back.slice(0, 3).map(Math.round).join(', ') + ')'
        dim.set(key, [...(dim.get(key) || []), cut(said, 30)])
      }
      for (const [how, words] of [...dim].slice(0, 5)) all.push(`Too little contrast to read (${how}): "${words.slice(0, 3).join('", "')}"${words.length > 3 ? ` and ${words.length - 3} more` : ''}`)
      if (!clean(document.body?.innerText) && !list('img,svg,canvas,video,iframe,input,button,select,textarea').some(seen)) all.push('The page shows nothing at all')
      return all
    },
    // Charts that stayed empty. Asking a drawing area for its content can take it from the page, so the page is loaded again afterwards.
    blank() {
      const big = (e) => { const b = e.getBoundingClientRect(); return seen(e) && b.width >= 80 && b.height >= 50 }, where = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}, ${Math.round(e.getBoundingClientRect().width)} x ${Math.round(e.getBoundingClientRect().height)} px`
      const empty = [...document.querySelectorAll('canvas')].filter((e) => {
        if (!big(e)) return false
        try {
          const d = e.getContext('2d')?.getImageData(0, 0, e.width, e.height).data
          if (!d) return false
          const all = new Uint32Array(d.buffer)
          return all.every((x) => x === all[0])
        } catch { return false }
      })
      empty.push(...[...document.querySelectorAll('svg')].filter((e) => big(e) && !e.querySelector('path,rect,circle,ellipse,line,polyline,polygon,text,image,use,foreignObject')))
      return empty.slice(0, 5).map((e) => `Nothing is drawn in the chart or drawing area (${where(e)})`)
    },
    has: (text) => (document.body?.innerText || '').toLowerCase().includes(String(text).toLowerCase()),
  }
})()
