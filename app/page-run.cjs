'use strict'
// Runs the script of a finished page once, the way a browser does on opening it, and tells what goes wrong: an error that stops the script, "NaN"
// or "undefined" where a number belongs, a chart without values. A page like that reads well as text, so the model called it done.
// It runs in a process of its own that may not touch files, and the page in it is a small stand in for a real one. Where a page uses something that
// the stand in does not have, nothing is said from there on: only what is certain in every browser is told.
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path'), { spawnSync } = require('node:child_process')
const list = (s) => s.split(' ')
// What real elements, documents and windows have and the stand in has not. Any other unknown name is just as unknown to a browser.
const KNOWN = {
  el: list('editContext virtualKeyboardPolicy offsetParent popover outerText attributeStyleMap attachInternals hidePopover showPopover togglePopover shadowRoot assignedSlot attributes animate attachShadow computedStyleMap getAnimations getAttributeNode getAttributeNS getClientRects setAttributeNode pseudo setHTML compareDocumentPosition isEqualNode normalize files list validity labels willValidate selectionStart selectionEnd showPicker sheet contentDocument contentWindow naturalWidth naturalHeight decode currentTime duration play pause load volume buffered text href host hostname pathname search hash caption tHead tFoot deleteCaption createTHead createTFoot createCaption content toDataURL toBlob captureStream transferControlToOffscreen assign readyState form elements'),
  doc: list('implementation domain referrer images embeds plugins anchors all scrollingElement timeline styleSheets fullscreenElement adoptedStyleSheets adoptNode caretRangeFromPoint createAttribute createComment createEvent createNodeIterator createRange createTreeWalker elementFromPoint elementsFromPoint evaluate execCommand exitFullscreen getAnimations getSelection importNode open close write writeln startViewTransition designMode doctype characterSet lastModified'),
  win: list('customElements navigation frames opener frameElement external visualViewport scheduler trustedTypes indexedDB createImageBitmap getSelection postMessage caches speechSynthesis XMLHttpRequest WebSocket Worker URL URLSearchParams Blob File FileReader FormData Headers Request Response TextEncoder TextDecoder DOMParser XMLSerializer AbortController AbortSignal BroadcastChannel MessageChannel OffscreenCanvas Path2D ImageData DOMMatrix DOMPoint DOMRect Audio AudioContext Notification PerformanceObserver EventSource CSS WebAssembly Node NodeList HTMLElement HTMLInputElement HTMLCanvasElement Element Document Text btoa atob structuredClone event'),
}
const LIBRARY = /^(?:Chart|d3|Plotly|echarts|ApexCharts|Highcharts|Papa|XLSX|React|ReactDOM|Vue|THREE|L|jsPDF|html2canvas|moment|dayjs|luxon|axios|marked|mermaid|gsap|\$|_|jQuery|lodash|math|google)$/

// This function is put into a world of its own as text, so it uses nothing from outside.
/* eslint-disable */
function browser(html, KNOWN, chart, tell) {
  const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/, W = globalThis
  let unsure = '', waiting = false, clock = 0, current = null, fired = ''
  const skip = (what) => { unsure = unsure || String(what) }
  const errors = [], fail = (e, where) => { if (!unsure) errors.push({ name: String(e && e.name), message: String(e && e.message !== undefined ? e.message : e), stack: String(e && e.stack), meant: !!(e && e.meant), where: where || fired }) }
  const wrong = (message, kind) => { const e = new (kind || TypeError)(message); e.meant = true; return e }
  const known = { el: new Set(KNOWN.el), doc: new Set(KNOWN.doc) }
  const guard = (o, names, what) => new Proxy(o, { get(t, p, r) { if (typeof p === 'symbol' || p in t) return Reflect.get(t, p, r); if (names.has(p)) skip(what + '.' + p); return undefined } })
  const dec = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', euro: '€', pound: '£', middot: '·', ndash: '–', mdash: '—', times: '×', divide: '÷' }[n] ?? m))
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')

  class EventTarget {
    addEventListener(type, fn, o) { if (fn) (this._on ??= []).push({ type: String(type), fn, once: !!(o && o.once) }) }
    removeEventListener(type, fn) { this._on = (this._on || []).filter((x) => x.type !== type || x.fn !== fn) }
    dispatchEvent(e) { send(this, e); return !e.defaultPrevented }
  }
  class Event {
    constructor(type, o) { Object.assign(this, { bubbles: false, detail: null, key: '', code: '', clientX: 0, clientY: 0, pageX: 0, pageY: 0, offsetX: 0, offsetY: 0, button: 0, buttons: 0, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, deltaY: 0, data: null }, o, { type, target: null, currentTarget: null, defaultPrevented: false, isTrusted: true, timeStamp: clock }) }
    preventDefault() { this.defaultPrevented = true }
    stopPropagation() { this._stop = true }
    stopImmediatePropagation() { this._stop = this._now = true }
    composedPath() { const out = []; for (let n = this.target; n; n = n.parentNode) out.push(n); return out }
  }
  function send(at, e) {
    e.target ??= at
    W.event = e
    const way = [at]
    if (e.bubbles) for (let n = at.parentNode; n; n = n.parentNode) way.push(n)
    if (e.bubbles && at !== W && !way.includes(document)) way.push(document)
    if (e.bubbles && at !== W) way.push(W)
    for (const n of way) {
      e.currentTarget = n
      const own = n === W ? targets.get(W) : n
      for (const x of [...(own._on || [])]) {
        if (x.type !== e.type) continue
        if (x.once) own._on = own._on.filter((y) => y !== x)
        try { typeof x.fn === 'function' ? x.fn.call(n, e) : x.fn.handleEvent(e) } catch (err) { fail(err) }
        if (e._now) return
      }
      let h = n['on' + e.type]
      if (typeof h !== 'function' && n.getAttribute) { const code = n.getAttribute('on' + e.type); if (code) { try { h = new Function('event', code) } catch { skip('handler') } } }
      if (typeof h === 'function') try { if (h.call(n, e) === false) e.defaultPrevented = true } catch (err) { fail(err) }
      if (e._stop) return
    }
  }
  const targets = new Map([[W, new EventTarget()]])

  class NodeList { constructor(a) { a.forEach((x, i) => { this[i] = x }); Object.defineProperty(this, 'length', { value: a.length }) } item(i) { return this[i] ?? null } forEach(f, t) { Array.prototype.forEach.call(this, f, t) } entries() { return [...this].entries() } keys() { return [...this].keys() } values() { return [...this].values() } [Symbol.iterator]() { return Array.prototype[Symbol.iterator].call(this) } }
  class HTMLCollection { constructor(a) { a.forEach((x, i) => { this[i] = x }); Object.defineProperty(this, 'length', { value: a.length }) } item(i) { return this[i] ?? null } namedItem(n) { return [...this].find((x) => x.id === n) ?? null } [Symbol.iterator]() { return Array.prototype[Symbol.iterator].call(this) } }

  class Node extends EventTarget {
    constructor() { super(); this._kids = []; this.parentNode = null }
    get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null }
    get childNodes() { return new NodeList(this._kids) }
    get children() { return new HTMLCollection(this._kids.filter((k) => k instanceof Element)) }
    get childElementCount() { return this.children.length }
    get firstChild() { return this._kids[0] ?? null }
    get lastChild() { return this._kids.at(-1) ?? null }
    get firstElementChild() { return this.children[0] ?? null }
    get lastElementChild() { return [...this.children].at(-1) ?? null }
    _near(d, only) { const k = this.parentNode ? this.parentNode._kids : []; for (let i = k.indexOf(this) + d; i >= 0 && i < k.length; i += d) if (!only || k[i] instanceof Element) return k[i]; return null }
    get nextSibling() { return this._near(1) }
    get previousSibling() { return this._near(-1) }
    get nextElementSibling() { return this._near(1, true) }
    get previousElementSibling() { return this._near(-1, true) }
    get ownerDocument() { return document }
    get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === document }
    getRootNode() { let n = this; while (n.parentNode) n = n.parentNode; return n }
    hasChildNodes() { return this._kids.length > 0 }
    contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false }
    get textContent() { return this._kids.map((k) => (k.nodeType === 8 ? '' : k.textContent)).join('') }
    set textContent(v) { for (const k of this._kids) k.parentNode = null; this._kids = []; if (v !== null && v !== '') this._put(new Text(String(v))) }
    _put(n, before) {
      if (n instanceof Fragment) { for (const k of [...n._kids]) this._put(k, before); n._kids = []; return }
      if (n.parentNode) n.parentNode._kids = n.parentNode._kids.filter((k) => k !== n)
      const i = before ? this._kids.indexOf(before) : -1
      i < 0 ? this._kids.push(n) : this._kids.splice(i, 0, n)
      n.parentNode = this
    }
    appendChild(n) { if (!(n instanceof Node)) throw wrong("Failed to execute 'appendChild' on 'Node': parameter 1 is not of type 'Node'."); this._put(n); return n }
    insertBefore(n, b) { if (!(n instanceof Node)) throw wrong("Failed to execute 'insertBefore' on 'Node': parameter 1 is not of type 'Node'."); this._put(n, b); return n }
    removeChild(n) { if (!this._kids.includes(n)) throw wrong("Failed to execute 'removeChild' on 'Node': parameter 1 is not a child of this node."); this._kids = this._kids.filter((k) => k !== n); n.parentNode = null; return n }
    replaceChild(n, o) { this._put(n, o); return this.removeChild(o) }
    append(...a) { for (const x of a) this._put(x instanceof Node ? x : new Text(String(x))) }
    prepend(...a) { const f = this._kids[0]; for (const x of a) this._put(x instanceof Node ? x : new Text(String(x)), f) }
    replaceChildren(...a) { this.textContent = ''; this.append(...a) }
    after(...a) { const f = this.nextSibling; for (const x of a) this.parentNode?._put(x instanceof Node ? x : new Text(String(x)), f) }
    before(...a) { for (const x of a) this.parentNode?._put(x instanceof Node ? x : new Text(String(x)), this) }
    replaceWith(...a) { this.before(...a); this.remove() }
    remove() { if (this.parentNode) this.parentNode.removeChild(this) }
    _all(out = []) { for (const k of this._kids) if (k instanceof Element) { out.push(k); k._all(out) } return out }
    querySelectorAll(s) { const f = select(s); return new NodeList(this._all().filter(f)) }
    querySelector(s) { return this._all().find(select(s)) ?? null }
    getElementsByClassName(c) { return new HTMLCollection(this._all().filter((e) => String(c).split(/\s+/).every((x) => e.classList.contains(x)))) }
    getElementsByTagName(t) { return new HTMLCollection(this._all().filter((e) => t === '*' || e.localName === String(t).toLowerCase())) }
  }
  class Text extends Node { constructor(s) { super(); this.data = s; this.nodeType = 3; this.nodeName = '#text' } get textContent() { return this.data } set textContent(v) { this.data = String(v) } get nodeValue() { return this.data } set nodeValue(v) { this.data = String(v) } get length() { return this.data.length } cloneNode() { return new Text(this.data) } }
  class Fragment extends Node { constructor() { super(); this.nodeType = 11 } }

  function select(text) {
    const part = (s) => {
      const tests = []
      let rest = s
      while (rest) {
        const m = /^(?:(\*|[a-z][\w-]*)|#((?:\\.|[\w-])+)|\.((?:\\.|[\w-])+)|\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]+))\s*)?\]|:(first-child|last-child|checked|disabled|enabled|root|empty)|:nth-child\(\s*(\d+)\s*\)|:not\(([^()]+)\))/i.exec(rest)
        if (!m) { if (/^::?[\w-]+/.test(rest)) skip('selector ' + s); else throw wrong(`Failed to execute 'querySelector' on 'Document': '${text}' is not a valid selector.`, SyntaxError); return () => false }
        const [, tag, id, cls, at, op, a, b, c, pseudo, nth, not] = m, v = a ?? b ?? c, plain = (x) => x.replace(/\\/g, '')
        if (tag) tests.push((e) => tag === '*' || e.localName === tag.toLowerCase())
        else if (id) tests.push((e) => e.id === plain(id))
        else if (cls) tests.push((e) => e.classList.contains(plain(cls)))
        else if (at) tests.push((e) => { const x = e.getAttribute(at); return x !== null && (!op || (op === '=' ? x === v : op === '^=' ? x.startsWith(v) : op === '$=' ? x.endsWith(v) : op === '*=' ? x.includes(v) : op === '~=' ? x.split(/\s+/).includes(v) : x === v || x.startsWith(v + '-'))) })
        else if (nth) tests.push((e) => [...(e.parentNode?.children || [])].indexOf(e) === nth - 1)
        else if (not) { const f = select(not); tests.push((e) => !f(e)) }
        else tests.push((e) => ({ 'first-child': !e.previousElementSibling, 'last-child': !e.nextElementSibling, checked: !!(e.checked || e.selected), disabled: !!e.disabled, enabled: !e.disabled, root: e.localName === 'html', empty: !e._kids.length })[pseudo.toLowerCase()])
        rest = rest.slice(m[0].length)
      }
      return (e) => tests.every((t) => t(e))
    }
    if (typeof text !== 'string' || !text.trim()) throw wrong(`Failed to execute 'querySelector' on 'Document': '${text}' is not a valid selector.`, SyntaxError)
    const ways = text.split(/,(?![^([]*[)\]])/).map((one) => {
      const bits = one.trim().replace(/\s*([>+~])(?!=)\s*(?![^[]*\])/g, ' $1 ').split(/\s+(?![^[]*\])/), f = []
      let how = ''
      for (const b of bits) if (/^[>+~]$/.test(b)) how = b; else { f.push({ how: how || ' ', is: part(b) }); how = '' }
      const fits = (e, i) => {
        if (!f[i].is(e)) return false
        if (!i) return true
        if (f[i].how === '>') return !!e.parentElement && fits(e.parentElement, i - 1)
        if (f[i].how === '+') return !!e.previousElementSibling && fits(e.previousElementSibling, i - 1)
        const up = f[i].how === '~' ? 'previousElementSibling' : 'parentElement'
        for (let n = e[up]; n; n = n[up]) if (fits(n, i - 1)) return true
        return false
      }
      return (e) => fits(e, f.length - 1)
    })
    return (e) => ways.some((w) => w(e))
  }

  const css = () => new Proxy({ setProperty(k, v) { this[k] = String(v) }, removeProperty(k) { delete this[k] }, getPropertyValue(k) { return this[k] ?? '' } }, { get: (t, p) => (typeof p === 'symbol' || p in t ? t[p] : ''), set: (t, p, v) => { t[p] = v; return true } })
  const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), dash = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
  class Element extends Node {
    constructor(tag) {
      super()
      Object.assign(this, { localName: tag, tagName: tag.toUpperCase(), nodeName: tag.toUpperCase(), nodeType: 1, _at: new Map(), style: css(), scrollTop: 0, scrollLeft: 0, offsetTop: 0, offsetLeft: 0, offsetWidth: 800, offsetHeight: 400, clientWidth: 800, clientHeight: 400, clientTop: 0, clientLeft: 0, scrollWidth: 800, scrollHeight: 400 })
      return guard(this, known.el, tag)
    }
    getAttribute(n) { return this._at.get(String(n).toLowerCase()) ?? null }
    setAttribute(n, v) { this._at.set(String(n).toLowerCase(), String(v)) }
    removeAttribute(n) { this._at.delete(String(n).toLowerCase()) }
    hasAttribute(n) { return this._at.has(String(n).toLowerCase()) }
    toggleAttribute(n, on = !this.hasAttribute(n)) { on ? this.setAttribute(n, '') : this.removeAttribute(n); return on }
    getAttributeNames() { return [...this._at.keys()] }
    setAttributeNS(_, n, v) { this.setAttribute(n, v) }
    hasAttributes() { return this._at.size > 0 }
    get classList() {
      const me = this, all = () => (me.getAttribute('class') || '').split(/\s+/).filter(Boolean), put = (a) => me.setAttribute('class', [...new Set(a)].join(' '))
      return { add: (...c) => put([...all(), ...c.map(String)]), remove: (...c) => put(all().filter((x) => !c.includes(x))), contains: (c) => all().includes(String(c)), toggle(c, on = !all().includes(c)) { on ? this.add(c) : this.remove(c); return on }, replace(a, b) { const had = all().includes(a); if (had) { this.remove(a); this.add(b) } return had }, item: (i) => all()[i] ?? null, forEach: (f) => all().forEach(f), get length() { return all().length }, get value() { return all().join(' ') }, toString: () => all().join(' '), [Symbol.iterator]: () => all()[Symbol.iterator]() }
    }
    get dataset() { const me = this; return new Proxy({}, { get: (_, p) => (typeof p === 'symbol' ? undefined : me.getAttribute('data-' + dash(p)) ?? undefined), set: (_, p, v) => { me.setAttribute('data-' + dash(p), v); return true }, has: (_, p) => me.hasAttribute('data-' + dash(p)), deleteProperty: (_, p) => { me.removeAttribute('data-' + dash(p)); return true }, ownKeys: () => [...me._at.keys()].filter((k) => k.startsWith('data-')).map((k) => camel(k.slice(5))), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }) }
    get innerHTML() { return this._kids.map(print).join('') }
    set innerHTML(v) { for (const k of this._kids) k.parentNode = null; this._kids = []; for (const s of build(String(v ?? ''), this)); }
    get outerHTML() { return print(this) }
    set outerHTML(v) { const f = new Fragment(); for (const s of build(String(v), f)); this.replaceWith(f) }
    get innerText() { return this.textContent }
    set innerText(v) { this.textContent = v }
    insertAdjacentHTML(at, v) { const f = new Fragment(); for (const s of build(String(v), f)); this._at2(at, f) }
    insertAdjacentElement(at, e) { this._at2(at, e); return e }
    insertAdjacentText(at, s) { this._at2(at, new Text(String(s))) }
    _at2(at, n) { ({ beforebegin: () => this.before(n), afterbegin: () => this._put(n, this._kids[0]), beforeend: () => this._put(n), afterend: () => this.after(n) })[String(at).toLowerCase()]() }
    cloneNode(deep) { const e = make(this.localName); for (const [k, v] of this._at) e._at.set(k, v); if (deep) for (const k of this._kids) e._put(k.cloneNode(true)); return e }
    matches(s) { return select(s)(this) }
    closest(s) { const f = select(s); for (let n = this; n instanceof Element; n = n.parentNode) if (f(n)) return n; return null }
    getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 400, width: 800, height: 400 } }
    checkVisibility() { return true }
    click() { const e = new Event('click', { bubbles: true }); send(this, e) }
    focus() {} blur() {} scrollIntoView() {} scrollTo() {} scrollBy() {} scroll() {} setPointerCapture() {} releasePointerCapture() {} requestFullscreen() { return Promise.resolve() }
    get _text() { return this.textContent.trim() }
  }
  // Attributes that are properties as well.
  for (const [p, a] of [['id'], ['className', 'class'], ['title'], ['lang'], ['dir'], ['role'], ['slot']]) Object.defineProperty(Element.prototype, p, { get() { return this.getAttribute(a || p) ?? '' }, set(v) { this.setAttribute(a || p, v) }, configurable: true })
  for (const p of ['hidden', 'draggable', 'inert']) Object.defineProperty(Element.prototype, p, { get() { return this.hasAttribute(p) }, set(v) { this.toggleAttribute(p, !!v) }, configurable: true })
  const words = (C, ...names) => { for (const p of names) Object.defineProperty(C.prototype, p, { get() { return this.getAttribute(p) ?? '' }, set(v) { this.setAttribute(p, v) }, configurable: true }) }
  const flags = (C, ...names) => { for (const p of names) Object.defineProperty(C.prototype, p, { get() { return this.hasAttribute(p) }, set(v) { this.toggleAttribute(p, !!v) }, configurable: true }) }
  class Input extends Element {
    get type() { return (this.getAttribute('type') || 'text').toLowerCase() } set type(v) { this.setAttribute('type', v) }
    get checked() { return this._c ?? this.hasAttribute('checked') } set checked(v) { this._c = !!v; if (v && this.type === 'radio') for (const e of document._all()) if (e !== this && e.localName === 'input' && e.type === 'radio' && e.name === this.name) e._c = false }
    get value() {
      const t = this.type, v = this._v ?? this.getAttribute('value')
      if (t !== 'range') return this._fit(v ?? (/^(?:checkbox|radio)$/.test(t) ? 'on' : ''))
      const num = (n, d) => { const x = this.getAttribute(n); return x === null || x === '' || !isFinite(x) ? d : +x }, lo = num('min', 0), hi = Math.max(lo, num('max', 100))
      // A slider stands only on its steps, which begin at min, or at the first value where there is no min.
      const x = v === null || v === '' || !isFinite(v) ? lo + (hi - lo) / 2 : Math.min(hi, Math.max(lo, +v)), each = this.getAttribute('step') === 'any' ? 0 : num('step', 1) > 0 ? num('step', 1) : 1, from = num('min', num('value', 0))
      if (!each) return String(x)
      const k = Math.floor((x - from) / each + 0.5 + 1e-9), at = from + (from + k * each > hi + 1e-9 ? k - 1 : k) * each
      return String(+(at < lo - 1e-9 ? at + each : at).toFixed(9))
    }
    set value(v) { this._v = v === null ? '' : String(v) }
    _fit(v) { const t = this.type; return t === 'number' ? (v.trim() !== '' && /^-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(v) ? v : '') : t === 'date' ? (/^\d{4}-\d\d-\d\d$/.test(v) ? v : '') : t === 'month' ? (/^\d{4}-\d\d$/.test(v) ? v : '') : v }
    get valueAsNumber() { return /^(?:number|range)$/.test(this.type) && this.value !== '' ? Number(this.value) : NaN } set valueAsNumber(v) { this.value = String(v) }
    get valueAsDate() { return this.value ? new Date(this.value) : null }
    get defaultValue() { return this.getAttribute('value') ?? '' }
    select() {} setSelectionRange() {} checkValidity() { return true } reportValidity() { return true } setCustomValidity() {} stepUp() {} stepDown() {}
  }
  class TextArea extends Element { get value() { return this._v ?? this.textContent } set value(v) { this._v = String(v ?? '') } select() {} setSelectionRange() {} checkValidity() { return true } setCustomValidity() {} get type() { return 'textarea' } }
  class Option extends Element { get value() { return this.getAttribute('value') ?? this._text } set value(v) { this.setAttribute('value', v) } get text() { return this._text } set text(v) { this.textContent = v } get label() { return this._text } get index() { return this.closest('select')?._list().indexOf(this) ?? 0 } get selected() { return this.closest('select')?._pick() === this } set selected(v) { const s = this.closest('select'); if (v && s) s._s = this; else if (v) this.setAttribute('selected', '') } }
  class Select extends Element {
    _list() { return this._all().filter((e) => e.localName === 'option') }
    _pick() { const l = this._list(); return this._s === null ? null : l.includes(this._s) ? this._s : l.filter((o) => o.hasAttribute('selected')).at(-1) ?? l.find((o) => !o.hasAttribute('disabled')) ?? null }
    get options() { const c = new HTMLCollection(this._list()); c.add = (o) => this._put(o); return c }
    get length() { return this._list().length }
    get value() { return this._pick()?.value ?? '' } set value(v) { this._s = this._list().find((o) => o.value === String(v)) ?? null }
    get selectedIndex() { return this._list().indexOf(this._pick()) } set selectedIndex(i) { this._s = this._list()[i] ?? null }
    get selectedOptions() { return new HTMLCollection([this._pick()].filter(Boolean)) }
    add(o, b) { this._put(o, b instanceof Node ? b : undefined) }
    checkValidity() { return true } setCustomValidity() {} get type() { return 'select-one' }
  }
  class Button extends Element { get value() { return this.getAttribute('value') ?? '' } set value(v) { this.setAttribute('value', v) } get type() { return this.getAttribute('type') || 'submit' } set type(v) { this.setAttribute('type', v) } }
  class Output extends Element { get value() { return this.textContent } set value(v) { this.textContent = v } }
  class Meter extends Element { get value() { return Number(this.getAttribute('value')) || 0 } set value(v) { if (!isFinite(v)) throw wrong(`Failed to set the 'value' property on 'HTML${this.localName === 'meter' ? 'Meter' : 'Progress'}Element': The provided double value is non-finite.`); this.setAttribute('value', v) } get max() { return Number(this.getAttribute('max')) || 1 } set max(v) { this.setAttribute('max', v) } }
  class Rows extends Element {
    get rows() { return new HTMLCollection(this._all().filter((e) => e.localName === 'tr' && e.closest(this.localName) === this)) }
    get tBodies() { return new HTMLCollection(this._kids.filter((e) => e.localName === 'tbody')) }
    createTBody() { const b = make('tbody'); this._put(b); return b }
    insertRow(i = -1) { const l = [...this.rows], r = make('tr'); if (i < 0 || i >= l.length) { let at = this; if (this.localName === 'table') at = this.tBodies[this.tBodies.length - 1] || this.createTBody(); at._put(r) } else l[i].before(r); return r }
    deleteRow(i) { const l = [...this.rows]; l.at(i)?.remove() }
  }
  class Row extends Element { get cells() { return new HTMLCollection(this._kids.filter((e) => /^t[dh]$/.test(e.localName))) } insertCell(i = -1) { const c = make('td'), l = [...this.cells]; i < 0 || i >= l.length ? this._put(c) : l[i].before(c); return c } deleteCell(i) { [...this.cells].at(i)?.remove() } get rowIndex() { return [...(this.closest('table')?.rows || [])].indexOf(this) } }
  class Cell extends Element { get cellIndex() { return [...(this.parentNode?.cells || [])].indexOf(this) } get colSpan() { return +(this.getAttribute('colspan') || 1) } set colSpan(v) { this.setAttribute('colspan', v) } get rowSpan() { return +(this.getAttribute('rowspan') || 1) } set rowSpan(v) { this.setAttribute('rowspan', v) } }
  class Form extends Element { reset() { for (const e of this._all()) { e._v = undefined; e._c = undefined; e._s = undefined } send(this, new Event('reset', { bubbles: true })) } submit() {} requestSubmit() { send(this, new Event('submit', { bubbles: true })) } checkValidity() { return true } reportValidity() { return true } }
  class Canvas extends Element {
    get width() { return +(this.getAttribute('width') || 300) } set width(v) { this.setAttribute('width', Math.trunc(v) || 0) }
    get height() { return +(this.getAttribute('height') || 150) } set height(v) { this.setAttribute('height', Math.trunc(v) || 0) }
    getContext(kind) {
      if (String(kind) !== '2d') { skip('getContext ' + kind); return null }
      const me = this, made = { canvas: this, measureText: (s) => ({ width: String(s).length * 7, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => ({}), getImageData: () => { skip('getImageData') }, createImageData: () => { skip('createImageData') }, getLineDash: () => [], isPointInPath: () => false }
      const note = (p, a) => { if (me._log !== undefined && me._log.length < 20000) me._log += p + a.map((x) => (typeof x === 'object' ? '' : x)).join() + ';' }
      return (this._2d ??= new Proxy(made, { get: (t, p) => (p in t || typeof p === 'symbol' ? t[p] : /^(?:fill|stroke|fillRect|strokeRect|fillText|strokeText|drawImage|putImageData)$/.test(p) ? (...a) => { me._drawn = true; note(p, a) } : /^(?:beginPath|closePath|moveTo|lineTo|arc|arcTo|ellipse|rect|roundRect|clip|save|restore|scale|rotate|translate|transform|setTransform|resetTransform|clearRect|setLineDash|bezierCurveTo|quadraticCurveTo|reset)$/.test(p) ? (...a) => note(p, a) : /^(?:fillStyle|strokeStyle|font|textAlign|textBaseline|lineCap|lineJoin|shadowColor|globalCompositeOperation|direction|filter)$/.test(p) ? '' : /^(?:lineWidth|globalAlpha|shadowBlur|shadowOffsetX|shadowOffsetY|miterLimit|lineDashOffset)$/.test(p) ? 1 : undefined) }))
    }
  }
  class Details extends Element { get open() { return this.hasAttribute('open') } set open(v) { this.toggleAttribute('open', !!v) } show() { this.open = true } showModal() { this.open = true } close() { this.open = false } }
  class Media extends Element { get src() { return this.getAttribute('src') ?? '' } set src(v) { this.setAttribute('src', v) } get width() { return +(this.getAttribute('width') || 0) } set width(v) { this.setAttribute('width', v) } get height() { return +(this.getAttribute('height') || 0) } set height(v) { this.setAttribute('height', v) } get complete() { return false } }
  class Link extends Element { get href() { return this.getAttribute('href') ?? '' } set href(v) { this.setAttribute('href', v) } }
  words(Input, 'name', 'min', 'max', 'step', 'placeholder', 'pattern', 'autocomplete'); flags(Input, 'disabled', 'readOnly', 'required', 'multiple', 'indeterminate')
  words(TextArea, 'name', 'placeholder'); flags(TextArea, 'disabled', 'readOnly', 'required'); words(Select, 'name'); flags(Select, 'disabled', 'required', 'multiple'); words(Button, 'name'); flags(Button, 'disabled'); flags(Option, 'disabled')
  words(Link, 'target', 'rel', 'download', 'type'); words(Form, 'name', 'action', 'method'); words(Media, 'alt', 'loading')
  Object.defineProperty(Element.prototype, 'tabIndex', { get() { return +(this.getAttribute('tabindex') ?? -1) }, set(v) { this.setAttribute('tabindex', v) }, configurable: true })
  Object.defineProperty(Element.prototype, 'contentEditable', { get() { return this.getAttribute('contenteditable') ?? 'inherit' }, set(v) { this.setAttribute('contenteditable', v) }, configurable: true })
  class Label extends Element { get htmlFor() { return this.getAttribute('for') ?? '' } set htmlFor(v) { this.setAttribute('for', v) } get control() { return document.getElementById(this.htmlFor) ?? this.querySelector('input,select,textarea') } }
  const TAGS = { input: Input, textarea: TextArea, option: Option, select: Select, button: Button, output: Output, meter: Meter, progress: Meter, table: Rows, tbody: Rows, thead: Rows, tfoot: Rows, tr: Row, td: Cell, th: Cell, form: Form, canvas: Canvas, details: Details, dialog: Details, img: Media, iframe: Media, video: Media, audio: Media, a: Link, link: Link, label: Label }
  const make = (tag) => new (Object.hasOwn(TAGS, tag) ? TAGS[tag] : Element)(tag)
  const print = (n) => { if (n.nodeType === 3) return esc(n.data); if (n.nodeType === 8) return ''; const at = [...n._at].map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`).join(''); return `<${n.localName}${at}>` + (VOID.test(n.localName) ? '' : n._kids.map(print).join('') + `</${n.localName}>`) }

  // Builds the elements one after another and stops at each script, since a script sees only what stands before it.
  const SHUT = { li: /^li$/, td: /^t[dh]$/, th: /^t[dh]$/, tr: /^(?:t[dh]|tr)$/, tbody: /^(?:t[dhr]|thead|tbody|tfoot)$/, tfoot: /^(?:t[dhr]|thead|tbody|tfoot)$/, thead: /^(?:t[dhr]|tbody)$/, option: /^option$/, optgroup: /^opt/, dt: /^d[dt]$/, dd: /^d[dt]$/ }, BLOCK = /^(?:p|div|ul|ol|table|h[1-6]|section|article|header|footer|form|pre|nav|aside|main|figure|hr|dl|fieldset|details|blockquote)$/
  function* build(text, root, whole) {
    const re = /<!--[^]*?-->|<!doctype[^>]*>|<(\/?)([a-z][\w:-]*)((?:\s+|"[^"]*"|'[^']*'|[^"'>])*)>|[^<]+|</gi
    let at = root, m
    while ((m = re.exec(text))) {
      const t = m[2]?.toLowerCase()
      if (!t) { if (!/^<!/.test(m[0]) && (!whole || at !== root) && !(whole && at.localName === 'html')) at._put(new Text(dec(m[0]))); continue }
      if (m[1]) { let n = at; while (n && n !== root && n.localName !== t) n = n.parentNode; if (n && n !== root && !(whole && /^(?:html|body)$/.test(t))) at = n.parentNode; continue }
      const attrs = [...m[3].matchAll(/([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)]
      if (whole) {
        const h = document.documentElement
        if (/^(?:html|head|body)$/.test(t)) { if (t === 'body') document._open = true; const n = t === 'html' ? h : t === 'head' ? document.head : document.body; for (const a of attrs) n._at.set(a[1].toLowerCase(), dec(a[2] ?? a[3] ?? a[4] ?? '')); if (t !== 'html') at = n; continue }
        if (at === root || at === h || at === document.head) { const inHead = !document._open && /^(?:script|style|meta|link|title|base|noscript|template)$/.test(t); if (!inHead) document._open = true; at = inHead ? document.head : document.body }
      }
      const close = SHUT[t]
      if (close) { const stop = /^(?:t[dhr]|thead|tbody|tfoot)$/.test(t) ? /^(?:table)$/ : t === 'li' ? /^[uo]l$/ : t === 'option' ? /^select$/ : /^dl$/; let last = null; for (let n = at; n && n !== root && n.localName && !stop.test(n.localName); n = n.parentNode) if (close.test(n.localName)) last = n; if (last) at = last.parentNode }
      if (at.localName === 'p' && BLOCK.test(t) && at !== root) at = at.parentNode
      if (t === 'tr' && at.localName === 'table') { let b = at._kids.filter((k) => k.localName === 'tbody').at(-1); if (!b || at._kids.at(-1) !== b) { b = make('tbody'); at._put(b) } at = b }
      const e = make(t)
      for (const a of attrs) if (!e._at.has(a[1].toLowerCase())) e._at.set(a[1].toLowerCase(), dec(a[2] ?? a[3] ?? a[4] ?? ''))
      at._put(e)
      if (whole && e.id) named(e.id)
      if (/^(?:script|style|textarea|title)$/.test(t)) {
        const end = new RegExp('</' + t + '\\s*>', 'gi')
        end.lastIndex = re.lastIndex
        const stop = end.exec(text), from = re.lastIndex, inner = text.slice(from, stop ? stop.index : undefined)
        re.lastIndex = stop ? end.lastIndex : text.length
        if (inner) e._put(new Text(t === 'script' || t === 'style' ? inner : dec(inner)))
        if (t === 'script' && whole) { current = e; yield { at: from }; current = null }
      } else if (!VOID.test(t) && !(m[3].endsWith('/') && e.closest('svg'))) at = e
    }
  }
  // An element with an id is a variable of the window as well, as long as nothing else has the name.
  const named = (id) => { if (!(id in W)) Object.defineProperty(W, id, { configurable: true, get: () => document.getElementById(id) ?? undefined, set(v) { Object.defineProperty(W, id, { configurable: true, writable: true, enumerable: true, value: v }) } }) }

  class Document extends Node {
    constructor() { super(); Object.assign(this, { nodeType: 9, nodeName: '#document', readyState: 'loading', visibilityState: 'visible', hidden: false, cookie: '', contentType: 'text/html' }); return guard(this, known.doc, 'document') }
    getElementById(id) { return this._all().find((e) => e.getAttribute('id') === String(id)) ?? null }
    getElementsByName(n) { return new NodeList(this._all().filter((e) => e.getAttribute('name') === n)) }
    createElement(t) { return make(String(t).toLowerCase()) }
    createElementNS(_, t) { return make(String(t)) }
    createTextNode(s) { return new Text(String(s)) }
    createDocumentFragment() { return new Fragment() }
    get documentElement() { return this._kids[0] } get head() { return this._kids[0]?._kids[0] ?? null } get body() { return this._open ? this._kids[0]._kids[1] : this._parsed ? this._kids[0]._kids[1] : null }
    get forms() { return new HTMLCollection(this._all().filter((e) => e.localName === 'form')) } get links() { return new HTMLCollection(this._all().filter((e) => e.localName === 'a')) } get scripts() { return new HTMLCollection(this._all().filter((e) => e.localName === 'script')) }
    get title() { return this.querySelector('title')?._text ?? '' } set title(v) { const t = this.querySelector('title'); if (t) t.textContent = v }
    get activeElement() { return this.body } get defaultView() { return W } get location() { return W.location } get currentScript() { return current } hasFocus() { return true }
    get fonts() { return { ready: Promise.resolve(), load: () => Promise.resolve([]), addEventListener() {} } }
  }
  const document = new Document()
  { const h = make('html'); document._put(h); document._parsed = true; h._put(make('head')); h._put(make('body')); document._parsed = false }

  // The time runs only here, so nothing waits.
  const jobs = []
  let count = 0
  const later = (fn, ms, every) => { if (typeof fn !== 'function') { if (fn !== undefined) skip('timer text'); return 0 } jobs.push({ id: ++count, fn, at: clock + Math.max(0, +ms || 0), every }); return count }
  const drop = (id) => { const i = jobs.findIndex((j) => j.id === id); if (i >= 0) jobs.splice(i, 1) }
  const store = () => { const m = new Map(); return new Proxy({ getItem: (k) => m.get(String(k)) ?? null, setItem: (k, v) => { m.set(String(k), String(v)) }, removeItem: (k) => { m.delete(String(k)) }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size } }, { get: (t, p) => (p in t || typeof p === 'symbol' ? t[p] : m.get(p)), set: (t, p, v) => { m.set(p, String(v)); return true } }) }
  const win = {
    window: W, self: W, top: W, parent: W, document, Event, CustomEvent: Event, MouseEvent: Event, KeyboardEvent: Event, InputEvent: Event, PointerEvent: Event, EventTarget,
    addEventListener: (t, f, o) => targets.get(W).addEventListener(t, f, o), removeEventListener: (t, f) => targets.get(W).removeEventListener(t, f), dispatchEvent: (e) => send(W, e),
    setTimeout: (f, ms, ...a) => later(a.length ? () => f(...a) : f, ms), setInterval: (f, ms, ...a) => later(a.length ? () => f(...a) : f, ms, Math.max(4, +ms || 0)), clearTimeout: drop, clearInterval: drop, requestAnimationFrame: (f) => later(() => f(clock), 16), cancelAnimationFrame: drop, requestIdleCallback: (f) => later(() => f({ didTimeout: false, timeRemaining: () => 10 }), 1), queueMicrotask: (f) => { Promise.resolve().then(f) },
    console: Object.fromEntries(['log', 'info', 'warn', 'error', 'debug', 'table', 'group', 'groupCollapsed', 'groupEnd', 'time', 'timeEnd', 'assert', 'count', 'trace', 'dir'].map((k) => [k, () => {}])),
    localStorage: store(), sessionStorage: store(), innerWidth: 1280, innerHeight: 800, outerWidth: 1280, outerHeight: 900, devicePixelRatio: 1, scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0, screenX: 0, screenY: 0, isSecureContext: true, name: '', closed: false, length: 0,
    screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040, colorDepth: 24 }, location: { href: 'http://localhost/page.html', origin: 'http://localhost', protocol: 'http:', host: 'localhost', hostname: 'localhost', port: '', pathname: '/page.html', search: '', hash: '', reload() {}, assign() {}, replace() {}, toString() { return this.href } }, history: { length: 1, state: null, pushState() {}, replaceState() {}, back() {}, forward() {}, go() {} },
    navigator: guard({ userAgent: 'Mozilla/5.0 Chrome/140.0', language: 'en-US', languages: ['en-US'], onLine: true, platform: 'Win32', maxTouchPoints: 0, clipboard: { writeText: () => Promise.resolve() }, cookieEnabled: true }, new Set(['geolocation', 'mediaDevices', 'serviceWorker', 'storage', 'permissions', 'userAgentData', 'gpu', 'share', 'connection', 'hardwareConcurrency', 'deviceMemory', 'vibrate', 'getGamepads']), 'navigator'),
    performance: { now: () => clock, mark() {}, measure() {}, timeOrigin: Date.now() }, crypto: { randomUUID: () => '3f2b8c1e-7a54-4d1b-9e0c-5a6d7e8f9012', getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 4294967296); return a } },
    alert() {}, confirm: () => true, prompt: () => null, print() {}, open: () => null, close() {}, focus() {}, blur() {}, stop() {}, scroll() {}, scrollTo() {}, scrollBy() {}, matchMedia: (q) => ({ matches: false, media: String(q), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    getComputedStyle: () => ({ getPropertyValue(k) { if (/^--/.test(k)) { const m = new RegExp(k.replace(/[-]/g, '\\-') + '\\s*:\\s*([^;}]+)').exec(document._all().filter((e) => e.localName === 'style').map((e) => e.textContent).join('\n')); return m ? m[1].trim() : '' } skip('getComputedStyle'); return '' } }),
    fetch: () => { waiting = true; return new Promise(() => {}) }, Image: function () { return make('img') }, Option: function (t, v) { const o = make('option'); if (t !== undefined) o.textContent = t; if (v !== undefined) o.value = v; return o },
    MutationObserver: class { observe() {} disconnect() {} takeRecords() { return [] } }, ResizeObserver: class { constructor(f) { this.f = f } observe(target) { later(() => this.f([{ target, contentRect: target.getBoundingClientRect(), contentBoxSize: [{ inlineSize: 800, blockSize: 400 }] }], this), 1) } unobserve() {} disconnect() {} }, IntersectionObserver: class { constructor(f) { this.f = f } observe(target) { later(() => this.f([{ target, isIntersecting: true, intersectionRatio: 1, boundingClientRect: target.getBoundingClientRect() }], this), 1) } unobserve() {} disconnect() {} takeRecords() { return [] } },
  }
  for (const [k, v] of Object.entries(win)) Object.defineProperty(W, k, { configurable: true, writable: true, value: v })
  for (const k of KNOWN.win) if (!(k in W)) Object.defineProperty(W, k, { configurable: true, get() { skip(k); return undefined }, set(v) { Object.defineProperty(W, k, { configurable: true, writable: true, value: v }) } })

  // Chart.js is loaded from the web by nearly every page with a chart. Its shape is known, so the values that a page gives it can be looked at.
  const charts = []
  if (chart) {
    const loose = () => new Proxy(function () {}, { get: (t, p) => (typeof p === 'symbol' ? undefined : (t['_' + p] ??= loose())), set: (t, p, v) => { t['_' + p] = v; return true }, apply: () => undefined })
    const C = class Chart {
      constructor(where, config) {
        const c = typeof where === 'string' ? document.getElementById(where) : where && where.length && where[0] ? where[0] : where, canvas = c && c.canvas ? c.canvas : c
        if (!canvas || !canvas.getContext) { fail(wrong('Failed to create chart: can\'t acquire context from the given item')); this.data = config?.data ?? { datasets: [] }; this.options = config?.options ?? {}; return }
        if (chart > 2 && canvas._chart) throw wrong(`Canvas is already in use. Chart with ID '${canvas._chart.id}' must be destroyed before the canvas with ID '${canvas.id}' can be reused.`, Error)
        this.id = String(charts.length); this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.config = config; this.data = config?.data ?? { datasets: [], labels: [] }; this.data.datasets ??= []; this.data.labels ??= []; this.options = config?.options ?? {}; this.type = config?.type
        for (const k of ['plugins', 'scales']) this.options[k] ??= {}
        canvas._chart = this; canvas._drawn = true; charts.push(this)
      }
      update() {} render() {} resize() {} reset() {} stop() { return this } clear() { return this } destroy() { if (this.canvas) this.canvas._chart = null; this.gone = true }
      toBase64Image() { return 'data:,' } setDatasetVisibility() {} isDatasetVisible() { return true } getDatasetMeta() { skip('getDatasetMeta'); return {} } show() {} hide() {} toggleDataVisibility() {}
      static register() {} static unregister() {} static getChart(k) { const c = typeof k === 'string' ? document.getElementById(k) : k?.canvas ?? k; return c?._chart ?? undefined }
    }
    C.defaults = loose(); C.version = '4.4.0'; C.helpers = loose(); C.instances = {}
    Object.defineProperty(W, 'Chart', { configurable: true, writable: true, value: C })
  }

  const run = (span) => { let n = 0; const end = clock + span; while (n++ < 400) { jobs.sort((a, b) => a.at - b.at || a.id - b.id); const j = jobs[0]; if (!j || j.at > end) break; clock = Math.max(clock, j.at); if (j.every) j.at = clock + j.every; else jobs.shift(); try { j.fn() } catch (e) { fail(e) } } clock = end }
  const BAD = /(?<![\w"'])(?:NaN|undefined|Infinity|\[object \w+\])(?![\w"'])/
  const shown = () => {
    const out = []
    const walk = (n) => { for (const k of n._kids) { if (k.nodeType === 3) { if (BAD.test(k.data) && !k._old) out.push({ text: n._text.slice(0, 60), id: n.id || n.closest('[id]')?.id || '', tag: n.localName }) } else if (!/^(?:script|style|template|noscript|textarea|code|pre)$/.test(k.localName) && !(k.style.display === 'none') && !k.hidden) walk(k) } }
    if (document._kids[0]) walk(document._kids[0]._kids[1])
    return out
  }
  const seen = (n, out = []) => { for (const k of n?._kids || []) { if (k.nodeType === 3) { if (k.data.trim()) out.push(k.data.trim()) } else if (!/^(?:script|style|template|noscript)$/.test(k.localName)) seen(k, out) } return out }
  const steps = build(html, document, true)
  const num = (s) => { const m = /^[^\d-]*(-?\d[\d,]*(?:\.\d+)?)\s*([kmb])?[^\d]*$/i.exec(s); return m ? +m[1].replace(/,/g, '') * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1) : NaN }
  const near = (s, v) => { const n = num(s); return n === v || Math.abs(n - v) <= Math.abs(v) * 0.006 || Math.abs(n - v) < 0.051 }
  // The text that only repeats the value of the field itself is no answer to it.
  const same = (a, b) => a.rest === b.rest && a.words.length === b.words.length && a.words.every((s, i) => s === b.words[i] || (near(s, a.v) && near(b.words[i], b.v)))
  const view = (e) => ({ v: +e.value, words: [...seen(document.body), ...document._all().filter((x) => x !== e && x.localName === 'input').map((x) => String(x.value))], rest: JSON.stringify([document._all().map((x) => x.getAttribute('class') + '|' + x.getAttribute('style') + '|' + (x._log || '')).join('~'), charts.filter((c) => !c.gone).map((c) => [c.data.labels, (c.data.datasets || []).map((d) => d && d.data)])]) })
  const fresh = () => { for (const x of document._all()) if (x.localName === 'canvas') x._log = '' }
  const give = (e, v) => { fresh(); e.value = String(v); send(e, new Event('input', { bubbles: true })); send(e, new Event('change', { bubbles: true })); run(600); return view(e) }
  const free = (e) => e.localName === 'input' && /^(?:number|range)$/.test(e.type) && !e.disabled && !e.hasAttribute('readonly')
  // Other values that the field can take.
  const others = (e) => {
    const v = +e.value || 0, at = (n, d) => { const x = e.getAttribute(n); return x === null || x === '' || !isFinite(x) ? d : +x }, lo = at('min', e.type === 'range' ? 0 : -Infinity), hi = at('max', e.type === 'range' ? 100 : Infinity), whole = Number.isInteger(at('step', 1)) && Number.isInteger(v)
    return (e.type === 'range' || isFinite(hi - lo) ? [v + (hi - lo) * 0.2, v - (hi - lo) * 0.2, lo + (hi - lo) * 0.02, hi] : [v * 1.3 + (v ? 0 : 10), v * 0.6, v * 4, v * 0.05]).map((x) => (whole ? Math.round(x) : +x.toFixed(4))).filter((x) => x !== v && x >= lo && x <= hi)
  }
  const api = {
    next() { const s = steps.next(); if (s.done) return null; const e = current; return JSON.stringify({ at: s.value.at, code: e.textContent, src: e.getAttribute('src'), type: (e.getAttribute('type') || '').toLowerCase(), wait: e.hasAttribute('defer') || (e.getAttribute('type') || '').toLowerCase() === 'module' }) },
    fail: (e) => fail(e, 'load'),
    parsed() { document._parsed = true; document._open = true; document.readyState = 'interactive'; const mark = (n) => { for (const k of n._kids) k.nodeType === 3 ? (api.old.has(k.data) && (k._old = true)) : mark(k) }; mark(document) },
    old: new Set(html.replace(/<script\b[^]*?<\/script\s*>/gi, '').split(/<[^>]*>/).filter((s) => BAD.test(s)).map(dec)),
    ready() { fired = 'load'; send(document, new Event('DOMContentLoaded', { bubbles: true })); document.readyState = 'complete'; send(W, new Event('load')); const b = document.body?.getAttribute('onload'); if (b) try { new Function(b).call(W) } catch (e) { fail(e) } run(20) },
    wait() { run(2500) },
    // Every field says that it was changed, and every button is pressed once.
    fields() { let n = 0; for (const e of document._all()) if (/^(?:input|select|textarea)$/.test(e.localName) && !e.disabled && !/^(?:file|button|submit|reset|hidden)$/.test(e.type) && n++ < 14) { fired = 'change ' + (e.id || e.name || e.type); if (e.type === 'checkbox') e.checked = !e.checked; send(e, new Event('input', { bubbles: true })); send(e, new Event('change', { bubbles: true })); run(300) } },
    press() { let n = 0; for (const e of document._all()) if (e.localName === 'button' && !e.disabled && e.isConnected && n++ < 10) { fired = 'click ' + (e._text.slice(0, 40) || e.id); send(e, new Event('click', { bubbles: true })); run(300) } },
    // What a person sees when the page has opened.
    look: () => JSON.stringify({ words: seen(document.body).join(' ').slice(0, 20000), fields: document._all().filter((e) => /^(?:input|select|textarea)$/.test(e.localName) && e.type !== 'hidden').slice(0, 40).map((e) => ({ id: e.id || e.name || '', type: e.localName === 'input' ? e.type : e.localName, value: String(e.value).slice(0, 40), set: e._v !== undefined || !e.getAttribute || e.getAttribute('value') !== null })) }),
    // Every field of numbers gets another value. Where the page answers to the others and nothing at all moves for one, that one does nothing.
    dead() {
      const all = document._all(), had = errors.length, sure = unsure, still = waiting
      const list = all.filter(free).slice(0, 14)
      // Where a choice decides which fields count, or a button has to be pressed first, a field may rest.
      // On a page that starts with zeros nothing can move, whatever the script does.
      if (list.length < 2 || list.filter((e) => !+e.value).length * 2 > list.length || all.some((e) => e.localName === 'button' && /\b(?:add|calc\w*|apply|update|submit|save|go|run|generate|compute|start|search|show|convert)\b/i.test(e._text)) || all.some((e) => e.localName === 'select' || (e.localName === 'input' && /^(?:checkbox|radio)$/.test(e.type)))) return '[]'
      // Without an id a field is known by the words that stand before it.
      const label = (e) => { for (let n = e.parentNode, k = 0; n && n.localName !== 'body' && k < 3; n = n.parentNode, k++) { const t = seen(n).join(' ').replace(/\s+/g, ' ').trim(); if (t) return t.slice(0, 40) } return e.type === 'range' ? 'slider ' + (all.filter((x) => x.localName === 'input' && x.type === 'range').indexOf(e) + 1) : e.type }
      const quiet = [], live = []
      for (const e of list) {
        const was = e.value, tries = others(e)
        if (!tries.length) continue
        const first = give(e, was)
        ;(tries.some((x) => !same(first, give(e, x))) ? live : quiet).push(e)
        give(e, was)
      }
      errors.length = had; unsure = sure; waiting = still
      return JSON.stringify(live.length ? quiet.map((e) => ({ id: e.id || e.name || label(e), type: e.type })) : [])
    },
    // A slider with a box for the same number, where one does not follow the other, and sliders that count only when a button is pressed.
    loose() {
      const all = document._all(), list = all.filter(free), had = errors.length, sure = unsure, still = waiting, ranges = list.filter((e) => e.type === 'range' && e.id).slice(0, 24), pairs = []
      let press = ''
      const stem = (e) => e.id.toLowerCase().replace(/(?:number|num|input|inp|value|val|range|slider|sld|box|field|text|txt)/g, '').replace(/[^a-z\d]/g, ''), set = (e, v) => { const old = e.value; e.value = String(v); send(e, new Event('input', { bubbles: true })); send(e, new Event('change', { bubbles: true })); run(100); return old }
      for (const r of ranges) {
        let box = null
        for (let n = r.parentNode, k = 0; n && n.localName !== 'body' && k < 3 && !box; n = n.parentNode, k++) { const own = list.filter((e) => n.contains(e)); if (own.length > 2) break; if (own.length === 2) box = own.find((e) => e.type === 'number') }
        if (!box && stem(r)) { const alike = list.filter((e) => e !== r && stem(e) === stem(r)); if (alike.length === 1 && alike[0].type === 'number') box = alike[0] }
        if (!box?.id || +box.value !== +r.value) continue
        const v = others(r)[0]
        if (v === undefined) continue
        const a = r.value, b = box.value
        set(r, v); const led = +box.value === +r.value
        r.value = a; box.value = b
        set(box, v); const back = +box.value === +r.value
        r.value = a; box.value = b; set(box, b); r.value = a; box.value = b
        if (!led || !back) pairs.push([r.id, box.id, led])
      }
      if (!pairs.length && ranges.length > 1) {
        const buttons = all.filter((e) => e.localName === 'button' && !e.disabled && /^\s*[\w$]+\(\s*\)\s*;?\s*$/.test(e.getAttribute('onclick') || '') && !/reset|clear|default|export|download|print|theme|load/i.test(e._text + e.getAttribute('onclick')))
        const quiet = buttons.length && ranges.every((r) => { const was = r.value, first = give(r, was), v = others(r)[0], ok = v === undefined || same(first, give(r, v)); give(r, was); return ok })
        // Pressed twice it has to show the same, or it adds something each time.
        const push = (b) => { fresh(); send(b, new Event('click', { bubbles: true })); run(600); return view(ranges[0]) }
        for (const b of quiet ? buttons : []) {
          const one = push(b), two = push(b), moves = ranges.filter((r) => { const was = r.value, v = others(r)[0]; if (v === undefined) return false; r.value = String(v); const now = push(b); r.value = was; push(b); return JSON.stringify(now.words) !== JSON.stringify(one.words) || now.rest !== one.rest })
          if (JSON.stringify([one.words, one.rest]) === JSON.stringify([two.words, two.rest]) && moves.length * 2 > ranges.length) { press = b.getAttribute('onclick').trim().replace(/;$/, ''); break }
        }
      }
      errors.length = had; unsure = sure; waiting = still
      return JSON.stringify({ pairs, press })
    },
    state: () => JSON.stringify({ unsure, waiting, errors, shown: unsure || waiting ? [] : shown(), charts: unsure || waiting ? [] : charts.filter((c) => !c.gone && c.canvas.isConnected).map((c) => ({ id: c.canvas.id, labels: Array.isArray(c.data.labels) ? c.data.labels.length : 0, sets: (Array.isArray(c.data.datasets) ? c.data.datasets : []).map((d) => ({ label: String(d?.label ?? ''), size: Array.isArray(d?.data) ? d.data.length : -1, bad: Array.isArray(d?.data) ? d.data.filter((v) => v === undefined || (typeof v === 'number' && !isFinite(v)) || (v && typeof v === 'object' && 'y' in v && typeof v.y === 'number' && !isFinite(v.y))).length : 0 })) })), blank: unsure || waiting ? [] : document._all().filter((e) => e.localName === 'canvas' && !e._drawn && /chart|graph|plot|diagram/i.test(e.id + ' ' + e.className)).map((e) => e.id || 'canvas') }),
  }
  return api
}
/* eslint-enable */

// The child: reads {html, files, chart} and prints what happened.
function child() {
  const { html, files, chart } = JSON.parse(require('node:fs').readFileSync(0, 'utf8')), ctx = vm.createContext(vm.constants.DONT_CONTEXTIFY, { microtaskMode: 'afterEvaluate' }), out = { broken: '' }
  const api = vm.runInContext('(' + browser + ')', ctx, { filename: 'fc-stand-in' })(html, KNOWN, chart), late = []
  Object.defineProperty(ctx, '__fcPage', { value: api, configurable: true })
  const call = (what) => vm.runInContext(`__fcPage.${what}()`, ctx, { filename: 'fc-stand-in', timeout: 2500 })
  process.on('unhandledRejection', (e) => api.fail(e))
  const run = (s) => {
    const file = s.src && files[s.src], code = s.src ? file ?? '' : s.code
    if (!code.trim() || (s.type && !/^(?:text|application)\/(?:java|ecma)script$|^module$/.test(s.type))) return
    const line = s.src ? 0 : html.slice(0, s.at).split('\n').length - 1
    try { vm.runInContext(s.type === 'module' ? `(async()=>{${code}\n})()` : code, ctx, { filename: s.src || 'page.html', lineOffset: line, timeout: 2500 }) } catch (e) { if (e?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e; api.fail(e) }
  }
  const say = () => { const s = JSON.parse(api.state()); return s }
  // "els.cashInput.value" where the object calls it cashIn: which names it has instead says more than the error.
  const names = (e) => {
    const prop = /^Cannot (?:read|set) properties of undefined \((?:reading|setting) '([\w$]+)'\)$/.exec(e.message)?.[1], at = /page\.html:(\d+):\d+/.exec(e.stack)?.[1], line = at && html.split('\n')[at - 1]
    for (const m of prop ? line.matchAll(new RegExp(String.raw`(?<![\w$.\])])([A-Za-z_$][\w$]*)\.([\w$]+)\.${prop.replace(/\$/g, '\\$&')}(?![\w$])`, 'g')) : []) try {
      const has = JSON.parse(vm.runInContext(`JSON.stringify(${m[1]} && typeof ${m[1]} === 'object' && !(${JSON.stringify(m[2])} in ${m[1]}) ? Object.keys(${m[1]}) : [])`, ctx, { timeout: 500 }))
      if (has.length) return { of: m[1], no: m[2], has: has.slice(0, 40) }
    } catch {}
  }
  const finish = () => { for (const s of [out.open, out.fields, out.press]) for (const e of s?.errors.slice(0, 2) || []) e.names = names(e); process.stdout.write(JSON.stringify(out)); process.exit(0) }
  try {
    for (let s; (s = call('next')); ) { s = JSON.parse(s); s.wait ? late.push(s) : run(s) }
    call('parsed'); late.forEach(run); call('ready')
  } catch (e) { out.broken = String(e?.message); return finish() }
  // What a promise brings comes a moment later.
  setImmediate(() => {
    try { call('wait'); out.open = say(); if (!out.open.errors.length && !out.open.unsure) { if (!out.open.waiting) { out.look = JSON.parse(call('look')); try { out.loose = JSON.parse(call('loose')); out.dead = JSON.parse(call('dead')) } catch { return finish() } } call('fields'); out.fields = say(); if (!out.fields.errors.length && !out.fields.unsure) { call('press'); out.press = say() } } } catch (e) { out.broken ||= String(e?.message) }
    setImmediate(finish)
  })
}
// What a page may load from outside without anything being unknown: Chart.js has a stand in, and the others only change the look.
const LOOK = /^https?:\/\/(?:cdn\.tailwindcss\.com|kit\.fontawesome\.com|use\.fontawesome\.com|cdn\.jsdelivr\.net\/npm\/@tailwindcss\/browser)(?:[/?@]|$)/i
const CHART = /^https?:\/\/[^\s?]*?\/(?:chart\.js|Chart\.js)(?:[@/]v?(\d+)[\d.]*)?(?:\/(?:dist\/)?chart(?:\.umd)?(?:\.min)?\.js)?(?:\?.*)?$/i
const old = new Map(), node = path.join(__dirname, '..', 'runtime', 'harness', process.platform === 'win32' ? 'node.exe' : 'node')
// The page with what it loads, or null where it needs something that is not here.
function whole(html, folder) {
  const files = {}
  let chart = 0
  for (const { src, module, code } of require('./page-script.cjs').scripts(html)) {
    if ((module && /^\s*(?:import|export)\b/m.test(code)) || /\bimport\s*\(/.test(code)) return null
    if (src === undefined) continue
    const lib = CHART.exec(src)
    if (lib) { chart = +lib[1] || 4; continue }
    if (LOOK.test(src)) { files[src] = 'var tailwind = {}'; continue }
    if (!folder || /^(?:[a-z][\w+.-]*:|\/)/i.test(src)) return null
    const file = path.resolve(folder, decodeURI(src.split(/[?#]/)[0]))
    if (path.relative(folder, file).startsWith('..')) return null
    try { if (fs.statSync(file).size > 1e6) return null; files[src] = fs.readFileSync(file, 'utf8') } catch { return null }
    if (/^\s*(?:import|export)\b|\bimport\s*\(/m.test(files[src])) return null
  }
  return { html, files, chart }
}
function start(page) {
  const key = require('node:crypto').createHash('sha1').update(JSON.stringify(page)).digest('hex')
  if (old.has(key)) return old.get(key)
  const program = fs.existsSync(node) ? node : process.versions.electron ? '' : process.execPath
  let out = null
  if (program) {
    const r = spawnSync(program, ['--permission', '--allow-fs-read=' + __filename, __filename], { input: JSON.stringify(page), encoding: 'utf8', timeout: 8000, windowsHide: true, maxBuffer: 5e6, env: { SystemRoot: process.env.SystemRoot || '' } })
    try { out = JSON.parse(r.stdout) } catch {}
  }
  old.set(key, out)
  if (old.size > 20) old.delete(old.keys().next().value)
  return out
}
// "out.table.querySelector is not a function": the name was filled some lines before, with a list of elements, and a list can do other things.
const ONE = /^(?:querySelector(?:All)?|getContext|addEventListener|appendChild|append|setAttribute|getAttribute|removeAttribute|insertAdjacentHTML|closest|focus|click|remove|matches|getBoundingClientRect|insertRow|replaceChildren)$/
function ofMany(name, does, code) {
  if (!ONE.test(does)) return ''
  const own = name.split('.').at(-1).replace(/\$/g, '\\$'), m = new RegExp(String.raw`(?<![\w$])${own}\s*[:=](?!=)[^;\n]*?\b(querySelectorAll|getElementsBy(?:ClassName|TagName|Name))\s*\(`).exec(code)
  return m ? `. "${name}" was set in line ${code.slice(0, m.index).split('\n').length} with ${m[1]}, which gives a list of elements, and a list has no ${does}. Set it with querySelector or getElementById to one element there` : ''
}
// The error in plain words, or '' where another browser could do better than the stand in.
function said(e, html, files) {
  const all = [...e.stack.split('\n').filter((l) => /^\s+at /.test(l)).join('\n').matchAll(/(?:^|[\s(])([^\s()]+):(\d+):\d+\)?$/gm)], text = (m) => (m[1] === 'page.html' ? html : files[m[1]] || '').split('\n')[m[2] - 1]?.trim(), cut = (s) => (s.length > 140 ? s.slice(0, 140) + '...' : s)
  // Browsers and Chart.js throw errors of their own, and there the line of the page is the one that called them.
  const at = e.meant ? all.find(text) : all[0], line = at && text(at)
  if (e.name === 'SyntaxError' || !line || (!e.meant && /fc-stand-in/.test(at[1]))) return ''
  const name = e.name === 'ReferenceError' && /^([\w$]+) is not defined$/.exec(e.message)?.[1]
  // The browser knows an element by its id, and perhaps a name that is missing here.
  if (name && !LIBRARY.test(name) && (/^[A-Z]/.test(name) || new RegExp(String.raw`\b(?:id|name)\s*=\s*["']?${name.replace(/\$/g, '\\$')}(?![\w-])`).test(html))) return ''
  if (e.name === 'ReferenceError' && !name && !/before initialization/.test(e.message)) return ''
  // "fmt(n)" is right, and who calls it with nothing is not.
  const from = all.slice(all.indexOf(at) + 1).find((m) => text(m) && m[2] !== at[2])
  const hint = name && LIBRARY.test(name) ? `. The page never loads ${name === 'Chart' ? 'Chart.js' : name}: add its <script src> before this script` : ''
  const list = /^([\w$.]+)\.(\w+) is not a function$/.exec(e.message), found = list && ofMany(list[1], list[2], at[1] === 'page.html' ? html : files[at[1]] || '')
  return `${e.name}: ${e.message.slice(0, 160)}, in line ${at[2]}${at[1] === 'page.html' ? '' : ' of ' + at[1]}: ${cut(line)}${from ? ` (called in line ${from[2]}: ${cut(text(from))})` : ''}${hint}${found || ''}${e.names ? `. "${e.names.of}" has no "${e.names.no}", its names are ${e.names.has.slice(0, 14).join(', ')}${e.names.has.length > 14 ? ' and more' : ''}` : ''}`
}
// Where the script reads a field that changes nothing, and where the value goes from there.
function trail(id, html) {
  const own = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), lines = html.split('\n'), cut = (s) => (s.trim().length > 110 ? s.trim().slice(0, 110) + '...' : s.trim())
  for (const s of require('./page-script.cjs').scripts(html)) {
    const from = html.slice(0, s.at).split('\n').length, m = new RegExp(String.raw`(?<![\w$.])([\w$]+)\s*=(?!=)[^;,\n]*?\(\s*["'\`]#?${own(id)}["'\`]\s*\)[^;,\n]*`).exec(s.code)
    if (!m || !/value/.test(m[0])) continue
    // Several statements in one line leave nothing to point at.
    const at = s.code.slice(0, m.index).split('\n').length - 1, used = (name) => s.code.split('\n').flatMap((l, i) => (new RegExp(String.raw`(?<![\w$.'"-])${own(name)}(?![\w$'"-]|\s*:(?!:))`).test(l) ? [i] : []))
    const rest = used(m[1]).filter((i) => i !== at)
    if ((s.code.split('\n')[at].match(/;/g) || []).length > 2) return ''
    if (!rest.length) return `"${id}" is read in line ${at + from} into ${m[1]}, and ${m[1]} is used nowhere after that`
    if (rest.length > 4) return ''
    const ends = rest.flatMap((i) => { const y = /^\s*(?:const|let|var)\s+([\w$]+)\s*=/.exec(s.code.split('\n')[i])?.[1]; return y && used(y).length === 1 ? [`${y} of line ${i + from} is used nowhere`] : [] })
    return `"${id}" is read in line ${at + from} into ${m[1]}, which stands after that only in ${rest.map((i) => `line ${i + from} (${cut(lines[i + from - 1])})`).join(', ')}${ends.length ? ', and ' + ends.join(', and ') : ''}`
  }
  return ''
}
const quoted = (l) => l.slice(0, 5).map((x) => `"${x}"`).join(', ')
// What goes wrong when the page is opened, changed and pressed. Each fault is one that a real browser shows as well.
function tell(html, folder) {
  const page = whole(html, folder), run = page && start(page), out = []
  if (!run || run.broken) return out
  for (const [k, when] of [['open', 'as soon as it is opened'], ['fields', 'when a field is changed'], ['press', 'when a button is pressed']]) {
    const state = run[k]
    if (!state) break
    for (const e of state.errors) {
      const s = said(e, html, page.files), what = /^(?:change|click) (.+)$/.exec(e.where)?.[1]
      if (s && !out.length) out.push(`stops with an error ${k === 'fields' && what ? `when the field "${what}" is changed` : k === 'press' && what ? `when the button "${what}" is pressed` : when}, and what comes after it never runs. ${s}`)
    }
    if (k !== 'open') continue
    const words = [...new Set(state.shown.map((s) => /NaN|undefined|Infinity|\[object \w+\]/.exec(s.text)[0]))], ids = [...new Set(state.shown.map((s) => s.id || `<${s.tag}>`))]
    if (words.length) out.push(`shows ${quoted(words)} to the person in ${quoted(ids)} as soon as it is opened, where a value belongs. Look at what the script reads there: a name that the data does not have, an element without a value, or a function that gives nothing back`)
    for (const c of state.charts) {
      const bad = c.sets.filter((d) => d.size && d.bad === d.size), few = c.sets.filter((d) => d.size === 1 && c.labels > 2)
      if (bad.length) out.push(`has the chart "${c.id}" without one real number in ${quoted(bad.map((d) => d.label || 'its data'))}, so it stays empty`)
      else if (few.length) out.push(`has the chart "${c.id}" with ${c.labels} labels and only one value in ${quoted(few.map((d) => d.label || 'its data'))}`)
    }
    if (out.length) break
  }
  if (!out.length && run.dead?.length) {
    const code = require('./page-script.cjs').scripts(html).map((s) => s.code).join('\n'), way = run.dead.slice(0, 3).map((d) => trail(d.id, html)).filter(Boolean)
    out.push(`has ${run.dead.length > 1 ? 'fields that change' : 'a field that changes'} nothing on the page: ${quoted(run.dead.map((d) => d.id))}. Every other result stays as it is when a person sets ${run.dead.length > 1 ? 'them' : 'it'} to another value${/\bcompute|\bcalc|\bupdate|\brender/i.test(code) ? ', so the script reads the value and leaves it out of its sums, or never reads it' : ''}.${way.length ? ' ' + way.join('. ') + '.' : ''} Use ${run.dead.length > 1 ? 'them' : 'it'} in the results that depend on ${run.dead.length > 1 ? 'them' : 'it'}`)
  }
  return out
}
// The words and fields of the page as it stands right after opening. Null where that is not certain.
function look(html, folder) {
  const page = whole(html, folder), run = page && start(page)
  return run && !run.broken && !run.open?.errors.length && run.look ? run.look : null
}
// "cash" is a slider and "cashNum" its box, and the script reads only the box. Or the sliders count only after a press on "Recalculate".
// The page with a few lines that connect them, or null when there is nothing to connect or the page run again does not show that it works.
const TIE = (pairs) => `<script>
// Each slider and its box always hold the same number.
document.addEventListener('DOMContentLoaded', () => {
  for (const [a, b] of ${JSON.stringify(pairs)}) {
    const slider = document.getElementById(a), box = document.getElementById(b)
    let busy = false
    const lead = (from, to) => from.addEventListener('input', () => {
      if (busy || to.value === from.value) return
      busy = true
      to.value = from.value
      to.dispatchEvent(new Event('input', { bubbles: true }))
      to.dispatchEvent(new Event('change', { bubbles: true }))
      busy = false
    })
    lead(slider, box)
    lead(box, slider)
  }
})
</script>
`
// A slider that cannot stand on the value it is given: value="255000" with min="50000" and step="10000" opens as 260000. The first smaller step that reaches it is taken, and a limit that lies before it moves.
function reach(html) {
  const said = []
  const text = html.replace(/<!--[^]*?-->|<(script|style|textarea|template)\b[^]*?<\/\1\s*>|<input\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => {
    if (!/^<input/i.test(tag)) return tag
    const get = (n) => { const m = new RegExp(String.raw`\s${n}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`, 'i').exec(tag); return m ? (m[1] ?? m[2] ?? m[3]).trim() : null }, n = (k, d) => { const x = get(k); return x === null || x === '' ? d : +x }
    if (!/^range$/i.test(get('type') || '') || !get('value') || get('min') === null) return tag
    const v = +get('value'), lo = n('min', 0), hi = n('max', 100), step = n('step', 1)
    if (![v, lo, hi].every(Number.isFinite) || hi <= lo) return tag
    const put = (k, x) => { x = String(+x.toFixed(9)); tag = get(k) === null ? tag.replace(/\s*\/?>$/, (e) => ` ${k}="${x}"${e}`) : tag.replace(new RegExp(String.raw`(\s${k}\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s"'>]+)`, 'i'), (_, a) => `${a}"${x}"`) }, name = get('id') || get('name') || 'a slider', was = []
    if (v > hi) put('max', v * 2), was.push(`max from ${hi} to ${v * 2}`)
    if (v < lo) put('min', v < 0 ? v * 2 : 0), was.push(`min from ${lo} to ${v < 0 ? v * 2 : 0}`)
    const from = Math.min(lo, v < lo ? (v < 0 ? v * 2 : 0) : lo), fits = (s) => { const k = (v - from) / s; return Math.abs(k - Math.round(k)) < 1e-6 }
    if (step > 0 && !fits(step)) { const next = [2, 5, 10, 20, 50, 100, 200, 500, 1000, 10000, 100000].map((d) => step / d).find(fits); if (next) put('step', next), was.push(`step from ${step} to ${+next.toFixed(9)}`) }
    if (was.length) said.push(`"${name}" got its ${was.join(' and its ')}, because it could not stand on ${v}`)
    return tag
  })
  return said.length ? { text, said: `changed ${said.length > 1 ? 'some sliders' : 'a slider'}: ${said.slice(0, 5).join('; ')}` } : null
}
const LIVE = (press) => `<script>
// The page answers while a slider moves, without a press on the button.
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('input[type="range"]').forEach((slider) => slider.addEventListener('input', () => { ${press} }))
})
</script>
`
function tie(html, folder, put = (block) => { const at = html.search(/<\/body\s*>(?![^]*<\/body\s*>)/i); return at < 0 ? '' : html.slice(0, at) + block + html.slice(at) }) {
  if (!/\brange\b/.test(html)) return null
  const page = whole(html, folder), run = page && start(page), found = run && !run.broken && !run.open?.errors.length && !run.fields?.errors.length && run.loose
  if (!found || (!found.pairs.length && !found.press)) return null
  const text = put(found.pairs.length ? TIE(found.pairs.map((p) => p.slice(0, 2))) : LIVE(found.press)), next = text && whole(text, folder), now = next && start(next)
  if (!now || now.broken || now.open?.errors.length || now.fields?.errors.length || !now.loose || now.loose.pairs.length || now.loose.press) return null
  return { text, tied: found.pairs.length ? `connected ${found.pairs.length > 1 ? 'the sliders' : 'the slider'} ${quoted(found.pairs.map((p) => p[0]))} with ${found.pairs.length > 1 ? 'their boxes' : 'its box'} ${quoted(found.pairs.map((p) => p[1]))}, because one did not follow the other` : `made the sliders call ${found.press} while they move, because they only counted after a press on the button` }
}
if (require.main === module) child()
// "const mrr = ..." and later "mrr = mrr * 1.05", or the same name declared twice in one block: no line of the page runs then. The model that wrote it took five
// tries at other lines. A name that gets a new value is one that may change, so "let" is what was meant. Kept only when the page runs without an error after it.
function heal(html, folder) {
  const { scripts, reader } = require('./page-script.cjs'), did = []
  let text = html, at = html.length, end = 0
  const swap = (from, to, put) => { text = text.slice(0, from) + put + text.slice(to); const by = put.length - (to - from); at = Math.min(at, from); end = Math.max(end >= to ? end + by : end, from + put.length) }
  const line = (i) => text.slice(0, i).split('\n').length, own = (s) => s.replace(/\$/g, '\\$')
  // The "const" above this place that declares the name.
  const loosen = (name, before) => {
    const s = scripts(text).find((x) => x.src === undefined && x.at <= before && before <= x.at + x.code.length), all = s ? [...text.slice(s.at, before).matchAll(new RegExp(String.raw`(?<![\w$.])(const|let)(\s+(?:[^;\n]*?[,{[]\s*)?${own(name)}\s*(?=[=,}\]]|\bof\b))`, 'g'))] : [], m = all.at(-1)
    if (!m) return 0
    const from = s.at + m.index
    if (m[1] === 'const') swap(from, from + 5, 'let')
    return line(from)
  }
  for (let i = 0; i < 5; i++) {
    const twice = scripts(text).filter((s) => s.src === undefined && !s.module).map((s) => { const m = /^(?:SyntaxError: )?Identifier '([\w$]+)' has already been declared/m.exec(reader(s.code) || ''); return m && { s, name: m[1], line: reader.line } }).find(Boolean)
    if (twice) {
      const from = twice.s.at + twice.s.code.split('\n').slice(0, twice.line - 1).join('\n').length, stop = text.indexOf('\n', from + 1), row = text.slice(from, stop < 0 ? undefined : stop), m = new RegExp(String.raw`(?<![\w$.])(?:const|let)\s+(${own(twice.name)}\s*=(?!=)[^,;()[\]{}]*)([,;]|$)`).exec(row)
      if (!m) return null
      const b = from + m.index
      swap(b, b + m[0].length, m[1].trimEnd() + ';' + (m[2] === ',' ? ' let' : ''))
      const first = loosen(twice.name, b - 1)
      if (!first) return null
      did.push(`took the second declaration of "${twice.name}" out, in line ${line(b)}, because line ${first} declares it already`)
      continue
    }
    const page = whole(text, folder), run = page && start(page)
    if (!run || run.broken) return null
    const e = [run.open, run.fields, run.press].flatMap((s) => s?.errors || [])[0]
    if (!e) return did.length ? { text, said: did.join(', and '), at, end } : null
    const place = /page\.html:(\d+):(\d+)/.exec(e.stack)
    if (!/^Assignment to constant variable/.test(e.message) || !place) return null
    const from = text.split('\n').slice(0, place[1] - 1).join('\n').length + (place[1] > 1 ? 1 : 0), row = text.slice(from).split('\n')[0]
    const name = [...row.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:(?:[-+*/%]|\*\*|&&|\|\||\?\?)?=(?![=>])|\+\+|--)|(?:\+\+|--)([A-Za-z_$][\w$]*)/g)].filter((m) => !/\b(?:const|let|var)\s+$/.test(row.slice(0, m.index))).sort((a, b) => Math.abs(a.index - place[2] + 1) - Math.abs(b.index - place[2] + 1)).map((m) => m[1] || m[2])[0], first = name && loosen(name, from)
    if (!first) return null
    did.push(`made "${name}" in line ${first} a "let", because line ${place[1]} gives it a new value`)
  }
  return null
}
module.exports = { heal, tell, look, tie, reach, LIBRARY }
