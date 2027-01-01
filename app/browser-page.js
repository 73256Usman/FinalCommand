/* Runs inside a web page, in a world of its own that the page cannot see.
   Turns the page into short plain text with a number on everything that can be used. */
;(() => {
  if (globalThis.fcPage) return
  const ids = new WeakMap(), byId = new Map()
  let next = 1
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim()
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
  // Finds these words as whole ones: "1" is not in "12".
  const letters = (s) => String(s || '').toLowerCase().replace(/[^\p{L}]+/gu, '')
  const wordsOf = (s) => new RegExp('(?<![\\p{L}\\p{N}])' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'iu')
  // What a part is and is called is worked out once for each look at the page. Nothing on it changes before the look is over.
  let look = null
  const once = () => { if (!look) { look = { kinds: new WeakMap(), names: new WeakMap(), ways: new WeakMap(), rows: new WeakMap(), tugs: new WeakMap(), sorts: new WeakMap() }; queueMicrotask(() => (look = null)) } return look }
  const nth = (e) => { const p = e.parentNode, all = once().rows; if (!p) return 0; let m = all.get(p); if (!m) { all.set(p, (m = new Map())); let i = 0; for (const x of p.children) m.set(x, i++) } return m.get(e) ?? 0 }
  // Words that stand apart on the screen stay apart in the text, also where the page has nothing between them.
  const rect = (x) => { const r = document.createRange(); r.selectNodeContents(x); const b = r.getBoundingClientRect(); return b.width || x.nodeType !== 1 ? b : x.getBoundingClientRect() }
  // Words that are only there to be read out loud, such as "Sale price" before "$15", have a box of their own without a size.
  const aloud = (x) => x.nodeType === 1 && x.offsetWidth < 2 && /\S/.test(x.textContent) && /absolute|fixed/.test(getComputedStyle(x).position)
  const sized = (n) => parseFloat(getComputedStyle(n.nodeType === 1 ? n : n.parentNode).fontSize) || 16
  // What stands before a part. One without any size, such as an empty box or a hidden one, says nothing about that, but the place where a long address may be broken does.
  const before = (e) => { let p = e.previousSibling; while (p && (p.nodeType === 8 || (p.nodeType === 1 && p.tagName !== 'WBR' && !aloud(p) && !(rect(p).width > 0)))) p = p.previousSibling; return p }
  const apart = (e) => {
    const loud = aloud(e), b = rect(e)
    if (e.tagName === 'WBR' || !(loud || b.width > 0)) return false
    const p = before(e)
    if (!p || p.nodeType > 3 || p.tagName === 'WBR') return false
    if (loud || aloud(p)) return !/^[).,;:!?%\]]/.test(e.textContent)
    const a = rect(p)
    // A sign between two numbers parts them.
    if (p.nodeType === 1 && a.width > 2 && (SKIP.test(p.tagName) || !/\S/.test(p.textContent))) return true
    if (!(a.width > 0)) return false
    const box = (x) => x.nodeType === 1 && getComputedStyle(x).display !== 'inline', parted = (a, b) => {
      // A word that runs on in the next line is still one word. Only a box begins a line by itself.
      if (b.top > a.bottom - 2 || a.top > b.bottom - 2) return [e, p].some(box)
      // The colour behind a part of a word keeps the letters a little apart, and so do the boxes in which the digits of a clock stand. Both are less than a space.
      const gap = Math.max(b.left - a.right, a.left - b.right)
      return gap > 2 && gap > Math.min(sized(e), sized(p)) * ([e, p].every((x) => clean(x.textContent).length === 1) ? 0.3 : 0.2)
    }
    // Where the words of a part run on in the next line, only the end of the one and the beginning of the other stand side by side.
    const turned = (x, r) => r.height > sized(x) * 1.8 && !box(x), at = (x, i) => { const r = document.createRange(); r.selectNodeContents(x); return [...r.getClientRects()].filter((c) => c.width > 0).at(i) }
    if (turned(p, a) || turned(e, b)) { const from = at(p, -1), to = at(e, 0); if (from && to && parted(from, to)) return true }
    // Words that are only read out loud reach further than the box in which they stand.
    return parted(a, b) || ([e, p].some((x) => box(x) && x.firstElementChild) && parted(...[p, e].map((x, i) => (box(x) ? x.getBoundingClientRect() : [a, b][i]))))
  }
  // The small digits right behind a number are no part of it: in "12⁹⁹ €" they are the cents, and otherwise a footnote or a power.
  const MONEY = /[$€£¥₹]|\b(?:EUR|USD|GBP|CHF|kr|zł)\b/i
  const small = (a, b) => {
    if (!/\d$/.test(a.data) || !/^\d/.test(b.data)) return ''
    const S = sized(a), s = sized(b), x = rect(a), y = rect(b), gap = y.left - x.right
    if (!(s < S * 0.87) || Math.abs(gap) > 4 || y.top > x.bottom - 2) return ''
    if (/^\s*[/⁄]/.test(b.parentNode.nextSibling?.textContent || '')) return ' '
    // What only stands on the same line in smaller letters is no cent: "$20 10% off", "$4 12 oz".
    const raised = x.bottom - y.bottom > (S - s) * 0.25 + S * 0.15, close = gap < 2
    if ((raised || close) && !/[.,]\d{1,2}$/.test(a.data) && /^\d\d\s*(?:$|[$€£¥₹*/]|(?:EUR|USD|GBP|CHF|kr|zł)(?!\p{L}))/iu.test(b.data)) for (let p = up(b), i = 0; p && i < 4 && p.textContent.length < 60; p = up(p), i++) if (MONEY.test(p.textContent)) return '.'
    return !close || /^[\d.,\s]*[%°\p{L}]/u.test(b.data) ? ' ' : raised ? '^' : ''
  }
  // The words of a part as the eye reads them. Those of two boxes side by side are two words, also where the page has nothing between them, and an old price is struck through.
  const spelled = (e) => {
    const s = e.innerText || '', bits = []
    if (!e.firstElementChild || !/\S/.test(s)) return s
    for (let w = document.createTreeWalker(e, 4), n = w.nextNode(); n && bits.length < 99; n = w.nextNode()) if (/\S/.test(n.data)) bits.push(n)
    if (bits.length < 2) return s
    // In small letters every sign has to keep its place, which the Turkish İ alone does not.
    const low = (x) => x.replace(/İ/g, 'i').toLowerCase(), flat = low(s.replace(/[^\S\n]/g, ' ')), prices = /\d[\d.,]*(?![\d.,])\D+\d/.test(s)
    const old = (n) => { for (let x = n.parentNode; x; x = x.parentNode) { if (getComputedStyle(x).textDecorationLine.includes('line-through')) return x; if (x === e) return null } return null }
    const gap = (n) => { for (let x = n; x !== e; x = x.parentNode) if (before(x)) return apart(x); return false }
    let out = '', done = 0, at = 0, last = null, was = null
    for (const n of bits) {
      let t = low(clean(n.data)), i = rect(n).width > 0 ? flat.indexOf(t, at) : -1
      // Written in capitals, "Straße" stands there as "STRASSE".
      if (i < 0 && rect(n).width > 0) i = flat.indexOf((t = low(clean(n.data).toUpperCase())), at)
      if (i < 0) continue
      const now = prices ? old(n) : null, sign = was && now !== was ? ' (crossed out) ' : last && i === at ? small(last, n) || (gap(n) ? ' ' : '') : ''
      if (sign) { out += s.slice(done, at) + sign; done = at }
      at = i + t.length
      last = n
      was = now
    }
    return out + s.slice(done, at) + (was ? ' (crossed out)' : '') + s.slice(at)
  }
  const bare = (s) => s.replace(/ \(crossed out\)/g, '')
  // The boxes around a part, without and with their places.
  const way = (e) => { if (!e || e === document.body) return ['', '']; const all = once().ways; let w = all.get(e); if (!w) { const [a, b] = way(up(e)); all.set(e, (w = [`${a}${e.tagName}/`, `${b}${e.tagName}${nth(e)}/`])) } return w }
  // The first or the last words of a part, however long it is.
  const edge = (s, back) => {
    let t = ''
    for (let w = document.createTreeWalker(s, 4), n = s.nodeType === 3 ? s : back ? w.lastChild() : w.nextNode(); n && t.length < 60; n = back ? w.previousNode() : w.nextNode()) t = clean(back ? n.data + ' ' + t : t + ' ' + n.data)
    return back ? t.slice(-60) : t.slice(0, 60)
  }
  // Of several parts with the same name, the words in the row, the card or the line tell which one it is.
  const beyond = (e, back) => {
    for (let p = e, i = 0; p && p !== document.body && i < 6; p = up(p), i++)
      for (let s = back ? p.previousSibling : p.nextSibling, j = 0; s && j < 12; s = back ? s.previousSibling : s.nextSibling, j++) {
        // The word on another button says nothing about this one.
        const t = s.nodeType === 3 || (s.nodeType === 1 && !SKIP.test(s.tagName) && kind(s) !== 'button' && !filled(s)) ? edge(s, back) : ''
        if (/[\p{L}\p{N}]/u.test(t)) return { s, t }
      }
    return { t: '' }
  }
  const around = (e) => {
    const own = alike().get(e)
    if (own?.all.length === 1) return ''
    let p = e
    const { all, i } = own || {}, other = (q, x) => x && q.contains(x)
    if (own) for (let q = up(p); q && q !== document.body && !other(q, all[i - 1]) && !other(q, all[i + 1]); q = up(p)) { p = q; if (q.textContent.length > 400) break }
    const t = p === e ? '' : clean(p.textContent)
    return t && t !== clean(e.textContent) ? t.slice(0, 300) : beyond(e, true).t + '|' + beyond(e).t
  }
  // Many pages draw a list anew with every change. What then stands in the same boxes with the same words is the same thing for a person, so it keeps its number, also when it moved up because something above it went away.
  // Where several parts are the same in all that, only the place is left to tell them apart.
  const places = new Map()
  const id = (e) => {
    let n = ids.get(e)
    // A part that was taken out for a while may find its number given away.
    if (n && byId.get(n)?.deref() !== e) n = 0
    if (!n) {
      // With one more or one less of them, the same place is another one.
      const k = kind(e), [loose, exact] = way(e), words = ` ${k} ${name(e)} ${around(e)}`, many = alike().get(e)?.all.length || 1, gone = (m) => m > 0 && !byId.get(m)?.deref()?.isConnected
      const free = places.get(loose + words), held = places.get(exact + many + words)
      n = gone(free) ? free : gone(held) ? held : next++
      ids.set(e, n)
      byId.set(n, new WeakRef(e))
      if (places.size > 30000) places.clear()
      places.set(loose + words, free === undefined || free === n ? n : -1)
      if (exact !== loose) places.set(exact + many + words, n)
    }
    return n
  }
  // What has its place in the page and only fades in on scrolling counts as well. Closed menus and layers lie outside of it.
  // The body can have no height at all, as on YouTube, because everything in it is placed freely. It never cuts anything off: its scroll bar belongs to the window.
  const there = (e) => {
    const s = getComputedStyle(e)
    if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return false
    if (s.display === 'contents') return true
    const b = e.getBoundingClientRect()
    return b.width > 0 && b.height > 0 ? +s.opacity > 0.02 || !!e.matches('input,select,textarea') || !/absolute|fixed/.test(s.position) : s.overflow === 'visible' || e === document.body
  }
  // On the way down through the page that is enough. Whoever takes a part out of the middle has to ask for the boxes around it as well.
  const seen = (e) => there(e) && (e.checkVisibility() || getComputedStyle(e).display === 'contents')
  const ROLE = { A: 'link', BUTTON: 'button', SELECT: 'choice', TEXTAREA: 'field', SUMMARY: 'button' }
  const ACT = 'button link checkbox radio switch tab menuitem menuitemcheckbox menuitemradio option combobox textbox searchbox slider spinbutton treeitem'.split(' ')
  // What belongs to the person alone: passwords, cards and one-time codes.
  // A code for a discount, a booking or a parcel is none of these.
  const CODE = String.raw`(?<!(?:promo|coupon|voucher|gift|discount|invit\w+|booking|reservation|tracking|parcel|shipping|order|ticket|reference|referral|rsvp|event|class|course|meeting|game|room|product)[- ]?)code`, SENT = '(?:just )?(?:sent|texted|e?-?mailed)'
  const PRIVATE = new RegExp([
    String.raw`pass(?:word|code|phrase|wort)|kennwort|geheimzahl|mot de passe|contrase[nñ]a|wachtwoord|\bcvv\b|\bcvc\b|security (?:code|key)|sicherheitscode|(?:card|karten) ?num(?:ber|mer)|\biban\b|\bssn\b|social security|\botp\b|verification code|sms.?code|2fa|two.?factor|authenticat\w+ (?:code|app)|(?:recovery|seed|secret) (?:phrase|code)|\bpin\b`,
    // Not "one time you helped somebody", "one time zone" and "a one-time gift".
    String.raw`(?<![a-z])one.?time(?!\W{0,2}(?:you|i|we|they|he|she|when|or|zone|donation|gift|payment|purchase|offer|fee|event|visit|order|deal)(?![a-z]))`,
    `${CODE} (?:that |which )?we (?:have )?${SENT}`,
    `${CODE} (?:(?:was|has been|is) )?${SENT}`,
    String.raw`${SENT} (?:you |to you )?(?:an?|the|your) (?:(?:new|\d+|four|six|eight|digit|security|verification|confirmation|log-?in|sign-?in|access|sms|text|numeric)[- ]){0,3}code(?![^.\n]{0,30}(?:%|\boff\b|discount|rabatt))`,
    String.raw`${CODE} (?:from|in|on) (?:your|the|an?) (?:\w+[- ]){0,2}(?:app|sms|text|message|authenticator|phone|e-?mail)(?![a-z])`,
  ].join('|'), 'i')
  const PRIVATES = new RegExp(PRIVATE.source, 'gi')
  // Words that ask for something without a word about what it is, such as "Enter here", "Your code" or "4 digits".
  const VAGUE = /^(?:[^\p{L}]|(?<!\p{L})(?:please|enter|type|write|insert|fill|in|new|old|current|confirm|repeat|again|choose|create|set|my|your|the|an?|it|this|here|to|or|and|of|e\.?g|codes?|digits?|characters?|numbers?|value|answer|text|input|field|required|optional|x+|bitte|hier|ihr|ihren?|dein|deinen?|den|das|und|neues?|eingeben|eingabe|ziffern|zahl|entrez|saisissez|saisir|le|la|votre|ici|introduce|introduzca|ingresa|ingrese|el|tu|su|c[oó]digo|aqu[ií])(?!\p{L}))*$/iu
  // Hints that plainly name something else, such as "Write a reply" or "First name". What stands over such a field does not make it private. "Your answer" names nothing: what is asked stands over it.
  const OTHER = /^(?:\P{L}|(?<!\p{L})(?:please|enter|type|write|add|leave|send|give|choose|your|my|our|the|an?|new|short|optional|public|bitte|ihre?n?|deine?n?|eine?n?|neue[rns]?|votre|une?|su|tu)(?!\p{L}))*(?:message|reply|comments?|notes?|post|review|question|ask|anything|title|subject|(?:(?:first|last|full|middle|user|nick|sur|account|company|display|benutzer|vor|nach)[- ]?)?names?(?! on)|(?:user|customer|member|client|benutzer|kunden)[- ]?(?:id|no|nr|numbers?|nummer)|length|folder|file|group|team|project|company|topic|search\w*|find|filter|look|what|who|where|when|why|how|task|to-?do|item|e-?mails?|phone|mobile|telephone|address|street|city|town|zip|postal|postcode|country|state|date|day|month|year|birth\w*|age|amount|price|quantity|url|website|link|label|tags?|category|description|nachricht|kommentar|frage|länge|ordner|gruppe|titel|betreff|such\w+|aufgabe|adresse|stra(?:ß|ss)e|ort|stadt|plz|land|datum|betrag|commentaire|titre|nom|prénom|recherche\w*|ville|mensaje|comentario|título|nombre|buscar|dirección|ciudad)(?!\p{L})/iu
  // "What is your PIN?" asks for it. "How often should a PIN be changed?" and "What does PIN stand for?" only talk about it, as the questions of a form do.
  const TALKS = /^\P{L}*(?:(?:question|frage|pregunta|q)\P{L}+)?(?:(?:please|bitte) )?(?:how|why|which|who|tell|describe|explain|compare|define|discuss|name (?:the|an?|one|two|three)|should|would|could|warum|wieso|wie(?! (?:lautet|ist|hei(?:ß|ss)t))|welche\w*|nenne\w*|erklär\w*|beschreib\w*|vergleich\w*|pourquoi|comment|expliquez|décrivez|por qué|cómo|describ[ae]|explique)(?!\p{L})|(?<!\p{L})(?:stands? for|means?|difference|used for|kostet|bedeutet|unterschied)(?!\p{L})/iu
  const YOURS = /(?<!\p{L})(?:the|your|my|das|die|den|dem|ihre?n?|deine?n?|le|la|votre|ton|ta|el|su|tu)(?!\p{L})/iu
  const asks = (s) => (s || '').split(/(?<=[.?!？])\s+|\n/).filter((x) => VAGUE.test(x.replace(PRIVATES, ' ')) || !(TALKS.test(x) || (/[?？]\W*$/.test(x) && !YOURS.test(x)))).join(' ')
  const secret = (e) => {
    if (e.tagName !== 'INPUT' && e.tagName !== 'TEXTAREA') return false
    const own = [e.name, e.id, e.placeholder, asks(e.getAttribute('aria-label')), asks(e.labels?.[0]?.innerText)].join(' ')
    // Over a field for the mail address often stands "Forgot your password?". That does not make the address a password.
    // Neither does a message about a password over the field for the answer. So a field that says what it takes only becomes private by words that are nothing but the name for something private.
    // A hint such as "At least 8 characters" or "As printed on the card" names nothing, so the words over the field count.
    const says = given(e), over = /^(?:email|search)$/.test(e.type) || /e-?mail/i.test(own) ? '' : above(e, true)
    let all = own + ' ' + asks(says) + (over && ((e.tagName === 'INPUT' && !OTHER.test(says)) || VAGUE.test(over.replace(PRIVATES, ' '))) ? ' ' + (/(?<!\p{L})(?:answer|antwort|réponse|respuesta|risposta)/iu.test(says) ? asks(over) : over) : '')
    // Beside a city, "PIN code" is the postal code, as in India.
    if (/\bpin.?code\b/i.test(all) && !/card|bank|atm/i.test(all) && [...(e.form?.elements || [])].some((x) => x !== e && /(?<![a-z])(?:city|town|street|district)(?![a-z])/i.test([x.name, x.id, x.placeholder, x.labels?.[0]?.innerText].join(' ')))) all = all.replace(/\bpin.?code\b/gi, '')
    return (
      e.type === 'password' ||
      /\b(?:cc-|one-time-code)/i.test(e.autocomplete || '') ||
      // Lists and search fields say "new-password" only to keep the browser from filling them in, as those of Ant Design do.
      (/\b(?:current|new)-password/i.test(e.autocomplete || '') && !/^(?:search|number|date|tel|email|url)$/.test(e.type) && !e.matches('[role=combobox],[role=searchbox],[list]') && VAGUE.test(says)) ||
      PRIVATE.test(all)
    )
  }
  const up = (e) => e.parentElement || e.getRootNode()?.host || null
  // What is drawn inside of a part: also what stands in a root of its own, or was handed into one.
  const holds = (e, x) => { for (let p = x; p; p = up(p)) if (p === e) return true; return false }
  const drawnIn = (e) => (e.shadowRoot ? e.shadowRoot.childNodes : e.tagName === 'SLOT' && e.assignedNodes().length ? e.assignedNodes({ flatten: true }) : e.childNodes)
  const tall = (e) => e.getBoundingClientRect().height
  // Many pages hang a click on a plain box, and only the hand over it tells. A box that holds other parts stays what it is, and so does a table, except for a day or a sign in it.
  const pointer = (e) => !!up(e) && getComputedStyle(e).cursor === 'pointer' && getComputedStyle(up(e)).cursor !== 'pointer'
  const WIDE = /^(?:LABEL|TR|UL|OL|DL|TABLE|TBODY|FORM|SECTION|MAIN|BODY|HTML)$/
  const PARTS = 'a,button,input,select,textarea,label,[role],[onclick],[tabindex]'
  const hand = (e) => !WIDE.test(e.tagName) && pointer(e) && (e.tagName !== 'TD' || clean(e.innerText).length < 3) && !e.querySelector(PARTS)
  // What is there to be pulled to another place, such as a card on a board or an entry of a list to sort, and holds nothing that can be used by itself. The page says so, or the hand over it does and over what stands beside it as well: alone, that hand moves a picture or a map.
  const grabbed = (e) => { const re = /^(?:grab|move)$/; return !!up(e) && re.test(getComputedStyle(e).cursor) && !re.test(getComputedStyle(up(e)).cursor) }
  const loose = (e) => !/^(?:IMG|HTML|BODY)$/.test(e.tagName) && (e.getAttribute('draggable') === 'true' || (grabbed(e) && [e.previousElementSibling, e.nextElementSibling].some((x) => x && grabbed(x)))) && !e.querySelector(PARTS + ',[draggable=true]') && /[\p{L}\d\p{Extended_Pictographic}]/u.test(e.innerText || '') && clean(e.innerText).length < 400
  // An entry among others of its kind: a card on a board, a row, a tile.
  const LINE = 'li,tr,[draggable=true],[role=listitem],[role=row],[role=option],[role=treeitem]'
  const twins = (a, b) => a !== b && a.tagName === b.tagName && (a.classList[0] || '') === (b.classList[0] || ''), paired = (x) => [...(up(x)?.children || [])].some((o) => twins(o, x))
  // The same kind of thing, whatever its state: "card urgent" and "card done" share half of their classes. most: they have to share more than that.
  const akin = (a, b, most) => { const [few, many] = [a, b].map((e) => [...e.classList]).sort((p, q) => p.length - q.length), same = few.filter((c) => many.includes(c)).length * 2; return a.tagName === b.tagName && (most ? same > few.length : few.length ? same >= few.length : !many.length) }
  // Whether it has the same place in its list as the card has in its own. Boxes with a class, rows and cells may stand anywhere beside each other. Any other box has to be at the same turn.
  const level = (x, card) => {
    const turn = (q) => [...(up(q)?.children || [])].indexOf(q)
    for (let a = up(x), b = up(card); a && b; a = up(a), b = up(b)) {
      if (a === b) return true
      if (!akin(a, b) || !(a.classList.length || up(a) === up(b) || /^(?:T[RD]|LI)$/.test(a.tagName) || turn(a) === turn(b))) return false
    }
    return false
  }
  const entry = (x) => x.matches(LINE) || grabbed(x) || (x.classList.length > 0 && paired(x)), worded = (s) => /\p{L}{2}/u.test(s || '')
  // The card or the line that goes along when this part of it is pulled. A handle without words belongs to the one around it.
  const cardOf = (f) => {
    let first = f.closest('[draggable=true]')
    for (let q = f, i = 0; !first?.matches('[draggable=true]') && q && q !== document.body && i < 5; q = up(q), i++) if (entry(q)) { if (worded(q.innerText)) return q; first ??= q }
    return first || f
  }
  // The card that is pulled stays the same one, also when the page shows it in another way meanwhile.
  const pulled = (n, f) => { const w = globalThis.fcPull; return w?.n === n && w.card.isConnected ? w.card : f && cardOf(f) }
  // How a part shows that it can be pulled: the browser carries it, the hand over it says so, or the hand over a handle in it.
  const tugs = (q) => {
    const { tugs } = once(), held = (x) => /^(?:grab|grabbing|move)$/.test(getComputedStyle(x).cursor)
    if (!tugs.has(q)) tugs.set(q, q.matches('[draggable=true]') ? 3 : held(q) ? 2 : [...q.querySelectorAll('*')].slice(0, 40).some(held) ? 1 : 0)
    return tugs.get(q)
  }
  // Whether it is one of several things with words of their own, wherever on the page the others stand. The last card of a column has none beside it.
  const among = (card) => {
    const l = once()
    if (l.among?.card !== card) l.among = { card, is: worded(card.textContent) && every(card.tagName).some((o) => o !== card && !holds(o, card) && worded(o.textContent) && itself(o, card)) }
    return l.among.is
  }
  // Whether this is a card as well: it can be pulled too, or it is of the same kind as the one that is pulled. Its words are about itself then, and say nothing about what becomes of what is put there.
  // A box that holds cards is a place, also when the page lets it be moved as a whole, and so is one of its kind that is still empty.
  // While it is pulled, a card can hang somewhere else, and many a page shows the closed hand everywhere. So what was found out before that still holds, and the hand tells nothing about what comes up only then.
  const itself = (x, card) => {
    const w = globalThis.fcPull, known = card && w?.card === card ? w.cards : null
    if (known?.has(x)) return known.get(x)
    const is = related(x, card, known && w.on)
    if (known && !w.on) known.set(x, is)
    return is
  }
  const related = (x, card, on) => {
    for (let q = card && up(card); q; q = up(q)) if (q === x || (up(q) === up(x) && twins(q, x))) return false
    const hands = () => grabbed(x) && [...up(x).children].some((o) => twins(o, x) && grabbed(o))
    if (x.matches('[draggable=true]')) return true
    if (x === card) return x.matches(LINE) || (x.classList.length > 0 && paired(x)) || hands() || among(x)
    if (!card || x.tagName !== card.tagName) return hands()
    const how = on ? 0 : tugs(card)
    if (how > 0 && how === tugs(x)) return true
    // What cannot be pulled itself is another place, however much it looks like the cards beside it: a box "Delete forever", for example. In another list it is a card that the page holds fast.
    if (how > 0 && !tugs(x)) return up(x) !== up(card) && akin(x, card, true) && level(x, card)
    return (!!card.className && x.className === card.className) || (akin(x, card) && level(x, card))
  }
  // The lines of a box as a person sees them, without the parts that are left out.
  const linesOf = (box, out = () => false) => {
    let t = '', left = 900
    const go = (x) => {
      for (const c of drawnIn(x))
        if (c.nodeType === 3) t += c.data.replace(/\s+/g, ' ')
        else if (c.nodeType === 1 && left-- > 0 && !SKIP.test(c.tagName) && there(c)) {
          const apart = c.tagName === 'BR' || !/^(?:inline|contents)/.test(getComputedStyle(c).display) ? '\n' : ''
          t += apart
          if (!out(c)) go(c)
          t += apart
        }
    }
    go(box)
    return t.split('\n').map(clean).filter(Boolean)
  }
  // The words on it say what a click on it does, and nothing about what is put beside it. A name that is the handle of its column as well is none of these.
  const presses = (x) => x.matches('button,a[href],input,select,textarea,summary,[role=button],[role=link],[role^=menuitem]') && !/^(?:grab|move)$/.test(getComputedStyle(x).cursor)
  // A bin is often only drawn, and then the names in the code tell.
  const DRAWN = /(?:(?<![A-Za-z])(?:trash|dustbin|wastebin|bin|recycle|garbage|delete|papierkorb)|Trash|Bin|Recycle|Garbage|Delete|Papierkorb)(?![a-z])/
  // What stands at a place about itself. words: the first line of the innermost box with any words, which is its name, and all of a box with no more than three lines. near: what else is written in the boxes around it. Cards in it only tell about themselves, and a box that holds what is pulled as well says nothing new.
  // Another place of the same kind beside it only tells about itself as well. own: the place that was named, which counts in any case.
  const tells = (e, card, own) => {
    const words = [], near = [], put = (all, w) => { if (worded((w = clean(w))) && w.length <= 300 && !all.includes(w)) all.push(w) }
    for (let p = e, i = 0, named = false, last = null; p && !/^(?:BODY|HTML)$/.test(p.tagName) && i < 5 && ((own && !i) || !(card && holds(p, card))); last = p, p = up(p), i++) {
      const box = last && (last.classList.length > 0 || /^(?:LI|TD)$/.test(last.tagName)) && !/^(?:P|SPAN|SMALL|B|I|EM|STRONG|LABEL|H[1-6])$/.test(last.tagName) && last
      // What stands in the column from which the card comes as well, such as "Remove list", says nothing about this one.
      const cards = (x) => itself(x, card) || (box && x !== box && akin(x, box)), twin = card && !holds(p, card) && [...(up(p)?.children || [])].find((x) => twins(x, p) && holds(x, card)), known = twin ? linesOf(twin, cards) : [], fresh = (l) => !known.includes(l)
      const all = linesOf(p, cards).filter(fresh), says = [p.getAttribute('aria-label'), p.getAttribute('title')].filter(worded)
      if (!named) {
        const few = all.length > 3 ? [] : linesOf(p, (x) => cards(x) || presses(x))
        for (const w of [...says, all.find(worded), ...few.filter(fresh), ...(all.length || says.length || !kind(p) ? [] : [name(p)])]) put(words, w)
        if (!all.length && !says.length && [p, ...[...p.querySelectorAll('svg,use,i,img,span')].slice(0, 20).filter((x) => { for (let q = x; q !== p; q = up(q)) if (cards(q) || presses(q)) return false; return true })].some((x) => DRAWN.test(told(x, 'class', 'id', 'href', 'xlink:href', 'src', 'alt', 'data-icon')))) put(words, 'Trash')
        named = all.length > 0 || words.length > 0
      }
      for (const w of [...says, ...all.slice(0, 40)]) put(near, w)
    }
    return { words, near: near.filter((w) => !words.includes(w)) }
  }
  // A box with something waiting for a click, but without any sign of it. Only the page's own scripts can tell which ones these are, see ACTS in browser.cjs.
  const acts = new WeakSet()
  const waits = (e) => acts.has(e) && !/^(?:LABEL|UL|OL|DL|TABLE|TBODY|FORM|MAIN|BODY|HTML)$/.test(e.tagName) && !e.querySelector(PARTS) && !e.closest('a[href],button,[role=button],[role=link],[role=option],[role=tab],[role=menuitem]') && clean(e.innerText).length < 400 && tall(e) < innerHeight * 0.7
  // Everything of a kind, also in the parts that a page keeps in boxes with a root of their own.
  const framed = (e) => { try { return /^I?FRAME$/.test(e?.tagName) ? e.contentDocument : null } catch { return null } }
  const every = (what, from = document) => { const all = [...from.querySelectorAll(what)]; for (const e of from.querySelectorAll('*')) { const more = e.shadowRoot || (framed(e)?.body && seen(e) && framed(e)); if (more) all.push(...every(what, more)) } return all }
  // The part that takes the keys, wherever it is.
  const used = () => { let e = document.activeElement; for (let x; (x = e?.shadowRoot?.activeElement || framed(e)?.activeElement); ) e = x; return e }
  const within = (e) => [...e.querySelectorAll(PARTS)].filter((x) => x.tagName !== 'LABEL' && kind(x))
  // A card is pressed as a whole, although a heart or a box to tick stands in it. When its title is a link, that link is enough.
  const card = (e) => {
    if (WIDE.test(e.tagName) || !(pointer(e) || acts.has(e)) || tall(e) > innerHeight * 0.8) return false
    const all = within(e), said = all.map((x) => clean(x.innerText || x.getAttribute('aria-label') || x.title)).filter(Boolean)
    // One that holds the same button several times is a whole list, whose clicks are caught in one place.
    if (new Set(said).size < said.length) return false
    // Around a field such a box is only its frame.
    return all.length > 0 && all.length < 7 && !all.some((x) => (x.tagName === 'A' && /\p{L}{3}/u.test(x.innerText)) || typing(x) || x.tagName === 'SELECT') && /\p{L}{2}/u.test(all.reduce((t, x) => t.replace(clean(x.innerText) || '\u0000', ' '), clean(e.innerText)))
  }
  // What a person types into. The search fields of Google and many others call themselves "combobox", because they suggest words.
  const typing = (e) => e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !e.readOnly && !/^(?:button|submit|reset|image|checkbox|radio|file|hidden|range|color)$/.test(e.type))
  const inner = (e) => [...e.querySelectorAll('input,textarea,[contenteditable]')].find((x) => typing(x) && seen(x))
  // A list that the page draws itself. Around a field such a box is only its frame: what is in it, and the words that it suggests, count for themselves.
  const drawn = (e) => !typing(e) && (e.getAttribute('role') === 'combobox' || (e.getAttribute('aria-haspopup') === 'listbox' && !/^(?:LI|UL)$/.test(e.tagName)))
  // An area that only takes clicks, with no word, sign or picture in it, tells nobody anything.
  const blank = (e) => {
    if (name(e) || e.querySelector('svg,img,canvas,video,picture')) return false
    // A sheet of colour over the whole window is only the shade behind another one.
    const b = e.getBoundingClientRect(), shade = b.width > innerWidth * 0.9 && b.height > innerHeight * 0.9, draws = (x) => { const s = getComputedStyle(e, x); return (s.backgroundImage !== 'none' || (s.maskImage || 'none') !== 'none' || (!shade && !/^rgba\(.*, 0\)$|^transparent$/.test(s.backgroundColor))) && (!x || !/^(?:none|normal)$/.test(s.content)) || (!!x && /[^"'\s]/.test(s.content.replace(/^(?:none|normal)$/, ''))) }
    return b.width < 1 || b.height < 1 || ![undefined, '::before', '::after'].some(draws)
  }
  // Of several boxes around the same words, each with something waiting for a click, the innermost is enough: a click on it reaches the others as well. And a small window that catches the clicks inside of it is no button for that.
  const shell = (e) => {
    const t = clean(e.innerText), all = t ? [...e.querySelectorAll('*')].filter((x) => acts.has(x) || pointer(x)) : [], s = all.length && getComputedStyle(e)
    return all.some((x) => clean(x.innerText) === t) || (!!s && /absolute|fixed/.test(s.position) && +s.zIndex > 0 && s.cursor !== 'pointer')
  }
  // What only holds other parts together. A window that catches the clicks inside of it is no button for that.
  const HOLDS = /^(?:dialog|alertdialog|document|application|radiogroup|group|menu|menubar|listbox|tablist|tabpanel|toolbar|grid|treegrid|table|rowgroup|list|region|main|navigation|banner|contentinfo|complementary|form|search|tree|feed)$/
  const kind = (e) => { const { kinds } = once(); let k = kinds.get(e); if (k === undefined) kinds.set(e, (k = sort(e))); return k }
  const sort = (e) => {
    const r = e.getAttribute('role')
    if (drawn(e)) return e.tagName === 'SELECT' || !inner(e) ? 'choice' : ''
    if (r === 'textbox' || r === 'searchbox' || r === 'combobox') return typing(e) || !inner(e) ? 'field' : ''
    if (r === 'spinbutton' && typing(e)) return 'field'
    if (ACT.includes(r)) return r
    if (HOLDS.test(r) && !/^(?:A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName)) return e.isContentEditable && !e.parentElement?.isContentEditable ? 'field' : ''
    if (e.tagName === 'INPUT') {
      const t = e.type
      return t === 'hidden' ? '' : ['checkbox', 'radio', 'file'].includes(t) ? t : ['button', 'submit', 'reset', 'image'].includes(t) ? 'button' : 'field'
    }
    if (ROLE[e.tagName] && !(e.tagName === 'A' && !e.hasAttribute('href') && !e.onclick && !acts.has(e))) return ROLE[e.tagName]
    if (e.isContentEditable && !e.parentElement?.isContentEditable) return 'field'
    // A box around half of the page is no button, whatever hangs on it.
    if (e.hasAttribute('onclick') || (e.tabIndex >= 0 && e.hasAttribute('tabindex') && getComputedStyle(e).cursor === 'pointer')) { const n = e.querySelector(PARTS) ? within(e).length : 0; return n > 6 || (n ? tall(e) > innerHeight * 0.8 : tall(e) > innerHeight * 0.9 && blank(e)) ? '' : 'button' }
    return ((hand(e) || waits(e) || card(e)) && !blank(e) && !shell(e)) || loose(e) ? 'button' : ''
  }
  const chosen = (e) => [...e.selectedOptions].map((o) => clean(o.text)).join(', ')
  // The text of a label without the choices of a list that stands inside it.
  const label = (l) => {
    if (!l.querySelector('select,textarea')) return l.innerText
    const c = l.cloneNode(true)
    c.querySelectorAll('select,textarea').forEach((x) => x.remove())
    return c.textContent
  }
  const option = (o) => clean(o.text) + (o.disabled || o.closest('optgroup')?.disabled ? ' (greyed out)' : '')
  // A bare sign has no words. What its drawing, its file or its class is called mostly says it. That is a guess, so it stands in brackets.
  const turned = (to) => `(?:(?:long|circle|square|small)-)*(?:chevrons?|arrows?|angles?|carets?|keyboard-arrow|navigate)-?(?:(?:double|circle|alt|small|long|big)-)*(?:${to})(?:-(?:long|short|big))?`
  const SIGNS = Object.entries({
    'zoom in': '(?:search|magnif\\w*(?:-glass)?|zoom)-(?:plus|in)', 'zoom out': '(?:search|magnif\\w*(?:-glass)?|zoom)-(?:minus|out)',
    'log out': 'log-?out|sign-?out|(?:arrow-)?right-from-bracket|box-arrow-(?:right|left)', 'log in': 'log-?in|sign-?in|(?:arrow-)?right-to-bracket|box-arrow-in-(?:right|left)',
    'open outside': 'external-?link|arrow-up-right(?:-from-square)?|box-arrow-up-right|open-in-new|launch', 'add to cart': 'add-to-(?:cart|basket|bag)',
    search: 'search|magnif\\w*(?:-glass)?|loupe', close: 'close|dismiss|x|x-?mark|cross|times|clear', menu: 'hamburger|burger|menu|nav|navbar|(?:nav|navbar|menu)-?toggle\\w*|toggle-?(?:nav|menu)|bars',
    next: `next|${turned('right|forward|next')}|right-?(?:arrow|chevron)|arrow-?r`, back: `prev|previous|${turned('left|back|prev|previous')}|left-?(?:arrow|chevron)|arrow-?l|go-?back`,
    cart: 'cart|basket|shopping-?(?:bag|cart|basket)|minicart', settings: 'settings|gear|cog|preferences', account: 'account|profile|avatar|user|person', 'delete': 'trash|trash-?can|delete|delete-bin|recycle-?bin|remove|bin',
    edit: 'pencil|edit|pen', like: 'heart|favou?rites?|wishlist|like|thumbs?-?up|up-?vote', dislike: 'dislike|thumbs?-?down|down-?vote', share: 'share|share-?nodes', pause: 'pause', play: 'play|play-?arrow', 'sound': 'volume|volume-\\w+|mute|unmute|speaker', 'full screen': 'full-?screen|maximi[sz]e',
    download: 'download', upload: 'upload', filter: 'filters?|funnel|sliders', sort: 'sort|sort-\\w+', send: 'send|paper-?plane|paper-airplane', add: 'plus|add', less: 'minus', hide: 'eye-(?:slash|off|closed)',
    open: `${turned('down')}|down-?(?:arrow|chevron)|arrow-?d|expand|expand-more|unfold-more|chevrons-up-down|drop-?down(?:-(?:toggle|arrow))?`, up: `${turned('up')}|up-?(?:arrow|chevron)|collapse|expand-less`,
    more: 'ellipsis(?:-\\w+)?|kebab(?:-menu)?|(?:three-?)?dots(?:-\\w+)?|more|more-?(?:vert|horiz)\\w*|overflow-?menu', copy: 'copy|clipboard', help: 'help|question|question-?mark', information: 'info|information', notifications: 'bell|notifications?', language: 'globe|language|lang', calendar: 'calendar|calendar-?(?:days|month|event|date)|date-?picker',
    microphone: 'mic|microphone', camera: 'camera', 'attach a file': 'paper-?clip|attach|attachment', star: 'star', show: 'eye', 'load again': 'refresh|reload|arrows?-?rotate|rotate|sync', home: 'home|house', print: 'print|printer', bookmark: 'bookmark', 'show on the map': 'map|map-?(?:pin|marker)|location|location-?(?:pin|dot)', mail: 'envelope|mail', comments: 'comments?|chat|message|speech-?bubble',
  }).map(([word, all]) => [word, new RegExp(`^((?:[a-z\\d]+-)*?)(${all})$`)])
  // The names of the great sets of signs stand before the name of the sign, and what it looks like behind it.
  const SETS = /^(?:(?:fa|fas|far|fal|fab|bi|mdi|ri|ti|ph|la|las|bx|bxs|fi|ion|pi|ic|tabler|lucide|feather|octicon|glyphicons?|dashicons|heroicon|codicon|svg|icons?|ico)-)+/
  const FRONT = /^(?:(?:btn|button|img|sprite|js|css|c|u|o|m|a|i|mui|ant|chakra)-)+/
  const LOOKS = /(?:-(?:icons?|svg|img|btn|button|toggler?|trigger|link|cta|submit|action|control|handle|solid|outlined?|line|fill(?:ed)?|alt|o|circle|square|light|regular|bold|thin|duotone|small|large|sharp|rounded?|root|inner|sm|md|lg|xs|xl|v|h|\d+))+$/
  const DULL = /^(?:only|primary|secondary|default|small|large|medium|lg|sm|md|xs|xl|round|rounded|outlined?|ghost|text|block|inline|left|right|center|wrapper|inner|outer|root|base|main|content|label|container|group|item|active|disabled|hover|focus|visible|hidden|light|dark|white|black|blue|red|green|gr[ea]y|transparent|fill|filled|contained|flat|raised|shadow|icons?|symbols|button|btn|svg|img|image|widget|component|module|element|control|action|custom|the|fa|bi|w|solid|regular|brands|sharp|thin|duotone|fw|spin|pulse|border|inverse|stack|rotate|flip|material|set|sprite|logo|header|footer|nav)$/
  // One word alone can be meant in many ways, as in "user-plus" or "cart-x". Behind other words it is no sign for the whole.
  const TINY = /^(?:x|plus|minus|add|times|cross|clear|star|eye|map|info|mail|user|person|bars|pen|bin|house|message|chat|remove|more|like|nav|rotate|filters?)$/
  // "trash2" is the second drawing of the same thing, and "delete-1a2b3c" has a number behind it that a program made.
  const tokens = (s) => String(s || '').replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase().replace(/__+/g, ' ').replace(/_/g, '-').split(/[\s.]+/).filter((t) => t && !/[^a-z\d-]/.test(t) && !/^(?:no|non|not|has|is|with|without|hide|hidden|d)-/.test(t)).map((t) => t.replace(/([a-z]{3})\d{1,2}(?=-|$)/g, '$1').replace(/-(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{5,}$/, '').replace(/-{2,}/g, '-').replace(/^-+|-+$/g, ''))
  const signOf = (t) => {
    const set = SETS.test(t), rest = t.replace(FRONT, '').replace(SETS, '').replace(FRONT, ''), bare = SIGNS.some(([, is]) => { const m = is.exec(rest); return m && !m[1] }) ? rest : rest.replace(LOOKS, '')
    const to = /(?:^|-)(prev|previous|next)-(month|year|week|day|slide|page|step|image|photo|item)s?$/.exec(rest)
    if (to) return `${to[1] === 'next' ? 'next' : 'previous'} ${to[2]}`
    for (const [word, is] of SIGNS) { const m = is.exec(bare); if (m && (!m[1] || (!set && !TINY.test(m[2])))) return word }
    return ''
  }
  // Otherwise the name that its makers gave it is better than nothing, such as "user minus" or "close modal".
  const rawOf = (t, any) => {
    if (/\d{3}/.test(t) || !(any || SETS.test(t) || /-(?:icon|btn|button|toggler?)$/.test(t) || /^(?:close|delete|remove|edit|play|pause|next|prev|previous|add|share|copy|download|search|send|submit|toggle|expand|collapse)-[a-z]{3}/.test(t.replace(FRONT, '')))) return ''
    const w = t.replace(FRONT, '').replace(SETS, '').replace(/(?:-(?:icon|svg|btn|button|root|\d{1,2}))+$/, '').split('-')
    while (w.length && DULL.test(w.at(-1))) w.pop()
    while (w.length && DULL.test(w[0])) w.shift()
    return w.length && w.length < 5 && w.every((x) => /^[a-z]+$/.test(x)) && w.some((x) => x.length > 2) ? w.join(' ') : ''
  }
  const guess = (s, any) => { const all = tokens(s); return all.map(signOf).find(Boolean) || all.map((t) => rawOf(t, any)).find(Boolean) || '' }
  const told = (x, ...k) => k.map((a) => x.getAttribute(a) || '').join(' ')
  const hint = (e) => {
    const all = [...e.querySelectorAll('svg,use,i,span,img,div')].slice(0, 12)
    for (const x of all) { const t = clean(x.getAttribute('aria-label') || x.getAttribute('title') || x.getAttribute('alt')); if (t) return t }
    const file = (x) => /([^/#?]+?)(?:@\dx)?(?:\.\w{2,4})?(?:[?].*)?$/.exec(x.getAttribute('href') || x.getAttribute('xlink:href') || x.getAttribute('src') || '')?.[1] || ''
    const drawing = all.filter((x) => /^(?:svg|use|i|img)$/i.test(x.tagName) || /icon|glyph|fa-/i.test(x.getAttribute('class'))), KEYS = ['data-testid', 'data-test', 'data-qa', 'data-action', 'data-icon', 'name', 'id']
    const from = [...drawing.map((x) => [told(x, 'data-icon', 'data-testid', 'data-name', 'class', 'id') + ' ' + (/^data:/.test(x.getAttribute('src')) ? '' : file(x))]), [told(e, ...KEYS), true], [told(e, 'class')]]
    const g = from.map(([s]) => tokens(s).map(signOf).find(Boolean)).find(Boolean) || from.map(([s, any]) => guess(s, any)).find(Boolean)
    return g ? `(${g})` : ''
  }
  // Stars that are only drawn have what they say in a name, for those who cannot see them: "4.5 out of 5 stars". Some only keep the number beside the drawing.
  const STARS = /\d\s?-?\s?(?:stars?|sterne?n?)(?!\p{L})|\d\s(?:out of|von)\s(?:5|10|100)(?!\d)|(?<!\p{L})(?:rated|rating|score|bewertung)(?!\p{L})\D{0,20}\d/iu
  const starred = (e) => {
    const svg = e.tagName === 'svg', t = clean(e.getAttribute('aria-label') || e.getAttribute('title') || (svg && e.querySelector('title')?.textContent)), n = e.firstElementChild ? +(e.getAttribute('data-rating') || e.getAttribute('data-score')) : 0
    const said = t.length < 90 && STARS.test(t) ? t : n > 0 && n <= 10 ? `rating ${n}` : ''
    return said && e.tagName !== 'IMG' && seen(e) && (svg || !/\S/.test(e.innerText)) ? said : ''
  }
  const starsIn = (e) => (e.firstElementChild ? [...e.querySelectorAll('[aria-label],[title],[data-rating],[data-score],svg')].map(starred).find(Boolean) || '' : '')
  // "4.2%" alone does not say whether that is more or less than before. A drawn arrow beside it does, and what its makers called it tells which way it points.
  const FIGURE = /^\(?\p{Sc}?\s?\d[\d.,\u00a0 ]*(?:\s?(?:%|[KMB]|pts?|points?|places?|pp|bps))?\)?(?:\s?\([^()]{1,14}\))?$/u, SHARE = /^\(?\d[\d.,]*\s?%\)?(?:\s?\([^()]{1,14}\))?$/
  const RISE = /^(?:up|upwards?|uptrend|rises?|rising|increas(?:e|es|ed|ing)|gain(?:s|ed|er)?|positive|bull(?:ish)?)$/, FALL = /^(?:down|downwards?|downtrend|falls?|falling|decreas(?:e|es|ed|ing)|loss|los(?:es?|ing|er)|negative|bear(?:ish)?|declin(?:e|es|ed|ing))$/
  const points = (t) => { const all = t.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z]+/), up = all.some((x) => RISE.test(x)), down = all.some((x) => FALL.test(x)); return up === down ? '' : up ? '▲' : '▼' }
  const madeAs = (e) => told(e, 'class', 'data-icon', 'data-testid', 'data-name', 'aria-label', 'title', 'alt', 'src', 'href', 'xlink:href').replace(/data:\S+/g, '')
  // The same where the style of the page draws the sign.
  const styled = (e) => { const c = /^["'](?:\s*)([-+\u2212▲▴▵△↑⬆▼▾▿▽↓⬇])\s*["']$/.exec(getComputedStyle(e, '::before').content)?.[1]; return !c ? '' : /[▲▴▵△↑⬆]/.test(c) ? '▲' : /[▼▾▿▽↓⬇]/.test(c) ? '▼' : c }
  // A triangle that nobody has named: which way its tip points on the screen.
  const tip = (svg) => {
    const found = [...svg.querySelectorAll('path,polygon,polyline')].filter((e) => e.getAttribute('fill') !== 'none').map((e) => {
      const m = e.getScreenCTM(), d = e.getAttribute('d') || '', at = e.points ? [...e.points].map((p) => [p.x, p.y]) : []
      if (!m || d.length > 90 || /[^\d\s.,MLHVZ+-]/i.test(d)) return ''
      let x = 0, y = 0
      for (const [, c, n] of d.matchAll(/([MLHVZ])([^MLHVZ]*)/gi)) {
        const l = (n.match(/[-+]?(?:\d*\.\d+|\d+\.?)/g) || []).map(Number), on = /[a-z]/.test(c)
        for (let i = 0; i < l.length; i += /[hv]/i.test(c) ? 1 : 2) { if (/h/i.test(c)) x = l[i] + (on ? x : 0); else if (/v/i.test(c)) y = l[i] + (on ? y : 0); else { x = l[i] + (on ? x : 0); y = l[i + 1] + (on ? y : 0) } at.push([x, y]) }
      }
      const all = [...new Set(at.map(([a, b]) => `${Math.round((m.a * a + m.c * b) * 5)} ${Math.round((m.b * a + m.d * b) * 5)}`))].map((t) => +t.split(' ')[1]).sort((a, b) => a - b), high = all.at(-1) - all[0]
      return all.length !== 3 || !high ? '' : all[1] - all[0] < high * 0.15 ? '▼' : all[2] - all[1] < high * 0.15 ? '▲' : ''
    })
    return found.length === 1 ? found[0] : ''
  }
  // before: the words in front of it, for a sign that stands behind its number.
  const trend = (n, before = '') => {
    const bare = n.tagName === 'svg' || !/\S/.test(n.textContent)
    if (!bare) {
      if (n.firstElementChild || n.textContent.length > 40) return ''
      const t = clean(n.textContent)
      if (!FIGURE.test(t) || !n.className) return ''
      return styled(n) || (SHARE.test(t) && !n.closest('button,summary,th') ? points(n.className) : '')
    }
    const inner = [n, ...n.querySelectorAll('svg,use,i,img,span')].slice(0, 6), own = inner.map((x) => points(madeAs(x))).find(Boolean) || (n.className && n.tagName !== 'svg' ? styled(n) : ''), shape = !own && inner.find((x) => x.tagName === 'svg')
    // The number that comes right after it, in the same place.
    let next = '', about = ''
    for (let x = n, i = 0; x && i < 4 && !next; x = up(x), i++) {
      if (/^(?:TD|TH|LI|TR|BODY)$/.test(x.tagName)) break
      for (let y = x.nextSibling; y && !next; y = y.nextSibling) if (y.nodeType === 3 || (y.nodeType === 1 && y.tagName !== 'svg')) next = y.textContent.length > 60 ? '-' : clean(y.textContent)
      if (!next && !before) continue
      const p = up(x)
      if (p && p.textContent.length < 40) about = points(p.className?.baseVal ?? String(p.className || '')) || points(p.getAttribute('aria-label') || '')
    }
    if (!(own || about || shape) || !(FIGURE.test(next) || /\d\s?%\)?\s*$/.test(before))) return ''
    // One that is turned around points the other way.
    const turned = own && /^matrix\([^,]+,[^,]+,[^,]+, -/.test(getComputedStyle(n).transform), way = turned ? (own === '▲' ? '▼' : '▲') : own || (shape && tip(shape)) || about
    if (!way) return ''
    // Beside a list to open or a column to sort, an arrow means something else.
    if (n.closest('button,summary,select,label,th,[role=button],[role=combobox],[role=columnheader],[aria-haspopup],[aria-expanded]') || (n.closest('a') && !(SHARE.test(next) || before))) return ''
    const b = n.getBoundingClientRect()
    return b.width <= 40 && b.height <= 40 && seen(n) ? way : ''
  }
  // What a field without any words is for.
  const meant = (e) => { const g = guess(told(e, 'data-testid', 'id')) || guess(told(e, 'class')); return /^(?:search|mail|account|calendar|comments)$/.test(g) ? `(${g})` : '' }
  // Without any word, the address of a link still says where it leads.
  const leads = (e) => {
    let u
    try { u = new URL(e.href) } catch { return '' }
    if (!/^https?:/.test(u.protocol)) return ''
    let way = u.pathname
    try { way = decodeURI(way) } catch {}
    const last = way.split('/').filter((x) => /\p{L}{3}/u.test(x)).at(-1) || ''
    const words = clean(last.replace(/\.\w{2,5}$/, '').replace(/[-_+]+/g, ' '))
    return u.host !== location.host ? cut(u.host.replace(/^www\./, '') + (words ? ': ' + words : ''), 60) : cut(words, 60) || (u.pathname === '/' && !u.search ? 'home' : '')
  }
  const less = (t, all) => clean([...all].reduce((s, b) => s.replace(clean(b.innerText) || '\u0000', ' '), t))
  // The words that stand right over a field or before it, when nothing on the page ties them to it. A heading speaks for all that follows it, and a sentence tells something of its own unless it asks for what goes into the field.
  // What a button says there is about the button, and a list has its own things to say.
  const ASKS = /\b(?:enter|type|provide|give|fill|insert|confirm|choose|repeat|set|create|write|what|which|who|where|when|how)\b/i
  const above = (e, headings) => {
    const f = e.getBoundingClientRect()
    for (let p = e, i = 0; p && p !== document.body && i < 5; p = up(p), i++)
      for (let s = p.previousSibling; s; s = s.previousSibling) {
        if (s.nodeType === 1 && (SKIP.test(s.tagName) || !seen(s))) continue
        if (s.nodeType === 1 && (s.matches('input,select,textarea') || s.querySelector('input,select,textarea,[contenteditable=true]'))) return ''
        let t = clean(s.nodeType === 3 ? s.data : s.nodeType === 1 ? s.innerText : '')
        if (s.nodeType === 1 && t) {
          if (t.length > 400 || s.matches('ul,ol,dl,table')) return ''
          const use = [s, ...s.querySelectorAll('*')].filter((x) => /^(?:button|tab|menuitem|link)$/.test(kind(x)))
          t = less(t, use.filter((x) => kind(x) !== 'link'))
          if (!less(t, use)) continue
        }
        if (!/\p{L}/u.test(t)) continue
        if ((!headings && s.nodeType === 1 && (/^H[1-6]$/.test(s.tagName) || s.querySelector('h1,h2,h3,h4,h5,h6'))) || (/[.!?]$/.test(t) && t.split(' ').length > 2 && !ASKS.test(t)) || /\b(?:forgot\w*|lost|vergessen|oublié|olvidad[oa]|dimenticat[oa])\b/i.test(t)) return ''
        const r = document.createRange()
        r.selectNodeContents(s)
        const b = r.getBoundingClientRect()
        return t.length < 120 && f.top - b.bottom < 60 && f.left - b.right < 250 ? t.replace(/\s*[:*]+$/, '') : ''
      }
    return ''
  }
  // The words right beside a box to tick or a round button, which nothing on the page ties to it either.
  const beside = (e, back) => {
    let t = ''
    for (let s = back ? e.previousSibling : e.nextSibling; s && t.length < 120; s = back ? s.previousSibling : s.nextSibling) {
      if (s.nodeType === 1 && (BLOCK.test(s.tagName) || s.matches('input,select,textarea,button') || (s.control && s.control !== e) || s.querySelector('input,select,textarea,button'))) break
      const w = s.nodeType === 3 ? s.data : s.nodeType === 1 && !SKIP.test(s.tagName) && seen(s) ? ` ${s.innerText} ` : ''
      t = back ? w + t : t + w
    }
    return clean(t)
  }
  // Mostly they stand behind it. In "Male ( ) Female ( )" they stand before it: there are some before the first one, and none behind the last one.
  const ticked = (e) => {
    const row = [...e.parentNode.children].filter((x) => /^(?:checkbox|radio)$/.test(x.type))
    return (beside(row.at(-1)) && beside(e)) || beside(e, true).replace(/\s*:$/, '')
  }
  const filled = (e) => /^(?:INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || e.isContentEditable
  // Which field heard the keys last, and which one was emptied by the page right after that. The page may have put another field in its place meanwhile, so the number tells.
  // swift: the one that the page took out or drew anew in the very moment in which it heard the words. That was its answer to them.
  let heard = 0, taken = 0, swift = 0, stood = new WeakSet()
  addEventListener('input', (ev) => {
    const e = ev.composedPath()[0], n = ids.get(e) || 0, holds = () => clean(e.isContentEditable ? e.innerText : e.value), at = performance.now()
    if (!holds()) return
    heard = n
    setTimeout(() => { if (!holds()) taken = n })
    const o = new MutationObserver(() => { const late = performance.now() - at > 100; if (!e.isConnected && !late) swift = n; if (!e.isConnected || late) o.disconnect() })
    for (const r of new Set([document, e.getRootNode()])) o.observe(r, { subtree: true, childList: true })
    setTimeout(() => o.disconnect(), 200)
  }, true)
  // What the page itself calls a part.
  // The entries of a branch or of a menu often stand inside of the entry that opens them. They are no part of its name.
  const nested = (e) => (/^(?:treeitem|menuitem)/.test(e.getAttribute('role') || '') && e.firstElementChild ? [...e.querySelectorAll('[role=group],[role=menu],[role=tree]')] : [])
  const given = (e) => {
    const by = e.getAttribute('aria-labelledby')
    const said = by ? by.split(/\s+/).filter((k) => k !== e.id || !drawn(e)).map((k) => e.getRootNode().getElementById?.(k)?.innerText || '').join(' ') : ''
    const own = (filled(e)
      ? [[...new Set([...(e.labels || [])].map(label))].join(' '), e.placeholder, e.getAttribute('data-placeholder'), /^(?:submit|button|reset)$/.test(e.type) ? e.value : '']
      : [nested(e).length ? less(clean(e.innerText), nested(e)) : spelled(e), e.querySelector('img[alt]:not([alt=""])')?.alt, e.querySelector(e.tagName === 'svg' ? 'title' : 'svg title')?.textContent]).map(clean).find(Boolean) || ''
    // Around a bare sign or the number of a day, a part inside of the button often says more, such as "March 4, 2027".
    // Numbers alone, such as "43.66% 3,642 games" under the picture of a player, or 3 beside a cart, do not say whose or what they are. The picture does, and without a name its file mostly says it, as in "Player_One.png".
    const file = (x) => { const s = x.src.length < 500 ? x.src.replace(/[?#][^]*$/, '') : '', m = /^(\p{Lu}[\p{L} _-]{2,50})\.\w{3,4}$/u.exec(s.slice(s.lastIndexOf('/') + 1)); return m && /\p{Ll}{2}/u.test(m[1]) ? m[1].replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/[_-]+/g, ' ') : '' }
    const of = (x) => (x.tagName !== 'IMG' ? clean(x.textContent) : !x.offsetWidth ? '' : clean(x.alt) || clean(file(x)).replace(/.+/, '($&)'))
    const signs = !filled(e) && /\p{N}/u.test(own) && own.replace(/[^\p{L}]/gu, '').length <= own.replace(/\P{N}/gu, '').length ? [...e.querySelectorAll('img,svg title')].slice(0, 6) : []
    // The days of a calendar stay what they are, also with a flag on a holiday.
    const day = signs.length > 0 && /^\d{1,2}$/.test(own) && [...(e.parentElement?.parentElement || e).querySelectorAll('button,a,td,[role=gridcell]')].slice(0, 90).filter((x) => /^\d{1,2}$/.test(clean(x.textContent))).length > 6
    const whose = day ? '' : [...new Set(signs.map(of).filter((x) => /\p{L}/u.test(x) && x.length < 60 && !own.toLowerCase().includes(x.toLowerCase())))].slice(0, 3).join(', ')
    const part = own && own.length < 4 && !/\p{L}/u.test(own) && !filled(e) && [...e.querySelectorAll('[aria-label],[title]')].find((x) => clean(x.innerText) === own), more = part ? clean(part.getAttribute('aria-label') || part.title) : ''
    // A star or a cross alone says nothing. The note that a person sees over it does.
    return [e.getAttribute('aria-label') || said, more.includes(own.replace(/\P{N}/gu, '')) ? more : '', /[\p{L}\p{N}]/u.test(own) ? '' : e.title, whose ? whose + ' ' + own : own, e.title, e.alt].map(clean).find(Boolean) || ''
  }
  // What it is probably called when the page does not say so.
  const guessed = (e) => {
    if (!filled(e) || /^(?:submit|button|reset|image)$/.test(e.type)) return hint(e) || (filled(e) ? e.name : '')
    if (/^(?:checkbox|radio)$/.test(e.type)) return ticked(e) || [e.name, e.value].filter((x) => x && x !== 'on').join(': ')
    return above(e) || e.name || meant(e)
  }
  const name = (e) => { const { names } = once(); let s = names.get(e); if (s === undefined) names.set(e, (s = cut(clean(given(e) || guessed(e)), 110))); return s }
  // The name of a month in some words, with its year.
  const MONTH = new RegExp(`(?<!\\p{L})(jan(?:uary?|uari|vier|v|eiro)?|feb(?:ruary?|ruari|rero|braio)?|f[eé]v(?:rier|r|ereiro)?|m[aä]r(?:ch|z|s|zo|ço)?|maart|mrz|mrt|apr(?:ile?)?|abr(?:il)?|avr(?:il)?|ma[iy]o?|mei|mag(?:gio)?|june?|juni|junio|junho|juin|july?|juli|julio|julho|juil(?:let)?|giu(?:gno)?|lug(?:lio)?|aug(?:ust|ustus)?|ago(?=\\.)|agosto|ao[uû]t|sep(?:t|tember|tembre|tiembre)?|sett?embre|setiembre|setembro|o[ck]t(?:ober|obre)?|ott(?:obre)?|outubro|nov(?:ember|embre|iembre|embro)?|d[eé][cz](?:ember|embre|embro)?|dic(?:iembre|embre)?|ene(?:ro)?|gen(?:naio)?)(?!\\p{L})\\.?`, 'iu')
  const YEAR = /(?<!\d)20\d\d(?!\d)/, OF_MONTH = /(?<![\d:.$€£])(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th|\.)?(?![\d:])/
  // In "you may choose 5" stands no month.
  const month = (s) => { const m = MONTH.exec(s); return m && m[0] !== 'may' ? [m[0], YEAR.exec(s)?.[0]].filter(Boolean).join(' ') : '' }
  const DAY = /^(?:0?[1-9]|[12]\d|3[01])$/, MONTHS = new RegExp(`(?:${MONTH.source})(?:[\\s,]+20\\d\\d(?!\\d))?`, 'giu')
  // Which month of the year a name is, from 0.
  const ORDER = [/^(?:jan|ene|gen)/i, /^f/i, /^m(?:[aä]r|aart|r[zt])/i, /^a[pbv]r/i, /^m(?:a[iy]|ei|ag)/i, /^(?:jun|juin|giu)/i, /^(?:jul|juil|lug)/i, /^a[gou]/i, /^s/i, /^o/i, /^n/i, /^d/i], monthNo = (s) => ORDER.findIndex((re) => re.test(s))
  // How a request names a day: "to the 13th", "January 13", "13. Januar". Not "13 chairs" or "13 o'clock". of: the month that stands beside it.
  const dayIn = (want, d) => {
    const n = `(?<![\\d:.])0?${d}`, by = [...want.matchAll(new RegExp(`(?:${MONTH.source})[\\s.,]*(?:the\\s+)?${n}(?:st|nd|rd|th)?(?![\\d\\p{L}:])|${n}(?:st|nd|rd|th|\\.)?\\s*(?:of\\s+|de\\s+)?(?:${MONTH.source})`, 'giu'))].at(-1)
    if (by) return { of: month(by[0]) }
    return new RegExp(`${n}(?:st|nd|rd|th)(?!\\p{L})|(?<!\\p{L})(?:to|onto|on|for|by|until|auf|nach|den|am|au|le|al|el|day|tag)\\s+(?:(?:the|den|day)\\s+)*${n}\\.?(?!\\d|[.:/]\\d|\\s*(?:o.?clock|uhr|[ap]\\.?m|h(?!\\p{L})))`, 'iu').test(want) ? { of: '' } : null
  }
  // Whose month the days in a part of the page are, where they only carry a number. The last days of the month before and the first ones of the next month often stand there as well, and two months can lie side by side.
  const calendar = (p) => {
    const all = (once().months ||= new Map())
    if (all.has(p)) return all.get(p)
    // One group for the names that stand together and the days that follow them. What stands on a button there is mostly another month, the one to which it leads.
    const of = new Map(), groups = []
    let names = [], on = [], since = '', count = 0
    const says = (t, to) => {
      const s = clean(t), found = /\d/.test(s.replace(YEAR, '')) || s.length > 60 ? [] : [...s.matchAll(MONTHS)].map((x) => month(x[0])).filter(Boolean)
      // The year often stands in a part of its own.
      if (!found.length && /^20\d\d$/.test(s) && to.length) to[to.length - 1] = YEAR.test(to.at(-1)) ? to.at(-1) : to.at(-1) + ' ' + s
      if (found.length) { to.push(...found); since = '' }
      // After that many other words, the name belongs to something else.
      else if ((since += s).length > 150) names = on = []
    }
    const day = (e, d) => {
      if (!groups.length || names.length) groups.push({ names: names.length ? names : on, plain: names.length > 0, days: [] })
      groups.at(-1).days.push({ e, d })
      names = []
      on = []
      since = ''
    }
    const go = (n) => {
      for (const c of drawnIn(n)) {
        if (count++ > 3000) return
        if (c.nodeType === 3) { if (DAY.test(clean(c.data))) day(null, +c.data); else if (/\S/.test(c.data)) says(c.data, names); continue }
        if (c.nodeType !== 1 || SKIP.test(c.tagName) || !there(c)) continue
        const k = kind(c), s = k ? name(c) : ''
        if (k && DAY.test(s)) day(c, +s)
        else if (c.options) says(chosen(c), names)
        else if (k === 'field') says(c.value || '', names)
        else if (k && !c.querySelector('button,a,[role=button]')) says(s, /^(?:button|link)$/.test(k) ? on : names)
        else go(c)
      }
    }
    go(p)
    for (const g of groups) {
      const split = (days) => days.reduce((l, x) => { if (l.length && x.d > l.at(-1).at(-1).d) l.at(-1).push(x); else l.push([x]); return l }, []), long = (l) => l.filter((r) => r.length > 19)
      // The days that cannot be chosen are often plain numbers. They only count where they fill a month with the others.
      let runs = split(g.days)
      if (!long(runs).length) runs = split(g.days.filter((x) => x.e))
      if (!runs.length || !g.names.length) continue
      // Some calendars stand on their side: all Mondays, then all Tuesdays.
      const sides = runs.length > 4 && runs.every((r) => r.every((x, i) => !i || x.d - r[i - 1].d === 7))
      // The long rows are the months themselves.
      const main = sides ? runs : long(runs).length ? long(runs) : g.names.length === runs.length ? runs : [runs.reduce((m, r) => (r.length > m.length ? r : m))]
      if (!g.plain && g.names.length !== main.length) continue
      const called = sides ? (g.names.length === 1 ? runs.map(() => g.names[0]) : []) : g.names.length < main.length ? [] : g.names.slice(-main.length)
      runs.forEach((r, i) => {
        const at = main.indexOf(r), next = main.findIndex((m) => runs.indexOf(m) > i)
        const s = !called.length ? '' : at >= 0 ? called[at] : next >= 0 && (r[0].d > 15 || !next) ? 'before ' + called[next] : 'after ' + called[next < 0 ? called.length - 1 : next - 1]
        for (const x of r) if (x.e) of.set(x.e, s)
      })
    }
    all.set(p, of)
    return of
  }
  // Many buttons can carry the same word. Then the row it stands in tells which one it is.
  const alike = () => {
    const l = once()
    if (!l.twins) {
      const all = new Map()
      l.twins = new WeakMap()
      for (const e of every('*')) if (!SKIP.test(e.tagName) && seen(e) && (kind(e) === 'button' || (kind(e) && e.matches('button,a,input,select,textarea,[role=link],[role=checkbox],[onclick]')))) { const k = kind(e) + name(e), same = all.get(k) || []; l.twins.set(e, { all: same, i: same.length }); same.push(e); all.set(k, same) }
    }
    return l.twins
  }
  // In a box with several of them, line after line, the words in the same line tell whose it is, as long as they only stand on one side of it.
  const inLine = (e) => {
    const [l, r] = [beyond(e, true), beyond(e)], box = up(e), all = (alike().get(e)?.all || []).filter((x) => up(x) === box)
    // "Anna [Delete] Bo [Delete]" or "[Delete] Anna [Delete] Bo": the first and the last one of the row show on which side the words stand, also where a line ends between the two.
    const near = (x) => x.s?.parentNode === box
    if (all.length > 1 && all.length < 300) { const a = near(beyond(all[0], true)), z = near(beyond(all.at(-1))); if (a !== z) { const x = a ? l : r; return near(x) ? ` for "${x.t}"` : '' } }
    const b = e.getBoundingClientRect(), beside = ({ s }) => { if (!s || (s.nodeType === 1 && tall(s) > b.height * 5)) return false; const w = document.createRange(); w.selectNodeContents(s); const at = w.getBoundingClientRect(), y = at.top + at.height / 2; return !!at.height && y > b.top - 4 && y < b.bottom + 4 }
    const [x, y] = [beside(l), beside(r)], other = x ? r : l
    // Words that run on in the next line can belong to it just as well.
    return x === y || (near(other) && (other.s.nodeType === 3 || /^inline/.test(getComputedStyle(other.s).display))) ? '' : ` for "${(x ? l : r).t}"`
  }
  const monthOf = (e) => { for (let p = up(e), i = 0; p && p !== document.body && i < 9 && p.textContent.length < 3000; p = up(p), i++) { const m = calendar(p).get(e); if (m !== undefined) return m } }
  const place = (e, k) => {
    const own = name(e)
    if (k === 'radio' || (own && (alike().get(e)?.all.length || 0) < 2)) return ''
    // The day of a calendar belongs to its month. The names of the other days say nothing.
    const m = DAY.test(own) ? monthOf(e) : undefined
    if (m !== undefined) return m && ` for "${m}"`
    const core = (s) => bare(s).toLowerCase().replace(/[\s.^]+/g, '')
    const twins = alike().get(e), other = (p) => (twins ? [twins.all[twins.i - 1], twins.all[twins.i + 1]].some((x) => x && p.contains(x)) : [...p.querySelectorAll(e.tagName)].some((x) => x !== e && kind(x) === k && name(x) === own))
    let links = ''
    for (let p = up(e), i = 0; p && p !== document.body && i < 7; p = up(p), i++) {
      if (other(p)) return links || inLine(e)
      const t = less(clean(p.innerText), p.querySelectorAll('button,[role=button],select'))
      if (!t || core(t) === core(own)) continue
      // Beside "Delete" mostly stands "Edit". The words of the row say more than that.
      links = ` for "${cut(t, 60)}"`
      if (less(t, p.querySelectorAll('a'))) return links
    }
    return links
  }
  // Where a handle on a line stands, such as the highest price of a filter, and how far it goes.
  const gauge = (e) => {
    const own = e.type === 'range', [now, min, max] = own ? [e.value, e.min || '0', e.max || '100'] : ['now', 'min', 'max'].map((a) => e.getAttribute('aria-value' + a) || '')
    if (!own && !/^(?:slider|spinbutton)$/.test(kind(e))) return null
    const say = clean((!own && e.getAttribute('aria-valuetext')) || now)
    return { now: now === '' ? NaN : +now, min: min === '' ? -Infinity : +min, max: max === '' ? Infinity : +max, say, goes: min !== '' && max !== '' ? `${min} to ${max}` : '' }
  }
  // What stands openly on a part that goes by another name, such as the price on a card that is called "View the details of the tent".
  const unsaid = (e, k) => {
    const said = /^(?:link|button|option|menuitem|tab|checkbox|radio|switch)$/.test(k) && !filled(e) && (e.hasAttribute('aria-label') || e.hasAttribute('aria-labelledby')) && given(e).toLowerCase().match(/\p{L}+|\p{N}+/gu)
    if (!said) return ''
    const words = (l) => bare(l).toLowerCase().match(/\p{L}+|\p{N}+/gu) || [], fresh = (l) => words(l).some((w) => !said.some((x) => x.startsWith(w)))
    let all = spelled(e).split('\n').map(clean).filter(fresh)
    if (!all.length) return ''
    // The heart or the button in it speaks for itself, and in a font of signs the name of a sign is no word.
    const own = new Set(inside(e, k).flatMap((x) => spelled(x).split('\n').map(clean))), signs = [...e.querySelectorAll('*')].filter((x) => /icon|symbol|glyph|awesome/i.test(getComputedStyle(x).fontFamily)).map((x) => clean(x.innerText)).filter(Boolean)
    all = all.filter((l) => !own.has(l)).map((l) => clean(signs.reduce((t, w) => t.replace(w, ' '), l))).filter(fresh)
    return cut(all.filter((l, i) => !all.slice(0, i).some((m) => words(l).every((w) => words(m).includes(w)))).join(', '), 160)
  }
  const SHAPE = { date: '2027-03-14', time: '15:30', month: '2027-03', week: '2027-W11', 'datetime-local': '2027-03-14T15:30' }
  const about = (e, k) => {
    let s = `[${id(e)}] ${k} "${name(e)}"${place(e, k)}`
    if (k === 'field') s += secret(e) ? (e.value ? ' (private, filled in)' : ' (private, only the person fills this in)') : ` = "${cut(clean(e.isContentEditable ? e.innerText : e.value), 90)}"`
    if (k === 'field' && !e.value && SHAPE[e.type]) s += ` (written like ${SHAPE[e.type]})`
    const g = gauge(e)
    if (g) s += (k !== 'field' && g.say ? ` = "${cut(g.say, 60)}"` : '') + (g.goes ? ` (${g.goes})` : '')
    if (k === 'choice' && e.options) s += ` = "${chosen(e)}"${e.multiple ? ' (several can be chosen)' : ''} of ${e.options.length}: ${cut([...e.options].slice(0, 60).map(option).join(' | '), 900)}`
    else if (k === 'choice' && secret(e)) s += e.value ? ' (private, filled in)' : ' (private, only the person fills this in)'
    else if (k === 'choice') { const v = clean(e.tagName === 'INPUT' ? e.value : spelled(e)); if (v && v !== name(e)) s += ` = "${cut(v, 90)}"` }
    if (['checkbox', 'radio', 'switch'].includes(k)) s += (e.checked ?? e.getAttribute('aria-checked') === 'true') ? ' (on)' : ' (off)'
    else if (e.getAttribute('aria-pressed') === 'true') s += ' (on)'
    return s + state(e)
  }
  // The number of the page in view is often only painted: <li class="active"><a>2</a></li>.
  const PAGER = 'nav,[role=navigation],[class*="pagin" i],[class*="pager" i],[class*="page-item" i]'
  const painted = (e) => {
    if (!/^(?:page[\s-]?)?\d{1,4}$/i.test(name(e)) || !e.closest(PAGER)) return false
    const on = (x) => [x, ...x.querySelectorAll('*')].some((y) => [...y.classList].some((c) => /(?:^|[-_])(?:active|current|selected)$/i.test(c)))
    for (let x = e, i = 0; x && i < 3; x = x.parentElement, i++) {
      const row = [...(x.parentElement?.children || [])].filter((y) => /\d/.test(y.textContent))
      if (row.length > 1) return on(x) && row.filter(on).length === 1
    }
    return false
  }
  const state = (e) => (e.getAttribute('aria-expanded') === 'true' ? ' (open)' : '') + (e.getAttribute('aria-selected') === 'true' || e.getAttribute('aria-current') || painted(e) ? ' (current)' : '') + (e.disabled || e.getAttribute('aria-disabled') === 'true' ? ' (greyed out)' : '') + (e.hasAttribute('aria-haspopup') && /^more\b/i.test(name(e)) ? ' (menu)' : '')
  const BLOCK = /^(?:P|DIV|SECTION|ARTICLE|LI|UL|OL|TR|TABLE|H[1-6]|HEADER|FOOTER|MAIN|NAV|ASIDE|FORM|FIELDSET|DL|DT|DD|PRE|BLOCKQUOTE|FIGURE|DETAILS|DIALOG|BR|HR)$/
  const SKIP = /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|HEAD|LINK|META|CANVAS|OBJECT|EMBED)$/i
  // Adverts change all the time and hold nothing that anybody asked for.
  const AD = 'ins.adsbygoogle,[id^="google_ads"],[id^="div-gpt-ad"],[data-google-query-id],[data-ad-slot],[aria-label="Advertisement" i],iframe[title*="3rd party ad" i],iframe[title*="advertisement" i],iframe[id*="google_ads"],iframe[name*="google_ads"]'
  const advert = (e) => e.matches(AD) || (e.tagName === 'IFRAME' && !!globalThis.fcAds?.test(e.src || '') && !fcAds.test(location.href))
  // What another site shows inside of a page cannot be read from here, but it has an address of its own. Where it checks for a person, takes money or a sign-in, it stays with the person.
  const HUMAN = /captcha|challenge|turnstile|arkose|stripe|paypal|braintree|adyen|checkout|payment|\/gsi\/|sign-?in|log-?in|oauth/i
  const elsewhere = (e) => { try { const u = new URL(e.src); return /^https?:$/.test(u.protocol) && !HUMAN.test(u.href) ? u : null } catch { return null } }
  // What is inside of a part and does something else: the heart on a card that is a link, the rows below a row of a tree, the field in a button.
  const inside = (e, k) => {
    if (!/^(?:link|button|treeitem|tab|option|menuitem)$/.test(k) || !e.firstElementChild) return []
    const b = e.getBoundingClientRect(), room = b.width * b.height
    const all = [...e.querySelectorAll('a[href],button,input,select,textarea,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=slider],[role=tab],[role=treeitem],[role^=menuitem],[contenteditable=true],[onclick]')].filter((x) => {
      const m = seen(x) && kind(x), r = m && x.getBoundingClientRect()
      return m && (/^(?:field|file|treeitem|radio|slider)$|^menuitem/.test(m) || (m === 'choice' && x.options) || (/^(?:button|link|switch|checkbox|tab)$/.test(m) && !/^(?:option|menuitem)$/.test(k) && r.width * r.height < room * 0.6 && name(x) !== name(e)))
    })
    return all.filter((x) => !all.some((y) => y !== x && y.contains(x)))
  }
  // A menu that only opens under the mouse is part of the page already. Its links can be used without opening it.
  const MENU = 'nav,header,menu,[role=navigation],[role=menubar],[class*="nav" i],[class*="menu" i],[id*="nav" i],[id*="menu" i]'
  let shown = null
  const closed = (n) => {
    const m = n.parentElement?.closest(MENU)
    // Some themes write "menu" on the whole page. What is hidden in it is no menu for that.
    if (!/^(?:UL|OL|DIV|NAV|SECTION|MENU)$/.test(n.tagName) || !(n.parentElement?.tagName === 'LI' || (m && !/^(?:BODY|HTML|MAIN)$/.test(m.tagName) && !m.querySelector('h1,main')))) return ''
    const box = n.parentElement, near = box.children.length < 4 ? clean(box.innerText) : clean(n.previousElementSibling?.innerText), of = near.length < 50 ? near : ''
    if (/^(?:BODY|MAIN)$/.test(box.tagName)) return ''
    // What stands openly on the page as well is not told twice.
    const plain = (a) => a.href + '\n' + clean(a.textContent)
    shown ||= new Set([...document.links].filter(seen).map(plain))
    const all = [...n.querySelectorAll('a[href]')].filter((a) => !/^(?:#|javascript:)/i.test(a.getAttribute('href')) && clean(a.textContent) && !shown.has(plain(a)))
    if (!all.length) return ''
    const most = globalThis.fcAll ? 200 : 14
    return `(menu${of && ` "${of}"`}) ${all.slice(0, most).map((a) => `${cut(clean(a.textContent), 60)}[${id(a)}]`).join(' ')}${all.length > most ? ` and ${all.length - most} more, use action "find" with a word to see them` : ''}`
  }
  // A window, a banner or a list that lies over the page. The frame that a whole app is built in is none.
  const corner = (x, l) => {
    const b = x.getBoundingClientRect(), all = clean(l.innerText), near = (p) => { const r = p.getBoundingClientRect(); return b.top - r.top < 64 && Math.min(r.right - b.right, b.left - r.left) < 64 }
    let box = l
    for (let p = up(x); p && p !== l; p = up(p)) {
      // Boxes that only put the window in the middle hold the same words as the window.
      if (near(p) && clean(p.innerText) === all) return true
      const r = p.getBoundingClientRect()
      if (r.width < innerWidth * 0.95 || r.height < innerHeight * 0.95) box = p
    }
    return near(box)
  }
  // A cross that takes an article out of the cart looks just like the one that closes a window. Its row has a price or a number of pieces, its maker called it "remove", or the whole window is about buying. What it probably takes away is given back.
  const BUYS = /check-?out|(?<!\p{L})(?:cart|basket|bag|(?:sub-?|grand )?total|your order|order (?:now|total|summary)|warenkorb|kasse|(?:zwischen|gesamt)summe|bestellübersicht|panier|carrito|cesta)(?!\p{L})/iu
  const COSTS = /[$€£¥]\s?\d|\d\s?(?:[$€£¥]|(?:EUR|USD|GBP|x|×)(?![a-z]))/i
  const drops = (x, l) => {
    const says = (e) => told(e, 'id', 'class', 'name', 'data-action', 'data-testid', 'data-dismiss', 'data-bs-dismiss', 'onclick').replace(/\.remove\(/g, '('), box = up(x), all = clean(l.innerText), buys = BUYS.test(all), shuts = /close|dismiss/i.test(says(x))
    let row = box
    while (row && row !== l && !less(clean(row.innerText), [x])) row = up(row)
    const own = clean((row || l).innerText), t = less(own, [x]) || '?', known = shuts && /modal|dialog|pop-?up|overlay|lightbox|banner|drawer|newsletter|toast/i.test(says(x))
    // The cross of a window stands beside its first words. One further down belongs to what stands beside it there: an article, a filter, a file.
    const part = !!row && row !== l && !known && (!all.startsWith(own.slice(0, 40)) || ((buys || !shuts) && COSTS.test(t)))
    return /remove|delete|(?<![a-z])(?:del|trash|chip|pill|token|facet)(?![a-z])|entfern|lösch|supprim|elimin/i.test(says(x) + (box && box !== l ? ' ' + says(box) : '')) || part || (buys && !shuts) ? t : ''
  }
  // Whether nothing is lost when a layer goes away: an open menu, a list, or the small cart of a shop. Anything else can be a question, an upload on its way or a half finished choice, and what Escape or a click beside it does there only the page knows.
  const LISTS = '[role=menu],[role=menubar],[role=listbox],[role=tree]', SAYS = '[role=status],[role=alert],[role=tooltip],[role=log],[aria-live]:not([aria-live=off])'
  // A question that somebody has to decide: "Delete 3 files?", "Do you want to keep them?". "Need help?" is none.
  const DECIDE = /(?<!\p{L})(?:(?:are )?you sure|want|wish|would you|delete|remove|discard|keep|leave|cancel|quit|stop|send|submit|save|unsaved|overwrite|replace|continue|confirm|erase|reset|pay|möchte\w*|wollen|willst|wirklich|löschen|verwerfen|abbrechen|speichern|senden|voulez|supprimer|annuler|quiere\w*|seguro|eliminar|cancelar)(?!\p{L})[^?？.!\n]{0,120}[?？]/iu
  // Whether a layer is mostly made of such parts.
  const mostly = (l, what) => l.matches(what) || [...l.querySelectorAll(what)].some((x) => clean(x.innerText).length > clean(l.innerText).length * 0.6)
  // A message that comes and goes by itself, or a hint with nothing in it to press.
  const fades = (l, all) => !all.length || mostly(l, SAYS)
  const passing = (l, all, takes) => {
    const t = l.innerText
    // A choice that was made there, and words that were written there.
    if (all.some((x) => (kind(x) === 'field' && (x.isContentEditable ? clean(x.innerText) : x.value !== x.defaultValue)) || (/^(?:checkbox|radio)$/.test(x.type) && x.checked !== x.defaultChecked) || (x.tagName === 'SELECT' && x.selectedIndex !== Math.max(0, [...x.options].findIndex((o) => o.defaultSelected))))) return false
    const window = l.matches('dialog,[role=dialog],[role=alertdialog]') || !!l.querySelector('dialog,[role=dialog],[role=alertdialog]')
    if (!window && mostly(l, LISTS)) return true
    // "Press Esc to cancel" is a warning, "Esc to close" is none.
    if ((/(?<!\p{L})esc(?:ape)?(?!\p{L})/iu.test(t) && !/(?<!\p{L})(?:clos\w*|dismiss|hide|schließ\w*|fermer|cerrar)(?!\p{L})[^.!?\n]{0,16}(?<!\p{L})esc|(?<!\p{L})esc(?:ape)?(?!\p{L})[^.!?\n]{0,16}(?:clos|dismiss|hide|schließ|fermer|cerrar)/iu.test(t)) || l.querySelector('progress,[role=progressbar],[aria-busy=true]') || DECIDE.test(t)) return false
    if (all.some((x) => /^(?:checkbox|radio|switch)$/.test(x.getAttribute('role')) && x.getAttribute('aria-checked') === 'true')) return false
    const { width: w, height: h } = l.getBoundingClientRect()
    // What hangs at its button is a menu, a hint or a small choice, whatever it is called. Something as large as the page is a part of it.
    if (!window && (l.matches('[popover]:not([popover=manual])') || mostly(l, SAYS) || (/absolute/.test(getComputedStyle(l).position) && w * h < innerWidth * innerHeight * 0.5))) return true
    return BUYS.test(t) && (takes || (!window && COSTS.test(t))) && all.every((x) => !/^(?:checkbox|radio|switch|tab)$/.test(kind(x)) && (kind(x) !== 'field' || /^(?:number|tel)$/.test(x.type) || x.inputMode === 'numeric'))
  }
  // A spot beside a layer where a click presses nothing. home: the window in which it has to be, because a click beside that one would close it. A drawing and a box that listens can take every spot in it for something.
  const spare = (l, home) => {
    const { clientWidth: w, clientHeight: h } = document.documentElement
    for (const j of [0.5, 0.35, 0.65, 0.2, 0.8, 0.95]) for (const i of [0.02, 0.98, 0.3, 0.7, 0.5, 0.15, 0.85]) {
      const x = Math.round(w * i), y = Math.round(Math.min(h, innerHeight) * j), t = hit(document, x, y)
      if (!t || holds(l, t) || (home && !holds(home, t))) continue
      let p = t
      while (p && p !== document.body && p !== document.documentElement && !kind(p) && !acts.has(p) && !p.isContentEditable && !p.matches('svg,svg *,iframe,frame,video,audio,canvas,object,embed,label,[role=application],[onclick],[draggable=true]')) p = up(p)
      if ((!p || p === document.body || p === document.documentElement) && /^(?:auto|default|text)$/.test(getComputedStyle(t).cursor)) return { x, y }
    }
    return {}
  }
  const layer = (from, not) => {
    let l = null
    for (let p = from; p && p !== document.body && p !== document.documentElement; p = up(p)) {
      if (not && p.contains(not)) break
      const s = getComputedStyle(p)
      if (/fixed|sticky/.test(s.position) || (s.position === 'absolute' && +s.zIndex > 0) || p.matches('dialog,[role=dialog],[role=alertdialog],[popover]')) l = p
    }
    return l
  }
  // Of a window and the shade behind it, the window has the words and the way out. Both often stand side by side.
  // Of a bar and the menu that hangs out of it, only the menu lies over the page.
  const front = (over, e) => {
    const bar = layer(over, e) || over, r = bar.getBoundingClientRect()
    let l = bar
    if (!bar.matches('dialog,[role=dialog],[role=alertdialog]')) for (let p = over; p && p !== bar && holds(bar, p); p = up(p)) { const b = p.getBoundingClientRect(); if (/absolute|fixed/.test(getComputedStyle(p).position) && clean(p.innerText).length > 3 && (b.bottom > r.bottom + 8 || b.top < r.top - 8 || b.right > r.right + 8 || b.left < r.left - 8)) l = p }
    const free = (x) => /fixed|absolute/.test(getComputedStyle(x).position) && clean(x.innerText) && seen(x) && ((r) => r.width > 0 && r.bottom > 0 && r.top < innerHeight)(x.getBoundingClientRect())
    if (clean(l.innerText) || l.querySelector('iframe,video,img')) return l
    for (let p = l, i = 0; p && p !== document.body && i < 3; p = up(p), i++) for (const x of up(p)?.children || []) {
      const w = x !== p && !x.contains(e) && !e.contains(x) && [x, ...[...x.querySelectorAll('*')].slice(0, 40)].find(free)
      if (w) return w
    }
    return l
  }
  // The days of a calendar share one line for each month. A line for every day would cost more than all the rest of the page.
  const days = (rows) => {
    const day = (l) => {
      const m = /^\[(\d+)\] (?:button|link|checkbox|radio|option|menuitem|tab) "([^"]{1,70})"(?: for "([^"]*)")?((?: \([^()]*\))*)(?:: (.{1,40}))?$/.exec(l)
      if (!m) return null
      const s = m[2].replace(/^(?:choose|select|pick)\s+/i, ''), of = month(s), hint = (/^\d{1,2}$/.test(s) && alone(m[3])) || '', rest = s.replace(MONTH, ' ').replace(YEAR, ' '), d = OF_MONTH.exec(rest)?.[1]
      if (!d || (!of && s !== d)) return null
      const week = /(?<!\p{L})(?:mon|tue|wed|thu|fri|sat|sun)(?=\p{L}*day|[^\p{L}]|$)/iu.exec(rest)?.[0] || '', more = clean(rest.replace(OF_MONTH, ' ').replace(/(?<!\p{L})(?:mon|tue|wed|thu|fri|sat|sun)\p{L}*/iu, ' ').replace(/[\s,]+/g, ' '))
      if (more.length > 28) return null
      const also = [more, m[5]].filter(Boolean).join(', ')
      return { n: m[1], d: +d, of, hint, say: (week ? week + ' ' : '') + +d + (also ? ` (${also})` : ''), off: /greyed out/.test(m[4]), state: m[4].replace(' (off)', '') }
    }
    // A month and nothing else. It stands right above its days, or the arrows and the names of the week days are in between.
    const alone = (l) => { const [, side = '', s = ''] = /^(before |after )?(.{3,40})$/.exec(l || '') || []; return month(s) && !/[\p{L}\p{N}]/u.test(s.replace(MONTH, '').replace(YEAR, '')) ? side.replace(/^./, (c) => c.toUpperCase()) + month(s) : '' }
    // A row between the days and what stands above them: the months in it, or only a year. plain: not on something that leads to another month.
    const NAMED = MONTHS, LEADS = new RegExp(`(?:${NAMED.source}|\\(?(?:go to |show )?(?:the )?(?:prev(?:ious)?|next|back|today)(?: (?:month|year|week))?\\)?)\\[\\d+\\]`, 'giu')
    const title = (l) => {
      const p = /^\[\d+\] (\w+) "([^"]*)"(?: for "[^"]*")?(?: = "([^"]*)")?/.exec(l), set = p && /^(?:choice|field)$/.test(p[1])
      const all = p ? (set ? p[3] || '' : p[2]) : l, free = p ? all : all.replace(LEADS, ' '), s = month(free) ? free : all.replace(/\[\d+\]/g, ' ')
      if (s.length > 80 || /[\p{L}\p{N}]/u.test(s.replace(NAMED, ' ').replace(YEAR, ' '))) return null
      const m = [...s.matchAll(NAMED)].map((x) => month(x[0])).filter(Boolean), y = YEAR.exec(s)?.[0]
      return m.length || y ? { m, y, plain: set || !p } : null
    }
    const between = (l) => /^\[\d+\] (?:button|link) "\(?(?:go to |show )?(?:the )?(?:prev|next|back|today|[‹›«»<>←→])[^"]{0,40}"/i.test(l) || (l.length < 90 && !/[\p{L}\p{N}]/u.test(l.replace(/(?<!\p{L})(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?|mo|tu|we|th|fr|sa|su|[mtwfs])(?!\p{L})/giu, '')))
    const out = []
    for (let i = 0; i < rows.length; i++) {
      const run = []
      for (let j = i, d; j < rows.length && (d = day(rows[j])); j++) run.push(d)
      let found = [], year = ''
      if (run.length > 1) for (let b = 1; b < 12 && b <= out.length; b++) { const t = title(out.at(-b)); if (t?.m.length) found.push(...t.m.reverse().map((m) => ({ m, plain: t.plain }))); else if (t) year ||= t.y; else if (!between(out.at(-b))) break }
      // An arrow can carry the name of the month to which it leads. A plain line goes before that.
      if (found.some((x) => x.plain)) found = found.filter((x) => x.plain)
      // Where two months lie side by side, their names can both stand before the days of the first one.
      const names = found.slice(0, 4).reverse().map((x) => x.m + (year && !YEAR.test(x.m) ? ' ' + year : '')), near = names.at(-1) || ''
      if (run.length < (near || run.some((x) => x.hint) ? 2 : run.every((x) => x.of) ? 4 : 10)) { out.push(rows[i]); continue }
      i += run.length - 1
      const parts = []
      // A new month begins with its name, or where the days begin again.
      while (run.length) { const k = run.findIndex((x, j) => j && (x.of !== run[0].of || (!x.of && x.d < run[j - 1].d))); parts.push(run.splice(0, k < 0 ? run.length : k)) }
      // The last days of the month before and the first ones of the next month often stand there as well. The long rows are the months themselves.
      const main = names.length > 1 && names.length === parts.length ? parts.map((_, j) => j) : names.length > 1 ? parts.map((_, j) => j).filter((j) => parts[j].length > 19) : near ? [parts.reduce((m, p, j) => (p.length > parts[m].length ? j : m), 0)] : []
      const sure = main.length === names.length && !!near, called = (j) => {
        if (!sure) return 'Numbers'
        const at = main.indexOf(j), next = main.findIndex((k) => k > j)
        return at >= 0 ? names[at] : next >= 0 && (parts[j][0].d > 15 || next === 0) ? 'Before ' + names[next] : 'After ' + names[next < 0 ? names.length - 1 : next - 1]
      }
      const made = parts.map((part, j) => {
        const free = part.filter((x) => !x.off), no = part.filter((x) => x.off).map((x) => x.d)
        const shut = no.reduce((l, d) => { const a = l.at(-1); if (a && d === a[1] + 1) a[1] = d; else l.push([d, d]); return l }, []).map(([a, b]) => (a === b ? a : b === a + 1 ? `${a} ${b}` : `${a} to ${b}`)).join(', ')
        return `${part[0].of || part.find((x) => x.hint)?.hint || called(j)}: ${free.map((x) => `${x.say}[${x.n}]${x.state}`).join(' ')}${shut ? `${free.length ? ' ' : ''}(greyed out: ${shut})` : ''}`
      })
      // The names right above are said in the lines themselves now.
      for (let t; !/\[\d+\]/.test(out.at(-1) || '[0]') && (t = title(out.at(-1)))?.m.length && t.m.every((m) => made.some((l) => l.startsWith(m))); ) out.pop()
      out.push(...made)
    }
    return out
  }
  // Whether boxes stand beside each other: they share most of their height.
  const abreast = (all) => all.every((r) => Math.min(r.bottom, all[0].bottom) - Math.max(r.top, all[0].top) > Math.min(r.height, all[0].height) / 2)
  // A box in the middle of a line, such as the number behind its name: what stands beside it in the same row of boxes stays on the same line. That holds in a part that is no box itself, and beside words that are only read out loud.
  const amid = (n) => {
    const p = n.parentElement
    if (n.tagName !== 'DIV' || !p || n.childElementCount > 2 || p.childElementCount > 6 || n.textContent.length > 60 || p.textContent.length > 200 || [...n.children].some((x) => BLOCK.test(x.tagName))) return false
    const s = getComputedStyle(p)
    if (!/flex$/.test(s.display) || !/^row/.test(s.flexDirection) || s.flexWrap !== 'nowrap' || (BLOCK.test(p.tagName) && ![...p.children].some(aloud))) return false
    const near = [...p.children].filter((x) => !aloud(x) && x.offsetHeight > 1)
    // "Basic $19" beside "Student $5" are two things with a number each.
    return near.length < 5 && near.filter((x) => /\p{L}{2}/u.test(x.innerText) && /\d/.test(x.innerText)).length < 2 && abreast(near.map((x) => x.getBoundingClientRect()))
  }
  // Around such boxes, a part that is no box by its name still has a line of its own, such as the tags that a site makes up itself. Only what stands beside it can be on the same line.
  const lone = (n) => {
    if (BLOCK.test(n.tagName) || ![...n.children].some((x) => x.tagName === 'DIV') || !/^(?:flex|grid|block)$/.test(getComputedStyle(n).display)) return false
    const b = n.getBoundingClientRect()
    return b.height > 1 && [n.previousElementSibling, n.nextElementSibling].every((x) => { const r = x?.getBoundingClientRect(); return !(r?.height > 1) || r.top >= b.bottom - 2 || r.bottom <= b.top + 2 }) && [...n.children].some(amid)
  }
  // A link that is a whole card, such as the goods of a shop: a box with a name and a number on lines of their own, or with a picture or bold letters and a price on one line, beside others like it. Some of them have less to say, such as "Sold out" in the place of a price.
  const nextTo = (x, way) => { do x = x?.[way]; while (x && x.nodeType !== 1 && !(x.nodeType === 3 && /\S/.test(x.data))); return x?.nodeType === 1 ? x : null }
  const tile = (e, words) => {
    const marked = (x) => x.querySelector('img,b,strong'), flowing = getComputedStyle(e).display === 'inline'
    if (!/\p{L}{2}/u.test(words) || !e.firstElementChild || (flowing && !marked(e))) return false
    const card = (x) => (!flowing && /\d/.test(x.innerText) && /\S\s*\n\s*\S/.test(x.innerText)) || (/[$€£¥₹]\s?\d|\d\s?(?:[$€£¥₹]|EUR|USD|GBP|CHF)/.test(x.innerText) && marked(x)), need = card(e) ? 1 : 2
    for (let i = 0, n = 0, a = e, b = e; i < 4 && (a || b); i++) {
      a = nextTo(a, 'previousSibling')
      b = nextTo(b, 'nextSibling')
      for (const x of [a, b]) if (x?.tagName === e.tagName && card(x) && ++n === need) return true
    }
    return false
  }
  // A row of a table stays on one line, also where its cells are built of boxes. A row with whole parts of a page in it is only there to place them.
  const CELL = 'td,th,[role=cell],[role=gridcell],[role=columnheader],[role=rowheader]'
  // The parts of an entry from left to right, where they stand side by side.
  const side = (n) => {
    if (!/^(?:LI|DIV|ARTICLE|SECTION)$|-/.test(n.tagName) || !n.childElementCount || n.childElementCount > 14 || n.textContent.length > 900 || n.querySelector('input,select,textarea,h1,h2,h3,h4,pre,iframe,ul,ol,dl,table,article,[role=row]')) return null
    // The answer to a comment is an entry inside of an entry.
    const look = (x) => x.className + '>' + [...x.children].map((c) => c.tagName + c.className), mine = look(n)
    if (n.className && [...n.querySelectorAll(n.tagName)].some((x) => x.className === n.className && look(x) === mine)) return null
    let all = [n]
    for (let i = 0; all.length === 1 && i < 5; i++) {
      const [x] = all
      // A sentence with a link in it is no row, and a link with few words stands on one line already.
      if ([...x.childNodes].some((c) => c.nodeType === 3 && /\S/.test(c.data)) || (i && kind(x) && clean(x.innerText).length <= 110)) return null
      // A link without words that lies over all of the entry is no part beside the others, and neither is what the page only shows to the eye.
      all = [...x.children].filter((c) => c.offsetWidth > 1 && c.offsetHeight > 1 && c.getAttribute('aria-hidden') !== 'true' && (/\S/.test(c.innerText) || !kind(c) || getComputedStyle(c).position !== 'absolute'))
    }
    if (all.length < 2 || all.length > 14 || all.some((x) => /^inline/.test(getComputedStyle(x).display))) return null
    // Each one begins behind the one before it, on some pages from right to left.
    const box = all.map((x) => x.getBoundingClientRect()), on = (is) => box.every((b, i) => !i || is(b, box[i - 1]))
    return abreast(box) && (on((b, a) => b.left >= a.right - 4) || on((b, a) => b.right <= a.left + 4)) ? all : null
  }
  // The entries of a list whose parts stand side by side, such as a player, their goals and their wins, are the rows of a table that does not say so. One part below the other, nobody can tell which number belongs to whom.
  // They are only joined where the whole list fits together. With one odd entry left out, the best of the others would pass for the best of all. Such a list is read part by part, like the rest of the page.
  // looks: how the rows of the lists on this page are built. The last page of a list often has only one or two of them, and these alone do not tell that they are rows. seen: what the app has noted on the pages before.
  const looks = (globalThis.fcLooks ??= new Map()), built = (x) => { let h = 7; for (const c of x.className + [...x.querySelectorAll('*')].map((c) => c.tagName + c.className)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h }
  const listed = (p) => {
    const known = once().sorts, seen = globalThis.fcBuilt
    if (known.has(p)) return known.get(p)
    known.set(p, null)
    if (!(p.childElementCount > (seen ? 0 : 2)) || p.childElementCount > 4000) return null
    const kids = [...p.children].filter((x) => !SKIP.test(x.tagName) && x.offsetWidth > 1 && x.offsetHeight > 1)
    const like = seen && kids.length < 6 ? kids.map((x) => side(x) && seen.get(built(x))).find(Boolean) : null, least = like ? 1 : 3
    // Three of them tell for most parts of a page that they are no such list.
    if (!like && (kids.length < 3 || [1, kids.length >> 1, kids.length - 2].filter((i) => side(kids[i])).length < 2)) return null
    const all = kids.map((x) => ({ x, c: side(x) })), said = (r) => (r.said ??= r.c.map((x) => clean(x.innerText))), digits = (t) => /\d/.test(t)
    let from = 0, to = all.length
    while (from < to && !all[from].c) from++
    while (to > from && !all[to - 1].c) to--
    // Above and below may stand a title or a button for more. Several lines with a number are an entry that is drawn in another way, such as the first three on their steps.
    if ([...all.slice(0, from), ...all.slice(to)].some(({ x }) => digits(x.innerText) && x.innerText.split('\n').filter((l) => /\S/.test(l)).length > 1)) return null
    let rows = all.slice(from, to), head = null
    if (rows.length < least || rows.some((r) => !r.c)) return null
    // The names over the columns: words without a number, drawn in another way than the entries. Often they stand right above the list, in a box of their own.
    const shape = (x) => x.className + [...x.querySelectorAll('*')].map((c) => c.tagName + c.className), letters = (t) => /\p{L}/u.test(t), font = (r) => { const s = getComputedStyle(r.c[0]); return s.fontWeight + s.fontSize + s.color }
    // "Free" over prices is one of them, and the name of a plan where nothing below is a price.
    const sum = /[$€£¥₹]|\b(?:EUR|USD|GBP)\b/, paid = (r, k) => rows.filter((o) => o !== r && sum.test(said(o)[k] || '')).length >= rows.length / 2
    const names = (r) => !said(r).some(digits) && said(r).filter(letters).length > 1 && said(r).every((t, k) => t.length < 40 && !/^(?:(?:sold out|on request|not available|unavailable)(?!\p{L})|(?:new|n\/a)$)/iu.test(t) && !(/^(?:free|gratis|kostenlos)(?!\p{L})/iu.test(t) && paid(r, k)))
    // "Best | Cheapest | Fastest" and "Distance | Price | Rating" over a list choose its order. A price has a number under it, and a currency if another column has one.
    const MEASURE = /^(?:price|cost|fare|fee|preis|rating|score|stars|reviews?|distance|duration|time|date|age|size|views|sales|points|wins|games)$/i
    const orders = (r) => r.x.querySelector('a[href],[role=tab],[role=radio],[aria-selected],[aria-pressed]') || said(r).some((t) => /^(?:most|top|\p{L}{2,}est|newly|recommended|relevance|popular|trending)(?!\p{L})/iu.test(t)) || said(r).some((t, k) => { const has = (is, i = k) => rows.filter((o) => is.test(said(o)[i] || '')).length >= rows.length * 0.6; return MEASURE.test(t) && (!has(/\d/) || (/price|cost|fare|preis/i.test(t) && !has(sum) && r.c.some((_c, i) => has(sum, i)))) })
    if (rows.length > 1 && names(rows[0]) && (shape(rows[0].x) !== shape(rows[1].x) || font(rows[0]) !== font(rows[1])) && (rows.slice(1).some((r) => said(r).some((t) => !t)) || rows.slice(1).filter((r) => said(r).some(digits)).length >= (rows.length - 1) * 0.8)) { head = rows[0]; rows = rows.slice(1) } else if (!from) {
      let x = p
      while (!x.previousElementSibling && x.parentElement?.childElementCount === 1) x = x.parentElement
      const r = { x: x.previousElementSibling }, box = (c) => c.getBoundingClientRect(), near = (a, b) => Math.min(Math.abs(a.left - b.left), Math.abs(a.right - b.right), Math.abs(a.left + a.right - b.left - b.right) / 2) < 24
      r.c = r.x && r.x.offsetHeight > 1 && side(r.x)
      if (r.c && r.c.length === rows[0].c.length && names(r) && r.c.every((c, i) => near(box(c), box(rows[0].c[i]))) && !orders(r)) head = r
    }
    // An empty place shows a table as well, such as a plan without one of the features.
    const pressed = (x) => [...new Set([x, ...x.querySelectorAll('button,[role=button]')].filter((e) => e.matches('button,[role=button]')).map((e) => clean(e.innerText) || clean(e.getAttribute('aria-label'))).filter(Boolean))]
    const empty = (x) => !x.querySelector('img[alt]:not([alt=""]),a[href]') && !starred(x) && !starsIn(x) && !pressed(x).some((w) => STARS.test(w)) && !/[\p{L}\p{N}]/u.test(pressed(x).reduce((t, w) => t.replace(w, ''), clean(x.innerText)))
    // The sum over the list has no button as the entries have.
    if (rows.some((r) => r.c.length !== rows[0].c.length)) for (const r of rows) { r.tools = r.c.filter((x) => pressed(x).length && empty(x)); r.c = r.c.filter((x) => !r.tools.includes(x)); r.said = null }
    const n = rows[0].c.length, most = (k, is, part = 0.6) => rows.filter((r) => is(said(r)[k])).length >= rows.length * part
    if (rows.length < least || (like && like.n !== n) || rows.some((r) => r.c.length !== n || said(r).some((t) => t.length > 160) || r.c.some((x) => x.innerText.split('\n').some((l) => l.length > 90)))) return null
    // One below the other.
    const box = rows.map((r) => r.x.getBoundingClientRect()).sort((a, b) => a.top - b.top)
    if (box.some((b, i) => i && b.top < box[i - 1].bottom - 4)) return null
    // What the columns hold. own: words that are different from row to row, so they name something. marks: what stands beside the numbers.
    const cols = rows[0].c.map((_x, k) => {
      const words = rows.map((r) => new Set(said(r)[k].toLowerCase().match(/\p{L}{2,}/gu))), count = new Map(), marks = new Map()
      for (const w of words) for (const x of w) count.set(x, (count.get(x) || 0) + 1)
      for (const r of rows) for (const m of new Set([...said(r)[k].matchAll(/([$€£¥₹])\s?\d|\d\s?(%|[$€£¥₹]|\p{L}+)/gu)].map((m) => m[1] || m[2]))) marks.set(m, (marks.get(m) || 0) + 1)
      const number = most(k, digits), units = [...marks].filter(([, c]) => c >= rows.length * 0.6).map(([m]) => m).sort()
      return { own: words.filter((w) => [...w].some((x) => count.get(x) < rows.length * 0.6)).length >= rows.length / 2, number, marks: units.length ? units : number ? ['#'] : [] }
    })
    if (!like && !head && !cols.some((c) => c.number) && !rows.some((r) => r.c.some((x, k) => empty(x) && !rows.every((o) => empty(o.c[k]))))) return null
    // Goods or teams beside each other are several entries: each has a name and a number of the same kind, or more lines than one, or the columns begin again.
    const lines = rows[0].c.map((_x, k) => rows.filter((r) => r.c[k].innerText.split('\n').filter((l) => /\S/.test(l)).length > 1).length >= rows.length / 2)
    if (!like && cols.filter((c, k) => c.own && lines[k]).length > 1) return null
    const sign = cols.map((c) => [c.own, c.number, ...c.marks].join())
    if (!like && cols.some((a, i) => cols.slice(i + 1).some((b) => a.own && a.number && b.own && b.number && a.marks.some((m) => b.marks.includes(m))))) return null
    for (let q = 1; !like && q <= n / 2; q++) if (n % q === 0 && cols.slice(0, q).some((c) => c.own) && sign.every((s, k) => s === sign[k % q])) return null
    if (!like && rows.slice(0, 5).some((r) => { const w = r.c.flatMap(pressed); return new Set(w).size < w.length })) return null
    if (head?.c.length !== n) head = null
    // A column that is empty in every row, or only holds what can be used, needs no place in the line. An empty place in one row does: what follows would move under the wrong name.
    const drop = new Set(), found = new Map()
    // Signs that differ from row to row, such as an arrow up or down or a number of stars, do say something.
    const drawn = (r, k) => pressed(r.c[k]).reduce((t, w) => t.replace(w, ''), said(r)[k]).trim() || trend(r.c[k])
    const bare = like ? like.bare : rows[0].c.map((_x, k) => k).filter((k) => rows.every((r) => empty(r.c[k])) && new Set(rows.map((r) => drawn(r, k))).size < 2 && !letters(head ? said(head)[k] : ''))
    for (const k of bare) for (const r of head ? [head, ...rows] : rows) drop.add(r.c[k])
    for (const r of rows.slice(0, 12)) looks.set(built(r.x), { n, bare })
    if (rows[0].c.filter((x) => !drop.has(x)).length < 2) return null
    for (const r of head ? [head, ...rows] : rows) { for (const x of r.tools || []) drop.add(x); found.set(r.x, Object.assign(new Set([...r.c, ...(r.tools || [])]), { drop, free: !head })) }
    known.set(p, found)
    return found
  }
  const cells = (n) => {
    if (n.tagName !== 'TR' && n.getAttribute('role') !== 'row') {
      const own = n.parentNode?.children && listed(n.parentNode)?.get(n)
      if (own || !n.nextElementSibling) return own || null
      let x = n.nextElementSibling
      while (x.childElementCount === 1) x = x.firstElementChild
      return listed(x)?.get(n) || null
    }
    const all = [...n.querySelectorAll(CELL)]
    if (all.length < 2 || n.textContent.length > 4000 || n.querySelector('tr,[role=row],h1,h2,h3,pre,textarea,iframe') || (n.textContent.length > 250 && all.some((x) => clean(x.innerText).length > 250))) return null
    return new Set(all.filter((x) => !all.some((y) => y !== x && y.contains(x))))
  }
  // A long list often holds only the rows in view. The room for the others is kept free with a height or a margin that a script sets, and they are drawn when somebody scrolls there.
  const roller = (e) => { for (let p = e; p && p !== document.body && p !== document.documentElement; p = up(p)) if (p.clientHeight > 60 && p.scrollHeight > p.clientHeight + 40 && getComputedStyle(p).overflowY !== 'visible') return p; return document.scrollingElement }
  const gaps = () => {
    const found = new Map()
    for (const s of document.querySelectorAll('[style*="height"],[style*="padding"]')) {
      const px = (k) => (/px$/.test(s.style[k]) ? parseFloat(s.style[k]) : 0), room = Math.max(px('height'), px('minHeight'), px('paddingTop'), px('paddingBottom'))
      if (room < 200 || SKIP.test(s.tagName) || /^(?:IMG|VIDEO|I?FRAME)$/.test(s.tagName)) continue
      const box = roller(up(s)), page = box === document.scrollingElement, view = page ? innerHeight : box.clientHeight
      if (room < view * 0.6) continue
      let list = page ? s : box
      for (let i = 0; i < 4 && list && !/\S/.test(list.textContent); i++) list = up(list)
      if (!list || list === document.body || list === document.documentElement || !seen(list)) continue
      const b = s.getBoundingClientRect(), was = found.get(list)
      found.set(list, { list, box, page, view, top: Math.min(b.top, was?.top ?? b.top), bottom: Math.max(b.bottom, was?.bottom ?? b.bottom) })
    }
    const out = []
    for (const g of found.values()) {
      if ([...found.keys()].some((x) => x !== g.list && g.list.contains(x))) continue
      // Its rows: the most parts of one kind that stand in one box and have words.
      let rows = []
      for (const x of [g.list, ...g.list.querySelectorAll('*')].slice(0, 4000)) if (x.childElementCount > Math.max(2, rows.length)) { const kids = [...x.children].filter((c) => c.tagName === x.lastElementChild.tagName && /\S/.test(c.textContent) && tall(c) > 4 && tall(c) < g.view); if (kids.length > Math.max(2, rows.length)) rows = kids }
      if (rows.length < 3) continue
      const all = rows.map((x) => x.getBoundingClientRect()), top = Math.min(...all.map((r) => r.top)), bottom = Math.max(...all.map((r) => r.bottom)), high = (bottom - top) / new Set(all.map((r) => Math.round(r.top / 4))).size
      const below = g.bottom - bottom, above = top - g.top, start = Math.min(g.top, top)
      if (Math.max(below, above) < g.view * 0.6) continue
      // A picture or a map in the free room is what the room is for.
      if ([...g.list.querySelectorAll('img,canvas,video,iframe,svg')].some((x) => tall(x) > Math.max(below, above) * 0.4)) continue
      // Neither is the room free where the rest of the list stands in it: the goods of a shop, around a row of colors.
      const full = new Set(), parts = [...g.list.querySelectorAll('*')].slice(0, 8000).filter((x) => /^(?:IMG|SVG|CANVAS|VIDEO|INPUT|BUTTON)$/i.test(x.tagName) || [...x.childNodes].some((c) => c.nodeType === 3 && /\S/.test(c.data)))
      for (const x of parts) { const r = x.getBoundingClientRect(); if (r.height && r.height < g.view) for (let y = Math.floor(r.top / 20); y < r.bottom / 20; y++) full.add(y) }
      const open = (from, to) => { let most = 0, n = 0; for (let y = Math.floor(from / 20); y < to / 20; y++) { n = full.has(y) ? 0 : n + 20; most = Math.max(most, n) } return most }
      if (Math.max(open(g.top, top), open(bottom, g.bottom)) < g.view * 0.6) continue
      const said = +(g.list.closest('[aria-rowcount]') || g.list.querySelector('[aria-rowcount]'))?.getAttribute('aria-rowcount') || +rows[0].getAttribute('aria-setsize') || 0
      const first = Math.round((top - start) / high) + 1, last = first + Math.round((bottom - top) / high) - 1
      out.push({ ...g, below, above, high, first, last, of: said > last ? said : Math.max(last, Math.round((Math.max(g.bottom, bottom) - start) / high)), about: said <= last })
    }
    return out
  }
  const goes = (g) => `(These are rows ${g.first} to ${g.last} of ${g.about ? 'about ' : ''}${g.of.toLocaleString('en-US')}. The page only draws the rows in view: action "scroll" brings the next ones, "find" looks through all of them, and "read" with all set to true gets all.)`
  function lines(only, also = []) {
    const out = [], longs = only ? new Map() : new Map(gaps().map((g) => [g.list, g]))
    let row = null
    shown = null
    let line = '', last = null, spaced = 0, stuck = -1
    // Which lines each part of the page has for itself.
    const spans = []
    const end = () => {
      const t = clean(line).replace(/\(crossed out\) (?=[).,;:!?])/g, '(crossed out)')
      if (t) out.push(t)
      line = ''
      last = null
    }
    // Right below the words it belongs to, a bare sign such as a heart does not repeat them.
    const plain = (x) => clean(x.replace(/\[\d+\]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' '))
    const brief = (s) => {
      const m = /^\[\d+\] button "(?:\([^"]*\))?"( for "([^"]*?)…?")/.exec(s)
      if (!m) return s
      let said = ''
      for (let j = out.length - 1; j >= 0 && said.length < m[2].length + 60; j--) if (!/^\[\d+\] /.test(out[j])) said = plain(out[j]) + ' ' + said
      return said.includes(plain(m[2])) ? s.replace(m[1], '') : s
    }
    // While a window lies over the page, only that window can be used.
    // One that is pushed out of the window, or waits at the foot of the page for its turn, does not lie over it.
    // Some have no size themselves: only the boxes in them, which hang freely over the page, do.
    const onScreen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth }
    // And a closed one is often still there with its full size, only that all of it is faded out. Nobody can read that, so it is no part of the page.
    const parts = (e) => { const all = [], go = (x) => { for (const c of drawnIn(x)) if (c.nodeType === 1 && all.length < 200) { all.push(c); go(c) } }; go(e); return all }
    // A box that only passes its parts on has no look of its own.
    const boxy = (x) => getComputedStyle(x).display !== 'contents', clear = (x) => there(x) && x.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    const shows = (e) => { const all = parts(e); return all.some((x) => boxy(x) && clear(x)) || (!all.some((x) => boxy(x) && there(x)) && clear(e) && [e, ...all].some((x) => (x === e || !boxy(x)) && [...drawnIn(x)].some((c) => c.nodeType === 3 && /\S/.test(c.data)))) }
    const inView = (e) => (tall(e) ? onScreen(e) && e : parts(e).find((x) => boxy(x) && onScreen(x) && clear(x))) || null
    const onTop = (e) => {
      const b = inView(e)?.getBoundingClientRect(), l = b && Math.max(b.left, 0), t = b && Math.max(b.top, 0), w = b ? Math.min(b.right, innerWidth) - l : 0, h = b ? Math.min(b.bottom, innerHeight) - t : 0
      return w > 40 && h > 40 && shows(e) && [[0.5, 0.5], [0.5, 0.2], [0.2, 0.5], [0.8, 0.5], [0.5, 0.8]].some(([x, y]) => holds(e, hit(document, l + w * x, t + h * y)))
    }
    let over = null
    // What is hidden from those who listen to a page is mostly a sign, a copy or something closed. An open window and the page itself can carry that mark by mistake. Then a person sees and uses them all the same.
    const mute = (n) => n.getAttribute('aria-hidden') === 'true' && n !== over && n !== document.body && !((n.parentElement === document.body || n.matches('[role=dialog],[role=alertdialog],.modal')) && onTop(n)) && !(n.tagName === 'BUTTON' && LEAVE.test(name(n)))
    const windows = every('dialog:modal,[role=dialog],[role=alertdialog]').filter((e) => e.ownerDocument === document && seen(e))
    const faded = new Set(windows.filter((e) => !e.matches('dialog:modal') && !shows(e)))
    over = windows.filter((e) => e.matches('dialog:modal,[aria-modal=true]') && +getComputedStyle(e).opacity > 0.02 && (e.matches('dialog:modal') || (!faded.has(e) && !e.closest('[inert]') && (!e.closest('[aria-hidden=true]') || onTop(e)) && inView(e)))).at(-1) || null
    // Toolkits hide the rest of the page while a window or a menu is open. What is left then is that window, also when it does not say so.
    if (!over && !only && [...(document.body?.children || [])].some((x) => x.inert || x.getAttribute('aria-hidden') === 'true')) {
      const all = [...document.body.children].filter((x) => !SKIP.test(x.tagName) && seen(x) && /\S/.test(x.innerText)), rest = all.filter((x) => !x.inert && !mute(x))
      // A few words out of sight, with which a chart measures its letters, are not the rest of the page.
      const page = all.some((x) => !rest.includes(x) && inView(x) && (x.querySelector(PARTS) || clean(x.innerText).length > 60))
      const hangs = rest.map((x) => [x, ...parts(x)].find((p) => boxy(p) && /fixed|absolute/.test(getComputedStyle(p).position) && clear(p) && inView(p) && /\S/.test(p.innerText) && !less(clean(x.innerText), [p])))
      const open = hangs.filter((x) => x && !x.matches('[role=status],[role=alert],[aria-live]'))
      if (page && hangs.every(Boolean)) over = open.find((x) => holds(x, used())) || open.at(-1) || null
    }
    const walk = (n) => {
      if (row?.cells.has(n)) return void cell(n)
      const g = longs.get(n)
      step(n)
      if (g) { end(); out.push(goes(g)) }
    }
    // The words of a cell go on in the line of its row. What can be used in it comes right after the row.
    const cell = (n) => {
      if (!there(n) || mute(n)) return
      const before = line, from = out.length, mark = spans.length
      line = ''
      step(n)
      end()
      spans.length = mark
      const got = out.splice(from), part = (l) => /^\[\d+\] [a-z]+ "|^\((?:menu|behind)/.test(l), use = got.filter(part)
      row.after.push(...use)
      // A place that is empty in the whole list, such as that of a drawn sign, says nothing.
      if (row.cells.drop?.has(n)) return void (line = before)
      let words = got.filter((l) => !part(l)).map((l) => l.replace(/\s*\|\s*$/, '').replace(/^\|\s*/, '')).filter(Boolean).join(', ')
      // Where a button sorts the table, its words are the name of the column.
      const heads = 'th,[role=columnheader]'
      if (!words && use.length && n.matches(heads) && use.every((l) => /^\[\d+\] button "/.test(l)) && [...row.cells].every((x) => x.matches(heads))) words = cut(clean(n.innerText), 40)
      line = before + words + ' | '
    }
    const step = (n) => {
      if (n.nodeType === 3) {
        const sign = last && /\d ?$/.test(line) && (!/\s$/.test(line) || line.length === spaced) && small(last, n)
        if (sign) line = line.trimEnd() + sign
        else if (line && line.length !== stuck && !/\s$/.test(line) && /^\S/.test(n.data) && apart(n)) line += ' '
        line += n.data
        stuck = -1
        last = n
        return
      }
      if (n.nodeType !== 1) return
      const way = trend(n, line)
      if (way && !/[-+\u2212▲▼▴▾↑↓⬆⬇]\s*$/.test(line)) {
        // One that stands behind its number is put in front of it, where a sign belongs.
        const of = !/\S/.test(n.textContent) && /(\(?(?:\p{Sc}\s?)?\d[\d.,]*\s?%\)?)\s*$/u.exec(line)
        if (!of) { line += (line && !/[\s(]$/.test(line) ? ' ' : '') + way + (/[▲▼]/.test(way) ? ' ' : ''); stuck = line.length }
        else if (!/[-+\u2212▲▼▴▾↑↓⬆⬇]\s?$/.test(line.slice(0, of.index))) line = `${line.slice(0, of.index)}${way} ${of[1]} `
      }
      if (mute(n) || faded.has(n)) return
      // A sign that is drawn right into the page can be a button of its own.
      if (SKIP.test(n.tagName)) { if (n.tagName === 'svg' && seen(n)) { if (kind(n)) { end(); out.push(about(n, kind(n))) } else line += starred(n).replace(/.+/, ' $& ') } return }
      if (advert(n)) return
      if (!there(n)) {
        const menu = closed(n)
        if (menu) { end(); out.push(menu) }
        // The field for a file is mostly hidden behind a button that is easier on the eye.
        else if (n.tagName === 'INPUT' && n.type === 'file' && !n.disabled) { end(); out.push(about(n, 'file')) }
        return
      }
      // Its words stay text like any other, with the number behind them, so that a list of such boxes can still be read and added up.
      // The same goes for a link or a button that holds more words than a name can have.
      const k = kind(n), words = k && clean(n.innerText), from = out.length
      // Where the page has a longer name for it than what stands there, as for the days of a calendar, that name is worth more.
      const soft = words && !(clean(n.getAttribute('aria-label')).length > words.length) && ((k === 'button' && !n.matches('button,summary,input,[onclick],[tabindex]:not([tabindex="-1"])') && !ACT.includes(n.getAttribute('role'))) || (words.length > 110 && /^(?:button|link|option|menuitem|tab)$/.test(k)))
      if (k && !soft) {
        // Many links in a row stay on one line. Everything else gets its own.
        const stars = starsIn(n), also = [words && unsaid(n, k), !name(n).includes(stars) && stars].filter(Boolean).join(', '), whole = k === 'link' && words && !row && tile(n, words)
        if (whole) end()
        const top = out.length
        // The stars of a shop are often a button as well. They stay beside the name and the price that they belong to.
        if ((k === 'link' || (k === 'button' && STARS.test(name(n)))) && line.length < 400) line += ` ${name(n) || leads(n) || (n.querySelector('img,svg') ? '(picture)' : '(link)')}[${id(n)}]${/ \([^()]*\)$/.exec(state(n))?.[0] || ''}${also && ` (${also})`} `
        else {
          end()
          const said = brief(about(n, k))
          out.push(said + (also && !also.split(', ').every((x) => said.includes(x)) ? `: ${also}` : ''))
          // A text that can only be read, such as the code of a file on GitHub, is part of the page.
          if (n.tagName === 'TEXTAREA' && (n.readOnly || n.getAttribute('aria-readonly') === 'true') && n.value.length > 90 && !secret(n)) for (const l of n.value.split('\n')) out.push(l.trimEnd())
        }
        if (k !== 'link' && k !== 'button' && n.shadowRoot) for (const c of n.shadowRoot.childNodes) walk(c)
        else for (const c of inside(n, k)) walk(c)
        if (whole) { end(); if (out.length > top && spans.length < 8000) spans.push({ n, from: top, to: out.length - 1 }) }
        return
      }
      // A box can be hidden behind a drawn one. Then its label is what a person clicks.
      const box = n.tagName === 'LABEL' && n.control
      if (box && /^(?:checkbox|radio)$/.test(box.type) && !seen(box)) { end(); out.push(about(box, box.type)); if (clean(n.innerText).length <= 110) return }
      const block = (BLOCK.test(n.tagName) && !amid(n)) || lone(n), parts = soft && !!n.querySelector(PARTS) && within(n).length > 0
      if (block || parts) end()
      else if (line && line.length !== stuck && !/\s$/.test(line) && apart(n)) { line += ' '; spaced = line.length }
      const h = /^H([1-6])$/.exec(n.tagName), begun = out.length, alone = !clean(line)
      if (h) line += '#'.repeat(+h[1]) + ' '
      if (n.tagName === 'LI') line += '- '
      if (n.tagName === 'IMG' && clean(n.alt)) line += ` (picture: ${cut(clean(n.alt), 120)}) `
      if (n.tagName === 'VIDEO' || n.tagName === 'AUDIO') line += ` (${n.tagName.toLowerCase()}${n.paused ? ', paused' : ', playing'}) `
      if (/^I?FRAME$/.test(n.tagName)) {
        let inner = null
        try { inner = n.contentDocument?.body } catch {}
        if (inner) walk(inner)
        else if (n.offsetWidth > 60 && n.offsetHeight > 30) {
          const to = elsewhere(n)
          if (to) { end(); out.push(`${about(n, 'part')} from another site, ${to.host.replace(/^www\./, '')}: a click opens it in a tab of its own`) }
          else line += ` (part from another site: ${cut(clean(n.title || new URL(n.src || location.href, location.href).host), 80)}) `
        }
        return
      }
      const kids = drawnIn(n), mine = !row && cells(n), stars = !mine && starred(n)
      if (stars) line += ` ${stars} `
      if (n.tagName === 'PRE') { end(); for (const l of n.innerText.split('\n')) out.push(l.trimEnd()) }
      else if (mine) {
        end()
        const at = out.length, mark = spans.length
        row = { cells: mine, after: [], free: !!mine.free }
        for (const c of kids) walk(c)
        const { after, free } = row
        row = null
        end()
        spans.length = mark
        // Cells at the end that are empty, or only hold what can be used, say nothing. A row of a table ends with a stroke. The entry of a list does not, so that nobody takes one for the other, except where nothing stands behind its name.
        out.push(...out.splice(at).filter((l) => /[^\s|]/.test(l)).map((l) => { const s = l.replace(/\s*(?:\|\s*)+$/, ''); return free && s.includes(' | ') ? s : s + ' |' }))
        out.push(...after.map(brief))
      } else if (!stars || n.querySelector('a[href],button,input,select,[role=button]')) for (const c of kids) walk(c)
      // An old price is struck through, which its words alone do not say.
      if (out.length === begun && /[\p{L}\p{N}]/u.test(line) && getComputedStyle(n).textDecorationLine.includes('line-through') && !/crossed out\) *$/.test(line)) line = line.trimEnd() + ' (crossed out) '
      if (parts) {
        // With other parts in it, the number stands behind the first words of the card itself, and these come before the heart in its corner.
        end()
        const i = out.findIndex((l, j) => j >= from && !/^\[\d+\] /.test(l) && /\p{L}{2}/u.test(l))
        if (i >= 0) {
          out.splice(from, 0, `${out.splice(i, 1)[0]} [${id(n)}]`)
          // Right below its card, a sign needs no words about which card it belongs to.
          for (let j = from + 1; j < out.length; j++) out[j] = out[j].replace(/^(\[\d+\] \w+ "[^"]*") for "[^"]*"/, '$1')
        }
      } else if (soft && (clean(line) || out.length === from)) line += `[${id(n)}] `
      else if (soft) out[out.length - 1] += `[${id(n)}]`
      if (/^T[DH]$/.test(n.tagName)) line += ' | '
      if (block) end()
      if (alone && !clean(line) && out.length > begun && spans.length < 8000) spans.push({ n, from: begun, to: out.length - 1 })
    }
    walk(only || over || document.body || document.documentElement)
    end()
    // What stands behind the other tabs of a page is there already, only not shown.
    if (!over && !only) for (const l of document.querySelectorAll('[role=tablist]')) {
      const tabs = [...l.querySelectorAll('[role=tab]')], panels = [...document.querySelectorAll('[role=tabpanel]')]
      if (!seen(l) || !panels.length) continue
      tabs.forEach((t, i) => {
        const p = (t.getAttribute('aria-controls') && document.getElementById(t.getAttribute('aria-controls'))) || panels.find((x) => t.id && x.getAttribute('aria-labelledby') === t.id) || (panels.length === tabs.length ? panels[i] : null)
        const said = p && !seen(p) ? clean(p.textContent) : ''
        if (said) out.push(`(behind the tab "${name(t)}") ${cut(said, 900)}`)
      })
    }
    // The entries of the lists on the page: parts of the same kind, one after the other. The words alone do not tell whether a price belongs to the name above it or to the one below it, nor which rows of a further page are new.
    // way: where the list stands, so that it can be found again on the next page. cards: its entries have a number and take more lines than one, such as those of a shop. also: the ways of lists that count even with a single entry, as on their last page.
    const lists = () => {
      const kids = (e) => { let x = e; while (x.childElementCount === 1) x = x.firstElementChild; return [...x.children].map((c) => c.tagName + '.' + c.className) }
      const shapes = new Map(), shape = (e) => { let s = shapes.get(e); if (!s) shapes.set(e, (s = kids(e))); return s }
      const alike = (a, b) => { if (!akin(a, b)) return false; const [few, many] = [shape(a), shape(b)].sort((x, y) => x.length - y.length), rest = [...many]; return few.filter((c) => { const i = rest.indexOf(c); if (i >= 0) rest.splice(i, 1); return i >= 0 }).length * 2 >= few.length }
      // The names of the columns are no entry.
      const no = (n) => /^(?:T[DH]|TBODY|THEAD|TFOOT)$/.test(n.tagName) || (n.tagName === 'TR' ? ![...n.children].some((c) => c.tagName === 'TD') : n.matches('[role=row]') && !!n.querySelector('[role=columnheader]') && !n.querySelector('[role=cell],[role=gridcell]'))
      const beside = new Map()
      for (const x of spans) { const p = up(x.n); if (!p || x.to - x.from > 60 || no(x.n)) continue; const all = beside.get(p) || []; beside.set(p, all); const g = all.find((l) => alike(l[0].n, x.n)); if (g) g.push(x); else if (all.length < 40) all.push([x]) }
      const all = new Map()
      for (const groups of beside.values()) for (const g of groups) {
        const key = g[0].n.tagName + ' ' + up(g[0].n).tagName, near = all.get(key) || [], one = near.length < 40 && near.find((l) => alike(l[0].n, g[0].n) && level(l[0].n, g[0].n))
        if (one) one.push(...g)
        else all.set(key, [...near, g])
      }
      const seen = new Set(), numbered = (x) => out.slice(x.from, x.to + 1).some((s) => /\d/.test(s.replace(/\[\d+\]/g, '')))
      const way = (e) => { const all = [e.tagName]; for (let p = up(e); p && p !== document.body && all.length < 12; p = up(p)) all.push(p.tagName + (p.id ? '#' + p.id.replace(/\d+/g, '0') : '')); return all.join(' ') }
      const link = (e) => { const a = e.matches('a[href]') ? e : e.querySelector('a[href]'); if (!a || !/^https?:/.test(a.href) || a.href.split('#')[0] === location.href.split('#')[0]) return 0; let h = 7; for (const c of a.href) h = (h * 31 + c.charCodeAt(0)) | 0; return h }
      return [...all.values()].flat().map((l) => {
        l.sort((a, b) => a.from - b.from)
        const key = l.map((x) => x.from + '-' + x.to).join(), w = way(l[0].n)
        if (seen.has(key) || (l.length < 2 && !also.includes(w))) return null
        seen.add(key)
        const [first, ...rest] = l.map((x) => [...x.n.classList])
        return { way: w, kind: first.filter((c) => rest.every((r) => r.includes(c))), cards: l[0].n.tagName !== 'TR' && l.length > 2 && l.some((x) => x.to > x.from) && l.filter(numbered).length * 2 >= l.length, at: l.map((x) => [x.from, x.to, link(x.n)]) }
      }).filter(Boolean)
    }
    // The words of a box to tick stand in its name already.
    const twice = (l, i) => /^\[\d+\] (?:checkbox|radio|switch) "([^"]+)"/.exec(out[i - 1] || '')?.[1] === l.replace(' (crossed out)', '')
    return { over: !!over, long: [...longs.values()].map(({ first, last, of, about, below, above, view }) => ({ first, last, of, about, below: below > view * 0.2, above: above > view * 0.2 })), ...(() => {
      const keep = out.map((l, i) => !twice(l, i) && /[^\s|\-#]/.test(l) && !/^(?:advertisement|advertising|adverti[sz]ing)$/i.test(l)), some = out.filter((_l, i) => keep[i]), lines = days(some)
      // Where the lines stand now, after some were left out.
      const at = []
      let j = 0
      out.forEach((l, i) => { at.push(j); if (keep[i] && lines[j] === l) j++ })
      at.push(j)
      return { lines, lists: only || j < lines.length ? [] : lists().map((l) => ({ ...l, at: l.at.map(([a, b, link]) => [at[a], at[b + 1] - 1, link]).filter(([a, b]) => b >= a) })).filter((l) => l.at.length) }
    })() }
  }
  // Some sites put a cleverer field in place of a plain one as soon as somebody goes to it, as Wikipedia does. For a person that is still the same field, so within a step it takes over the number.
  let held = null
  const called = (s) => every('input,textarea,[contenteditable=true],[role=searchbox],[role=combobox]').filter((x) => kind(x) === 'field' && name(x) === s)
  const hold = (n, e) => {
    if (held?.e.deref() !== e) held = { e: new WeakRef(e), name: name(e), others: new WeakSet(called(name(e))) }
    held.n = n
    held.at = Date.now()
  }
  const heir = (n) => {
    // One with the same name that stood beside it all the time is another one.
    const all = held?.n === n && held.name && Date.now() - held.at < 8000 ? called(held.name).filter((x) => !held.others.has(x) && seen(x) && !secret(x)) : []
    if (all.length !== 1) return null
    ids.set(all[0], n)
    byId.set(n, new WeakRef(all[0]))
    hold(n, all[0])
    return all[0]
  }
  const find = (n) => {
    const e = byId.get(+n)?.deref()
    if (!e?.isConnected) return heir(+n)
    if (typing(e)) hold(+n, e)
    return e
  }
  // A list that draws its rows anew, as many do on scrolling, gives a part its old number back only when the page is read. So a step that begins with such a number reads it once more.
  const reached = (n) => {
    const e = find(n)
    if (e || !byId.has(+n)) return e
    lines()
    return find(n)
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  // What a person would call the way out of a window: a cross, or words that turn its offer down. "Cancel" is none of them: it can end what the request is about.
  const LEAVE = /^\(?(?:close|dismiss|no,? thanks?(?:[,.!:] ?.{0,80})?|no thank you|not now|maybe later|later|skip(?: (?:ad|this|for now))?|got it|continue (?:to (?:the )?(?:site|page|article)|without (?:accepting|agreeing|subscribing|registering|signing (?:in|up)|logging in|(?:an? )?(?:account|subscription)|ads?|supporting(?: us)?))|remind me later|schließen|nein danke|fermer|non merci|cerrar|no gracias|[x×✕✖⨯╳])\)?(?: (?:[\w'’-]+ ){0,3}(?:ad|dialog|modal|popup|pop-up|window|banner|message|overlay|layer|lightbox|prompt|notice|notification|announcement|info|promo|tooltip|toast|cart|basket|bag|menu|navigation|drawer|panel|side ?bar|sheet|filters?|search|gallery|preview|viewer|player|video|chat|widget|details|form))?\)?[.!]?$/i
  // A riddle that keeps programs out: a piece to pull into its place, or a handle to slide. It stays with the person. Such checks are known by their names in the code, or by words that ask to pull something and say that it is about being let in.
  const RIDDLES = /captcha|geetest|yidun|datadome|arkose|(?:^|[\s_-])nc_\d|btn_slide|(?:slider?|puzzle|jigsaw)[-_]?(?:verify|verification|puzzle|piece)/i
  const TUG = String.raw`(?<!\p{L})(?:slid(?:e|ing)|drag(?:ging)?|swip(?:e|ing)|(?:pull|move|push) the (?:handle|slider|arrow|button|piece)|schieb\p{L}*|zieh\p{L}*|wisch\p{L}*|gliss\p{L}+|desli[zc]\p{L}+|arrast\p{L}+|trascin\p{L}+|scorr\p{L}+)(?!\p{L})`
  const LET = String.raw`(?:(?<!\p{L})to (?:complete|pass|finish) (?:the |this )?(?:\p{L}+ )?(?:verification|captcha)|not a (?:ro)?bot|(?<!\p{L})security check:|verifies that you|(?:picture|image|photo) upright|piece fits|matching (?:shape|shadow|slot)|to match the (?:picture|image|shadow)|(?<!\p{L})to (?:verify|unlock|prove|secure your|(?:complete|fit|solve|fill) the (?:puzzle|captcha|verification|security|gap))|(?<!\p{L})into (?:the gap|place)(?!\p{L})|puzzle|rompecabezas|quebra-cabeça|missing piece|(?:you are|you're|que eres|vous êtes|sei|você é|dass (?:sie|du)) (?:a |ein |un |um )?(?:human|mensch|humain|humano|umano)|are you a robot|human verification|verifizier\p{L}*|entsperr\p{L}*|bestätigen|vérifi\p{L}*|déverrouill\p{L}*|verificar(?!\p{L})|verificare|desbloque\p{L}*|sbloccar\p{L}*)`
  const RIDDLE = new RegExp(`${TUG}[^!]{0,60}${LET}|${LET}[^!]{0,60}${TUG}|[拖滑][^。]{0,20}(?:验证|拼图|最右)|验证[^。]{0,10}[拖滑]`, 'iu')
  // Of several things to pull, such as photos to sort or the pieces of a game, only a plain question about people makes a check, and not a robot in the name of an album.
  const PEOPLE = /captcha|geetest|yidun|datadome|arkose|not a (?:ro)?bot|(?:you are|you['’]re|are you) (?:a )?(?:human|(?:ro)?bot|real person)|human verification|(?:verify|prove) (?:that )?you|security check|(?:kein|ein) (?:ro)?bot(?!\p{L})|ein mensch|(?:êtes|es) (?:bien )?(?:un )?(?:être )?(?:humain|robot)|(?:eres|es) (?:un )?(?:ser )?(?:humano|robot)|(?:sei|sia) (?:un )?(?:essere )?(?:umano|robot)|(?:você é|é) (?:um )?(?:ser )?(?:humano|robô)|验证/iu
  const spots = [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.2], [0.5, 0.8], [0.08, 0.5], [0.92, 0.5]]
  const hit = (doc, x, y) => {
    let top = doc.elementFromPoint(x, y)
    while (top?.shadowRoot && top.shadowRoot.elementFromPoint(x, y) !== top) {
      const deeper = top.shadowRoot.elementFromPoint(x, y)
      if (!deeper) break
      top = deeper
    }
    return top
  }
  const middle = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }), inView = ({ x, y }) => x > 4 && y > 4 && x < innerWidth - 4 && y < innerHeight - 4
  // How a frame stands in the page around it: where that which is drawn in it begins, behind its border, and how much larger or smaller the page draws it.
  const frameAt = (f) => { const r = f.getBoundingClientRect(), c = getComputedStyle(f), w = r.width / f.offsetWidth || 1, h = r.height / f.offsetHeight || 1; return { w, h, x: r.left + (f.clientLeft + parseFloat(c.paddingLeft)) * w, y: r.top + (f.clientTop + parseFloat(c.paddingTop)) * h } }
  // The place of a point in the window, for what stands in a frame of the page.
  const outside = (doc, x, y) => {
    for (let v = doc.defaultView; v !== window && v.frameElement; v = v.parent) { const f = frameAt(v.frameElement); x = f.x + x * f.w; y = f.y + y * f.h }
    return { x, y }
  }
  // The part under a point of the window, with the point as its own page counts it.
  const under = (p) => { let doc = document, x = hit(doc, p.x, p.y); while (framed(x)) { const f = frameAt(x); p = { x: (p.x - f.x) / f.w, y: (p.y - f.y) / f.h }; doc = framed(x); x = hit(doc, p.x, p.y) } return { x: x || doc.body, p } }
  // Where a part stands in the box around it. Scrolling is no move, also not for what stays in the window meanwhile.
  const away = (x) => { const b = x.getBoundingClientRect(), on = up(x), r = on?.getBoundingClientRect(), how = getComputedStyle(x).position; if (how === 'sticky') return { x: 0, y: 0 }; if (how === 'fixed') return { x: b.left, y: b.top }; return { x: b.left - (r?.left || 0) + (on?.scrollLeft || 0), y: b.top - (r?.top || 0) + (on?.scrollTop || 0) } }
  const stands = (x) => { const r = x.getBoundingClientRect(); return { ...away(x), left: r.left + scrollX, top: r.top + scrollY } }
  // What a page writes at a part to put it somewhere else, without giving it to another box.
  const pose = (x) => { const c = getComputedStyle(x); return [c.position, c.left, c.top, c.transform, c.translate, c.marginLeft, c.marginTop, c.gridArea, c.order, ...(x.ownerSVGElement ? ['transform', 'x', 'y', 'cx', 'cy', 'd', 'points'].map((k) => x.getAttribute(k)) : [])].join() }
  // The page and the frames in it that belong to it, also those in a frame or in a box with a root of its own. A mouse or a key is heard by the one in which it happens.
  const worlds = () => [window, ...every('iframe,frame').flatMap((f) => framed(f)?.defaultView || [])]
  // What a mouse sends, and what the browser sends while it carries something, for a window that nobody sees.
  const sends = (t, to, how) => { const { x, p } = under(to), at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: p.x, clientY: p.y, ...how }; return x.dispatchEvent(new (t.startsWith('p') ? PointerEvent : t.startsWith('d') ? DragEvent : MouseEvent)(t, at)) }
  const mice = (t, to, held) => { for (const k of ['pointer' + t, 'mouse' + t]) sends(k, to, { button: t === 'move' && k.startsWith('p') ? -1 : 0, buttons: held ? 1 : 0, ...(k.startsWith('p') ? { pointerType: 'mouse', isPrimary: true, pointerId: 1 } : {}) }) }
  // A clock, a bar that fills up or an advert changes the same spot again and again. That is no reason to wait for it.
  // With every step on the page the count starts anew, because the answer to each of them often comes into the same spot as well.
  let times = new WeakMap()
  for (const kind of ['pointerdown', 'click', 'keydown', 'input', 'change']) addEventListener(kind, () => (times = new WeakMap()), true)
  const news = (heard) => {
    const o = new MutationObserver((all) => {
      if (all.filter((m) => {
        const e = m.target.nodeType === 1 ? m.target : m.target.parentElement, was = times.get(m.target), from = was && Date.now() - was.from < 10000 ? was.from : Date.now(), n = was?.from === from ? was.n + 1 : 1
        times.set(m.target, { n, from })
        return !e?.closest?.(AD) && (n < 4 || (m.type === 'childList' && m.addedNodes.length > m.removedNodes.length))
      }).length) heard()
    })
    o.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-expanded', 'disabled'] })
    return o
  }
  const idle = new WeakSet()
  const NOTES = ['tooltip', 'tooltip-content', 'tip', 'hint', 'title', 'balloon', 'tippy-content', 'original-title', 'bs-title', 'bs-original-title']
  const WAITS = /^\s*(?:loading|searching|processing|please wait|one moment|just a moment|hold on|laden|lädt|wird geladen|bitte warten|chargement|cargando|caricamento)(?:,? [\p{L}' ]{1,40})?\s*(?:\.{2,}|…)\s*$|^\s*(?:loading|please wait)\s*$/iu
  globalThis.fcPage = {
    // The page's own scripts know which boxes wait for a click. They are pointed out with an event of this name.
    hear(name) {
      globalThis.fcEar ??= (e) => acts.add(e.composedPath()[0])
      if (globalThis.fcHears) removeEventListener(globalThis.fcHears, globalThis.fcEar, true)
      addEventListener((globalThis.fcHears = name), globalThis.fcEar, true)
    },
    looks: (all) => { if (!all) return [...looks].slice(-400); globalThis.fcBuilt = new Map([...(globalThis.fcBuilt || []), ...all]) },
    read: (all, also) => { globalThis.fcAll = !!all; return { title: document.title, url: location.href, top: Math.round(scrollY), height: document.documentElement.scrollHeight, view: innerHeight, ...lines(null, also) } },
    // Which of these numbers belong to something that can be pulled to another place.
    pulled: (all) => all.filter((n) => { const e = byId.get(n)?.deref(); return !!e?.isConnected && (loose(e) || (e.tagName !== 'IMG' && !!up(e)?.closest('[draggable=true]'))) }),
    // Settled means that nothing on the page changed for a moment.
    settle: (quiet = 350, most = 4000) =>
      new Promise((done) => {
        const end = () => { clearTimeout(a); clearTimeout(b); o.disconnect(); done(true) }
        let a = setTimeout(end, quiet)
        const b = setTimeout(end, most), o = news(() => { clearTimeout(a); a = setTimeout(end, quiet) })
      }),
    // A page that its scripts still have to draw.
    thin: () => clean(document.body?.innerText).length < 300 && [...document.scripts].some((x) => x.src),
    // Whether anything on the page changes at all in this time.
    stirs: (most) => new Promise((done) => { const end = (yes) => { clearTimeout(a); o.disconnect(); done(yes) }, a = setTimeout(end, most, false), o = news(() => end(true)) }),
    // Something turns or shimmers where the content is going to stand. What does so for ever is no sign of anything.
    busy(enough, fresh) {
      const signs = (e) => `${e.getAttribute('class') || ''} ${e.id}`
      // A ring that turns around the words or the picture of a button from the beginning is only how that button is drawn. After a click it says that the button is at work.
      const frame = (e) => {
        const p = fresh && /spin/i.test(signs(e)) && e.closest('a[href],button:enabled,[role=button]'), says = p && clean(p.innerText)
        return p && !p.closest('[aria-busy=true],[aria-disabled=true]') && (says ? !/\p{L}ing(?!\p{L})|\bwait\b|\.{2}|…/iu.test(says) : [...p.querySelectorAll('svg,img')].some((x) => seen(x) && !x.contains(e) && !e.contains(x)))
      }
      const here = (e) => {
        if (idle.has(e) || e.closest(AD) || !seen(e)) return false
        if (frame(e)) return !idle.add(e)
        const r = e.getBoundingClientRect()
        return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && +getComputedStyle(e).opacity > 0.02
      }
      const all = [...document.querySelectorAll('[aria-busy=true],[role=progressbar]:not([aria-valuenow]),[class*="spin" i],[class*="skeleton" i],[class*="shimmer" i],[class*="load" i],[id*="spin" i],[id*="load" i]')].filter((e) => (e.matches('[aria-busy=true],[role=progressbar]') || /(?:^|[-_ ])(?:loading|loader|spinner|spin|skeleton|shimmer)(?![a-z])/i.test(signs(e))) && !/lazy|complete|done|finished|loaded/i.test(signs(e)) && here(e))
      // "Loading..." says it in words.
      const said = []
      for (let w = document.createTreeWalker(document.body || document.documentElement, 4), n; (n = w.nextNode()); ) if (n.data.length < 60 && WAITS.test(n.data) && here(n.parentElement)) said.push(n.parentElement)
      if (enough) [...all, ...said].forEach((e) => idle.add(e))
      return said.length ? 2 : all.length ? 1 : 0
    },
    // Where to click. Something lying on top of it is reported instead of being clicked by mistake.
    // any: also something greyed out, for the mouse that only stays over it.
    // twice: the page has drawn the part anew while it was brought into view.
    async at(n, any, twice) {
      const e = reached(n)
      if (!e) return { error: 'gone' }
      const say = about(e, kind(e) || 'part')
      if (!any && (e.disabled || e.getAttribute('aria-disabled') === 'true')) return { error: 'disabled', say }
      if (/^I?FRAME$/.test(e.tagName)) return { say, name: name(e), frame: elsewhere(e)?.href || '' }
      const big = (x) => seen(x) && [...x.getClientRects()].some((r) => r.width > 3 && r.height > 3)
      // What a person presses is the drawn box, the label or the frame around it when the part itself is only a dot.
      let spot = big(e) ? e : [...(e.labels || [])].find(big) || e
      // A box around other parts as well is not meant: its middle is one of them.
      for (let i = 0; seen(e) && !big(spot) && up(spot) && up(spot) !== document.body && within(up(spot)).length < 2 && i < 4; i++) spot = up(spot)
      const what = { say, code: e.getAttribute('onclick') || '', name: name(e), kind: kind(e), loose: loose(e), secret: secret(e), covered: '', link: e.closest('a')?.href || '', submit: e.type === 'submit' || (e.tagName === 'BUTTON' && !!e.form && e.type !== 'button') }
      // A link in a closed menu has no place on the screen.
      if (!big(spot)) return { ...what, hidden: true }
      const doc = e.ownerDocument, box = () => [...spot.getClientRects()].find((r) => r.width > 1 && r.height > 1) || spot.getBoundingClientRect()
      const label = (top) => !!e.labels && [...e.labels].some((l) => l.contains(top)), free = (top) => !top || spot.contains(top) || top.contains(e) || label(top)
      // What is in view and free stays where it is: a menu that opened under the mouse closes when the page moves away from it.
      const calm = () => { const c = middle(box()), top = hit(doc, c.x, c.y), o = outside(doc, c.x, c.y); return !!top && spot.contains(top) && inView(o) && (doc === document || under(o).x === top) }
      if (!calm()) {
        const from = box(), heard = new Promise((r) => worlds().forEach((x) => x.addEventListener('scroll', r, { capture: true, once: true })))
        spot.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        // On a busy computer the page hears late that it was scrolled, and only then such a list draws its rows. A click before that would be lost.
        const now = box()
        if (Math.abs(now.top - from.top) > 1 || Math.abs(now.left - from.left) > 1) await Promise.race([heard, wait(400)])
      }
      await wait(60)
      if (!e.isConnected && !twice) return globalThis.fcPage.at(n, any, true)
      const b = box()
      let x = b.left + b.width / 2, y = b.top + b.height / 2
      const top = hit(doc, x, y), mine = inside(e, kind(e))
      let over = free(top) ? null : top, press = false
      // Half of it can lie under a bar that stays on the screen. A part of its own in it is not meant either.
      const own = (t) => { for (let p = t; p && p !== e; p = up(p)) if (mine.includes(p)) return false; return true }
      if (over || !own(top)) for (const [i, j] of spots.slice(1)) {
        const h = b.left + b.width * i, v = b.top + b.height * j, t = hit(doc, h, v)
        if (t && free(t) && own(t)) { over = null; x = h; y = v; break }
      }
      // A bar of the page around a frame can lie over it as well. Where no other spot is free of it, the page itself presses the part.
      const clear = (h, v) => doc === document || under(outside(doc, h, v)).x === hit(doc, h, v)
      if (!over && !clear(x, y)) {
        const s = spots.map(([i, j]) => [b.left + b.width * i, b.top + b.height * j]).find(([h, v]) => ((t) => t && free(t) && own(t))(hit(doc, h, v)) && clear(h, v))
        if (s) [x, y] = s
        else press = true
      }
      if (over) {
        // Many fields and cards have a drawn layer of their own over them, such as a hint or a link over the whole card. That is no window in the way.
        let p = up(e)
        for (let i = 0; p && i < 4 && !p.contains(over); i++) p = up(p)
        const r = p?.contains(over) && p !== doc.body && p.getBoundingClientRect()
        press = !!r && r.width * r.height < Math.max(b.width * b.height * 8, 40000) && !layer(over, e)?.matches('dialog,[role=dialog],[role=alertdialog]')
        if (press) over = null
      }
      let way = [], leave = 0, beside = null, brief = false
      if (over) {
        const l = front(over, e), all = [...l.querySelectorAll('a,button,input,select,textarea,[role=button],[onclick],[tabindex],i,b,p,li,img,span,div,svg')].filter((x) => seen(x) && kind(x))
        // What somebody has filled in is not thrown away with its window.
        const full = all.some((x) => kind(x) === 'field' && (x.isContentEditable ? clean(x.innerText) : x.value))
        const outs = full ? [] : all.filter((x) => LEAVE.test(name(x))).sort((a, b) => (kind(b) === 'button') - (kind(a) === 'button')), words = (x) => [x, ...x.querySelectorAll('*')].some((y) => !aloud(y) && [...y.childNodes].some((c) => c.nodeType === 3 && /\p{L}{2}/u.test(c.data)))
        // "No thanks" and "Close the cart" say what they do. A cross that is only called "Close" can still stand beside a filter, away from the corner.
        const sure = outs.filter((x) => /\p{L}{2}/u.test(given(x)) && (words(x) || /\p{L}\s+\p{L}/u.test(given(x)) || corner(x, l) || !drops(x, l)))
        // A bare cross can just as well belong to something in the window, such as an article in the cart. In the corner of the window, and as the only one, it is meant for the window, unless something speaks against it.
        const takes = new Map(outs.filter((x) => !sure.includes(x)).map((x) => [x, drops(x, l)]).filter(([, t]) => t))
        const out = sure.length > 1 ? sure.find((x) => corner(x, l)) || sure[0] : sure[0] || outs.filter((x) => outs.length < 2 && corner(x, l) && !takes.has(x))[0]
        leave = out ? id(out) : 0
        brief = fades(l, all)
        way = all.slice(0, 8).map((x) => about(x, kind(x)) + (takes.has(x) ? ` (it stands beside "${cut(takes.get(x), 60)}" and may take that out)` : ''))
        // A menu, a list or the small cart of a shop often has no way out of its own. Then a person presses Escape, or clicks where nothing is. A window with a question waits for its answer, though.
        if (!out && !full && passing(l, all, takes.size)) {
          const u = used(), home = layer(e), typed = u && typing(u) && (u.isContentEditable ? u.innerText : u.value)
          beside = { keys: !home && !typed, ...spare(l, home) }
        }
      }
      ;({ x, y } = outside(doc, x, y))
      return { ...what, x, y, press, covered: over ? cut(clean(front(over, e).innerText || over.getAttribute('aria-label') || over.title || (over.tagName === 'IFRAME' && elsewhere(over)?.host) || over.tagName.toLowerCase()), 80) : '', way, leave, beside, fades: brief }
    },
    // A window that is hidden or minimised gets no mouse and no keys. So each one is watched for,
    // and done in the page itself when it did not arrive. A page can swallow the later signs of a click, so the first one counts.
    watch(...types) {
      const w = (globalThis.fcSeen = { [types[0]]: false })
      const hear = (e) => { if (e.isTrusted) w[types[0]] = true }
      for (const x of worlds()) for (const type of types) x.addEventListener(type, hear, { capture: true, once: true })
    },
    async arrived(type, ms = 400) {
      const w = globalThis.fcSeen
      if (!w) return true // Another page is here already, so it did arrive.
      for (const end = Date.now() + ms; !w[type] && Date.now() < end; ) await wait(20)
      return w[type]
    },
    // how: double, right, or over for a mouse that only stays there.
    press(n, how = '') {
      const e = reached(n)
      if (!e) return false
      const b = e.getBoundingClientRect(), right = how === 'right', at = { bubbles: true, cancelable: true, composed: true, view: window, button: right ? 2 : 0, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }
      const fire = (x, t, more) => x.dispatchEvent(new (t.startsWith('p') ? PointerEvent : MouseEvent)(t, { ...at, buttons: /down$/.test(t) ? (right ? 2 : 1) : 0, ...(t.startsWith('p') ? { pointerType: 'mouse', isPrimary: true } : {}), ...more }))
      if (how === 'over') {
        for (const t of ['pointerover', 'mouseover']) fire(e, t)
        // Each box around it hears of its own that the mouse came in.
        for (let p = e; p; p = up(p)) for (const t of ['pointerenter', 'mouseenter']) fire(p, t, { bubbles: false })
        for (const t of ['pointermove', 'mousemove']) fire(e, t)
        return true
      }
      e.focus?.({ preventScroll: true })
      for (let i = 1; i <= (how === 'double' ? 2 : 1); i++) {
        for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) fire(e, t, { detail: i })
        if (right) fire(e, 'contextmenu')
        else if (e.click) e.click()
        else fire(e, 'click', { detail: i })
      }
      if (how === 'double') fire(e, 'dblclick', { detail: 2 })
      return true
    },
    // The one part that carries these words, also where nothing waits for a click: a row, the cell of a table, a picture. What can be clicked is named as such.
    // near: of several, the one that stands closest to this part is meant, such as the entry of the same list.
    spot(words, near) {
      // The words right in a part, such as the name of a branch before the branches in it.
      const line = (e) => (e.firstElementChild ? clean([...e.childNodes].map((c) => (c.nodeType === 3 ? c.data : ' ')).join('')).toLowerCase() : '')
      const w = clean(words).toLowerCase(), whole = wordsOf(w), says = (e) => clean(e.tagName === 'IMG' ? e.alt || e.title : kind(e) ? name(e) : clean(e.textContent) || told(e, 'aria-label', 'title')).toLowerCase(), fits = (e) => whole.test(says(e)) || whole.test(line(e))
      const all = new Set(w ? every('*').filter((e) => (!SKIP.test(e.tagName) || e.tagName === 'CANVAS') && !/^(?:BODY|HTML|OPTION|OPTGROUP|TITLE)$/.test(e.tagName) && (e.tagName === 'IMG' || kind(e) || e.textContent.length < 2000) && fits(e) && seen(e)) : [])
      // The innermost one is meant, and not every box around it.
      for (const e of [...all]) for (let p = up(e); p; p = up(p)) all.delete(p)
      const lift = (e) => { for (let p = e, i = 0; p && i < 5; p = up(p), i++) if (kind(p)) return p.matches('a,button,label,[role=button],[role=link],[role=tab],[role=option],[role^=menuitem]') ? p : clean(p.textContent) === clean(e.textContent) ? p : e; return e }
      // Words that only a closed part of it holds are not on the page yet.
      const some = [], known = new Set()
      for (const e of all) if (e.tagName === 'IMG' || kind(e) || !clean(e.textContent) || whole.test(clean(e.innerText ?? e.textContent).toLowerCase())) { const x = lift(e); if (says(e) === w || says(x) === w || line(e) === w) known.add(x); if (!some.includes(x)) some.push(x) }
      const same = some.filter((e) => known.has(e))
      let left = same.length ? same : some
      const by = left.length > 1 && near && find(near)
      if (by) {
        const far = (e) => { let i = 0; for (let p = by; p && !holds(p, e); p = up(p)) i++; return i }, way = left.map(far), least = Math.min(...way), close = left.filter((e, i) => way[i] === least && e !== by)
        if (close.length === 1) left = close
      }
      // Equal ones are told apart by the heading under which they stand.
      const heads = left.length > 1 && new Set(left.map(says)).size < left.length ? every('h1,h2,h3,h4,h5,h6,legend,caption').filter(seen) : [], under = (e) => { const h = heads.findLast((h) => h.compareDocumentPosition(e) & 4); return h ? `, under "${cut(clean(h.innerText), 60)}"` : '' }
      return { n: left.length === 1 ? id(left[0]) : 0, exact: left.length === 1 && known.has(left[0]), all: left.slice(0, 15).map((e) => about(e, kind(e) || (e.tagName === 'IMG' ? 'picture' : 'part')) + under(e)) }
    },
    // The day that some words name in the calendar where this part stands: "13", "the 13th", "January 13". The figures of a month run from 1 to its end, and a few days of the months beside it can stand before and after them.
    // want: the request, which can tell what is meant. shown: this number is also the one of a part in the page text, such as the same day of a small calendar beside the big one. clash: nothing tells which of the two is meant.
    day(n, words, want = '', shown = false) {
      const f = find(n), card = f && cardOf(f), s = clean(words), figure = (t) => +(DAY.exec(clean(t).replace(MONTH, ' ').replace(/[.,]/g, ' ').trim())?.[0] || 0), many = (p) => p.querySelectorAll('*').length > 4000
      const days = (p) => {
        const out = [], go = (x) => { for (const c of drawnIn(x)) if (c.nodeType === 3) { const v = c.data.length < 30 ? figure(c.data) : 0; if (v) out.push({ e: x, v, of: month(clean(c.data)) }) } else if (c.nodeType === 1 && c !== f && !SKIP.test(c.tagName) && there(c)) go(c) }
        go(p)
        return out
      }
      let p = card && up(card), all = [], r = null, big = 0
      const at = (k) => middle(all[k].e.getBoundingClientRect()), run = (k) => { const l = []; for (; k < all.length && l.length < 31 && !(all[k].v === 1 && l.length > 27); k++) if (all[k].v === l.length + 1) l.push(k); return l }
      const size = (l) => { const q = l.map(at), [x, y] = ['x', 'y'].map((k) => [Math.min(...q.map((o) => o[k])), Math.max(...q.map((o) => o[k]))]), c = middle(card.getBoundingClientRect()), w = (x[1] - x[0]) / 6, h = (y[1] - y[0]) / 4; return (c.x > x[0] - w && c.x < x[1] + w && c.y > y[0] - h && c.y < y[1] + h ? 1e9 : 0) + (x[1] - x[0]) * (y[1] - y[0] + 1) }
      // The one in which the card stands is meant. For a card beside them it is the largest one.
      for (let q = p, i = 0; q && i < 14 && big < 1e9 && !many(q); q = up(q), i++) {
        const was = all
        all = days(q)
        // The numbers in front of the lines of a list stand below each other.
        const l = all.length < 28 ? null : all.flatMap((x, k) => (x.v === 1 ? [run(k)] : [])).filter((l) => l.length > 27 && new Set(l.slice(7, 14).map((k) => Math.round(at(k).x / 12))).size > 4).sort((a, b) => size(b) - size(a))[0], much = l ? size(l) : 0
        if (much > big) [p, r, big] = [q, l, much]
        else all = was
      }
      if (!r) return null
      // The month that it shows: from a date or a name on one of its days, or from a line near it that says nothing else. "Mar" over a column is a Tuesday.
      const title = () => {
        for (let q = all[r[14]].e, i = 0; q && q !== p && i < 4; q = up(q), i++) {
          const day = [...q.attributes].map((a) => /(?<!\d)(20\d\d)-(0[1-9]|1[0-2])-\d\d(?!\d)/.exec(a.value)).find(Boolean), said = month(told(q, 'aria-label', 'title'))
          if (day || said) return day ? new Date(+day[1], day[2] - 1, 15).toLocaleString('en-US', { month: 'long', year: 'numeric' }) : said
        }
        for (let q = p, from = null; q; from = q, q = up(q)) {
          const names = [...q.children].filter((x) => x !== from && !SKIP.test(x.tagName) && there(x) && !r.some((k) => holds(x, all[k].e)) && !many(x) && days(x).length < 28).flatMap((x) => linesOf(x)).filter((l) => l.length < 40 && month(l) && (YEAR.test(l) || /\p{L}{4}|ma[iy]/iu.test(l)) && !/[\p{L}\d]/u.test(l.replace(MONTH, ' ').replace(YEAR, ' ').replace(/ del? /g, ' ')))
          if (names.length) return new Set(names.map((l) => monthNo(month(l)))).size > 1 ? '' : month(names.find((l) => YEAR.test(l)) || names[0])
        }
        return all[r[0]].of
      }
      const pick = (d, of, sure) => {
        const now = title(), [a, b] = [of, now].map((m) => ({ m: m ? monthNo(m) : -1, y: +(YEAR.exec(m)?.[0] || 0) })), by = a.m < 0 || b.m < 0 ? 0 : a.y && b.y ? (a.y - b.y) * 12 + a.m - b.m : ((a.m - b.m + 18) % 12) - 6
        if (sure && !now) return { unsure: true }
        let e = null
        if (!by && d <= r.length) {
          // The number of a week can stand in the same line. The day stands below or above the ones of the other weeks.
          const beside = r[d + 6] ?? r[d - 8], same = []
          for (let k = d > 1 ? r[d - 2] + 1 : Math.max(0, r[0] - 8); k < (r[d] ?? all.length); k++) if (all[k].v === d) same.push(k)
          e = all[same.sort((x, y) => Math.abs(at(x).x - at(beside).x) - Math.abs(at(y).x - at(beside).x))[0]]?.e
        }
        if (by === 1) for (let k = r.at(-1) + 1, v = 1; k < all.length && !e; k++) if (all[k].v === v && v++ === d) e = all[k].e
        if (by === -1) for (let k = r[0] - 1, v = 0; k >= 0 && !e; k--) if (v ? all[k].v === v - 1 : all[k].v > 27) { v = all[k].v; if (v === d) e = all[k].e }
        if (!e) return { other: now }
        const own = [e, up(e), up(up(e))].find((x) => x && kind(x) && figure(x.innerText) === d)
        return { n: id(own || e), of: by ? of : now, own: !!own }
      }
      const num = /^(\[?)(\d+)\]?$/.exec(s)
      if (num) {
        const v = +num[2], bare = !num[1] && v > 0 && v < 32, said = bare && dayIn(want, v), part = shown ? find(v) : null, small = part && kind(part) && !r.some((k) => holds(part, all[k].e)) ? figure(part.innerText) : 0
        if (bare && (said || !shown)) return pick(v, said?.of || '')
        if (small && (!bare || dayIn(want, small))) {
          const [, side, of] = /^(before |after )?(.*)$/.exec(month(name(part)) || monthOf(part) || ''), m = monthNo(month(of)), y = +(YEAR.exec(of)?.[0] || 0), to = m < 0 ? null : new Date(y || 2027, m + (side ? (/^b/.test(side) ? -1 : 1) : 0), 15)
          const got = to && pick(small, to.toLocaleString('en-US', y ? { month: 'long', year: 'numeric' } : { month: 'long' }))
          return got?.n ? got : null
        }
        const got = bare && part && pick(v, '')
        return got?.n && !(got.own && holds(p, part)) ? { clash: about(part, kind(part) || 'part') } : null
      }
      const bare = s.replace(YEAR, ' '), d = +(OF_MONTH.exec(bare)?.[1] || 0)
      if (!d || /[^\s,.]/.test(bare.replace(OF_MONTH, ' ').replace(MONTH, ' ').replace(/(?<!\p{L})(?:the|day|of|on|to|den|der|am|tag|le|jour|el|al|de|d[ií]a|(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?)(?!\p{L})/giu, ' '))) return null
      return pick(d, month(s) || dayIn(want, d)?.of || '', !!month(s))
    },
    // The note that shows over a part after a moment, from the system or drawn by a style. It stands nowhere on the page.
    note(n) { for (let p = find(n), i = 0; p && i < 4; p = up(p), i++) { const s = clean(p.getAttribute('title') || [...p.children].find((c) => c.tagName === 'title')?.textContent || NOTES.map((a) => p.getAttribute('data-' + a)).find(Boolean)?.replace(/<[^>]*>/g, ' ')); if (s) return s === clean(p.innerText) ? '' : cut(s, 300) } return '' },
    // Whether pulling this is a check that is only meant for a person. Another card that stands beside it says nothing about it.
    // gate: the page as a whole looks like such a check. One of several things with words of their own, such as the cards of a board, is none for all that.
    riddle(n, gate) {
      const f = find(n), card = f && cardOf(f)
      if (gate && !(f && among(card))) return true
      for (let x = f, i = 0, one = true; x && x !== document.body && i < 5; x = up(x), i++) {
        const names = told(x, 'id', 'class'), says = `${told(x, 'aria-label', 'title')} ${x.textContent.length < 300 ? clean(x.textContent) : ''}`
        if (one ? RIDDLES.test(names) || RIDDLE.test(says) : PEOPLE.test(names + ' ' + says)) return true
        if (one && itself(x, card)) { if (worded(x.textContent)) break; one = false }
      }
      return false
    },
    // What is written on a part or at a place, for the question before something is pulled there. from: the part that is pulled.
    // words and near: see tells. entry: the words of a card at that place, which are about itself. drawn: a picture that a program draws, and whose change nobody can read. meant: it lies in the place that was named.
    signs(n, x, y, from) {
      const f = from ? find(from) : null, card = pulled(from, f), cards = (q) => itself(q, card), at = n ? null : under({ x, y }), own = card ? clean(card.innerText) : ''
      const out = { words: [], near: [], entry: [], drawn: false, meant: false }, add = (k, all) => { for (const w of all) if (worded(w) && w.length <= 300 && !out[k].includes(w)) out[k].push(w) }
      // What is pulled hangs over the place itself, or a copy of it does. Something small that lies over the page, such as a bin that has just come up, is looked at together with what it lies on.
      const copy = (q) => { for (let p = q; worded(own) && p && p.textContent.length < own.length * 3; p = up(p)) if (clean(p.innerText) === own) return true; return false }
      const size = (q) => { const r = q.getBoundingClientRect(); return r.width * r.height }, lies = (q) => { for (let p = q, i = 0; p && i < 4; p = up(p), i++) if (/^(?:fixed|absolute)$/.test(getComputedStyle(p).position)) return !!card && size(p) < 4 * size(card); return false }
      const tops = n ? [find(n)].filter(Boolean) : []
      if (!n) for (const q of at.x.getRootNode().elementsFromPoint(at.p.x, at.p.y)) {
        if (tops.some((o) => holds(q, o)) || (f && (holds(card, q) || copy(q)))) continue
        if (/^(?:BODY|HTML)$/.test(q.tagName) || (f && holds(q, f))) break
        tops.push(q)
        if (!lies(q)) break
      }
      // A chart that lies on a card goes along with it and is not what changes.
      const drawn = (e, on) => { const c = e.closest('canvas,svg,object,embed') || (on ? null : e.querySelector('canvas')), r = c?.getBoundingClientRect(); out.drawn ||= !!r && r.width > 100 && r.height > 100 }
      for (const e of tops) {
        out.meant ||= !!globalThis.fcPull?.meant?.some((b) => holds(b, e))
        if (e === f) {
          // What is pulled says by itself what that does, such as "Slide to pay". A handle without words, or one that only says "Slide", belongs to the box around it.
          // Of a card among others, only what it says about pulling counts.
          const mine = cards(card)
          for (let p = f, i = 0; p && p !== document.body && i < 5; p = up(p), i++) {
            const all = linesOf(p), s = all.join(' ')
            add(i ? 'near' : 'words', [i || all.length ? '' : name(p), p.getAttribute('aria-label') || '', p.title || '', ...all])
            const short = linesOf(p, (q) => !holds(q, f) && presses(q)).join(' ')
            if (short.length <= 60) add('words', [short])
            if ((mine && p === card) || (worded(s) && s.length > 15)) break
          }
          if (mine) { add('entry', [...out.words, ...out.near]); out.words = out.near = [] }
          drawn(e, mine)
          continue
        }
        let on = null
        for (let p = e, i = 0; !on && p && p !== document.body && i < 5 && !(card && holds(p, card)); p = up(p), i++) if (cards(p)) on = p
        drawn(e, on)
        if (on) add('entry', [clean(on.innerText), on.getAttribute('aria-label') || '', on.title || ''])
        const t = tells(on ? up(on) : e, card, !!n && !on)
        add('words', t.words)
        add('near', t.near)
      }
      return out
    },
    // Before something is pulled: the place where a hand takes hold of it, and where it stands now. how: 'more' for another look or another try, or 'on' when the mouse is on it by now, which lifts many a card a little, so only the place for the hand is looked for once more.
    async pulls(n, how) {
      const e = find(n), chain = []
      if (!e) return { error: 'gone' }
      // It may still be on its way back from under the mouse.
      const still = () => { const all = []; for (let x = e, i = 0; x && x !== document.body && i < 5; x = up(x), i++) all.push(pose(x), ...Object.values(away(x))); return all.join() }
      if (how !== 'on') for (let last = still(), i = 0; i < 10; i++) { await wait(50); const now = still(); if (now === last) break; last = now }
      // Many a row is only taken at its handle, and a card that the browser itself carries not at a link or a picture in it: that would go alone. A handle for the width moves nothing to another place.
      const shows = (x) => getComputedStyle(x).cursor, grabs = (x) => /^(?:grab|grabbing|move|all-scroll)$/.test(shows(x)), sizes = (x) => /-resize$/.test(shows(x)), own = e.closest('[draggable=true]'), row = e.closest('th,[role=columnheader]') || e.closest(LINE)
      const grips = own || grabs(e) || sizes(e) ? [] : [...(row || cardOf(e)).querySelectorAll('*')].slice(0, 400).filter((x) => seen(x) && !sizes(x) && (grabs(x) || /(?:^|[-_ ])(?:drag|grip|handle|reorder)(?![a-z])/i.test(told(x, 'class', 'aria-label', 'title', 'data-testid').replace(/\S*resiz\S*/gi, '')))).filter((x, _i, all) => !all.some((o) => o !== x && o.contains(x)))
      // Of a plain box nobody knows whether it is a line. One that holds several handles, or a card, is none.
      const handle = row || (grips.length === 1 && !worded(grips[0].innerText)) ? grips[0] : null
      let base = own || handle || e, r
      const doc = base.ownerDocument
      const alone = (x) => { for (let p = x; p; p = up(p)) { const d = p.getAttribute('draggable'); if (d === 'true' || (d !== 'false' && p.matches('a[href],img'))) return p } return null }
      const at = ([i, j]) => ({ x: r.left + r.width * i, y: r.top + r.height * j }), clear = (p) => { const x = hit(doc, p.x, p.y), c = x?.closest('button,input,select,textarea,[contenteditable]'); return !!x && holds(base, x) && alone(x) === own && (!c || c === base || !holds(base, c)) }
      const take = (x) => { base = x; r = x.getBoundingClientRect(); return spots.map(at).find(clear) }
      if (!inView(outside(doc, middle(base.getBoundingClientRect()).x, middle(base.getBoundingClientRect()).y))) base.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      const first = base
      let p = take(first)
      // Of a link or a picture on a card, the card beside it is meant, but never the list in which the card stands.
      for (let x = first, i = 0; !p && !own && !entry(x) && up(x) && up(x) !== document.body && i < 3 && up(x).getBoundingClientRect().height < innerHeight / 2; i++) p = take((x = up(x)))
      if (!p) { take(first); p = at(spots[0]) }
      const from = outside(doc, p.x, p.y), hand = { ...from, wide: innerWidth, high: innerHeight }
      if (how === 'on' && globalThis.fcPull) return Object.assign(fcPull, { from, start: null, over: null, on: true }), hand
      for (let x = base; x && x !== document.body && chain.length < 5; x = up(x)) chain.push(x)
      const line = chain.findIndex((x) => x.matches(LINE))
      // A map stays where it is, and only what is drawn in it moves.
      const b = base.getBoundingClientRect(), inner = [...base.querySelectorAll('*')].slice(0, 60).filter((x) => /absolute|relative/.test(getComputedStyle(x).position)).map((x) => { const i = x.getBoundingClientRect(); return { p: x, pose: pose(x), x: i.left - b.left, y: i.top - b.top } })
      // How far each box around it is scrolled, and the box in which it stands: whoever says no finds it there again.
      const card = cardOf(e), box = card.getBoundingClientRect(), rolled = [], last = how && globalThis.fcPull
      for (let x = up(card); x; x = up(x)) if (x.scrollTop || x.scrollLeft || /auto|scroll/.test(getComputedStyle(x).overflow)) rolled.push([x, x.scrollLeft, x.scrollTop])
      const w = (globalThis.fcPull = { n, base, inner, card, cards: last?.card === card ? last.cards : new WeakMap(), on: false, rolled, view: [scrollX, scrollY], top: outside(doc, box.left, box.top + box.height * 0.2).y, stood: stands(card), was: chain.map((x, i) => ({ p: x, on: up(x), kin: [...(up(x)?.children || [])], pose: line >= 0 && i > line ? null : sizes(x) ? '' : pose(x), ...away(x) })), start: null, over: null, from })
      for (const x of worlds()) {
        // Of words that are marked, only a copy of the text would be carried away. An earlier pull can have marked them.
        x.getSelection()?.removeAllRanges()
        for (const [type, k] of [['dragstart', 'start'], ['dragover', 'over']]) x.addEventListener(type, (ev) => { if (globalThis.fcPull === w) w[k] = ev }, true)
      }
      return hand
    },
    // Back to where it was taken from: a little over the middle of its old place, so that it comes to stand before what has moved up there meanwhile.
    home() {
      const w = globalThis.fcPull
      for (const [x, left, top] of w.rolled) if (x.isConnected) { x.scrollLeft = left; x.scrollTop = top }
      scrollTo({ left: w.view[0], top: w.view[1], behavior: 'instant' })
      return { x: w.from.x, y: Math.min(w.from.y, w.top) }
    },
    // The browser itself carries it from here on, and the page has nothing against that.
    lifted: () => !!globalThis.fcPull?.start && !fcPull.start.defaultPrevented,
    // Whether the place over which it hangs takes it. off: the next one is asked anew.
    takes(off) { const w = globalThis.fcPull, is = !!w?.over?.defaultPrevented; if (off && w) w.over = null; return is },
    // Whether it stands somewhere else by now, and where it kept its box and its turn: how far it went. Something that is still on its way back has not moved. 'anew': the page drew it once more in the same place, and only its text can tell.
    async moved(words) {
      const w = globalThis.fcPull
      if (!w) return true
      w.on = false
      const place = () => w.was.map(({ p }) => (p.isConnected ? Object.values(away(p)).map(Math.round) : '')).join(), far = (a, b) => Math.abs(a.x - b.x) > 3 || Math.abs(a.y - b.y) > 3
      for (let last = '', i = 0; i < 12; i++) { const at = place(); if (at === last) break; last = at; await wait(100) }
      const left = w.was.filter(({ p }) => p.isConnected)
      const went = (o) => {
        if (up(o.p) !== o.on) return true
        // Its turn among those that stood beside it before. A line that came up there since then does not count, and neither does it when that line pushed everything down.
        const old = new Set(o.kin), now = [...o.on.children], still = new Set(now), turn = (all) => all.filter((x) => old.has(x) && still.has(x)).indexOf(o.p)
        return turn(now) !== turn(o.kin)
      }
      if (left.some(went)) return true
      const o = left.find((x) => x.pose !== null && far(away(x.p), x) && pose(x.p) !== x.pose), at = o && away(o.p)
      if (o) return { x: at.x - o.x, y: at.y - o.y }
      const m = w.base.isConnected && w.inner.find((i) => i.p.isConnected && pose(i.p) !== i.pose), i = m && m.p.getBoundingClientRect(), b = m && w.base.getBoundingClientRect(), to = m && { x: i.left - b.left, y: i.top - b.top }
      if (m && far(to, m)) return { x: to.x - m.x, y: to.y - m.y }
      if (left.length === w.was.length) return false
      const n = words && fcPage.spot(words).n, now = n && stands(cardOf(find(n)))
      return now && (far(now, w.stood) || Math.abs(now.left - w.stood.left) > 3) ? { x: now.left - w.stood.left, y: now.top - w.stood.top } : 'anew'
    },
    // The name of the box in which a part stands now, if that is another one than the place that was meant, such as the next column of a board. Two boxes of the same kind have their names at the same spot.
    lodged(n, on, words, place) {
      const got = (k, s) => { const x = find(k); if (x?.isConnected) return x; const c = s ? fcPage.spot(s) : null; return c?.n ? find(c.n) : null }, p = got(n, words), e = got(on, place)
      if (!p || !e) return ''
      const own = clean(p.innerText), card = cardOf(p), aim = globalThis.fcPull?.aim, fits = (s) => (s && s.length < 80 && s !== own && !own.includes(s) && s !== clean(e.innerText) ? s : '')
      // Lists that stand below each other, each one under its name and without a box around both.
      if (aim?.isConnected) {
        if (holds(aim, p)) return ''
        const other = [...up(aim).children].find((x) => twins(x, aim) && holds(x, p)), over = other?.previousElementSibling
        if (over && !twins(over, other)) return fits(clean(over.innerText))
      }
      for (let g = e, way = []; g && g !== document.body && up(g); way.unshift([...up(g).children].indexOf(g)), g = up(g)) {
        if (holds(g, p)) return ''
        const other = [...up(g).children].find((x) => twins(x, g) && holds(x, p))
        // Its own line went along with it and is no box in which it stands.
        if (!other || holds(card, other)) continue
        let name = other
        for (const i of way) name = name?.children[i]
        // Where the place was a card, another card stands at the same spot. Then the box is called by its first line.
        if (!name || itself(name, card)) name = other
        return name !== other && (holds(name, p) || holds(p, name)) ? '' : fits(clean(name !== other ? name.innerText : other.innerText.split('\n').find((l) => clean(l))))
      }
      return ''
    },
    // Where to let go: over a part. Of a part that is only the name of a place, such as the heading of a column, the list below it is meant, and the box around both.
    // go: brings it into view, which must not happen before something is taken hold of.
    lands(n, from, go) {
      const e = find(n), f = find(from), w = globalThis.fcPull
      if (!e) return { error: 'gone' }
      // What was found out about the place before it was pulled. Later on it may hang somewhere else.
      const known = w?.known?.n === n && w.known.all.every((x) => !x || x.isConnected) ? w.known : null
      const card = pulled(from, f), own = clean(e.innerText), says = (x) => /[\p{L}\d]/u.test(x.innerText || ''), box = (x) => x.getBoundingClientRect(), kin = (x) => [...(up(x)?.children || [])].filter((o) => twins(o, x))
      const free = (x, wide = 30) => { const r = box(x); return seen(x) && r.width > wide && r.height > Math.min(wide, 20) && !(f && holds(x, f)) }, cards = (x) => [...x.querySelectorAll('*')].slice(0, 300).some((c) => itself(c, card)), way = []
      for (let p = e; p && p !== document.body && way.length < 5 && !(f && p !== e && holds(p, f)); p = up(p)) way.push(p)
      // Whoever names a card, or something on it, means this spot and not the column in which it stands.
      const mine = way.some((p) => itself(p, card)), rows = [], stacked = (a, b) => [[box(a).left, box(b).left], [box(a).right, box(b).right]].every(([x, y]) => Math.abs(x - y) < 5), head = /^(?:H[1-6]|LEGEND|CAPTION|DT|TH|HEADER|SUMMARY)$/.test(e.tagName) || e.getAttribute('role') === 'heading'
      // The boxes around the card, up to the one that stands beside that of the place.
      for (let b = card; b && !holds(b, e); b = up(b)) rows.push(b)
      // A column under its name: the first of the boxes around it that begins with these words and stands beside others of its kind. One with nothing but its name is still empty. Names can also stand between the lists, without a box around both.
      const begins = (p) => { const s = clean(p.innerText); return !!own && own.length < 80 && (s !== own || kin(p).some((x) => rows.indexOf(x) > 0)) && (s.startsWith(own) || s.replace(/^[^\p{L}]+/u, '').startsWith(own)) }
      const col = known ? known.all[0] : mine ? null : way.find((p, i) => i > 0 && paired(p) && begins(p)), flat = !mine && paired(e) && [e, ...kin(e)].every((x) => x.nextElementSibling && !twins(x.nextElementSibling, x))
      let [, list, across] = known?.all || [], under = null, along = !!known?.along, around = col || null
      // In the column from which the card comes, its list stands at the same spot.
      const home = !known && col && card && kin(col).find((x) => x !== card && holds(x, card))
      if (home) {
        const steps = []
        for (let p = up(card); p && p !== home; p = up(p)) steps.unshift([...up(p).children].indexOf(p))
        let x = col
        for (const i of steps) x = x?.children[i]
        if (x && x !== col && free(x) && !holds(x, e)) { list = x; along = stacked(x, up(card)) }
      }
      const names = [e, ...kin(e).filter((x) => Math.abs(box(x).top - box(e).top) < 5)], same = list, m = (x) => middle(box(x)).x, above = (o, x) => Math.min(Math.abs(box(x).left - box(o).left), Math.abs(m(x) - m(o))) < 20, most = (all) => all.length > names.length * 0.6
      // Names in a row of their own, as over a table: the list is what stands straight below. Of several rows it is not the first one, when the card stands in another.
      if (!list && !mine && names.length > 1) for (let x = hit(e.ownerDocument, middle(box(e)).x, box(e).bottom + 30); x && !under && !holds(x, e); x = up(x)) if (free(x) && (cards(x) || kin(x).some(cards))) under = x
      for (let x = under; x && !holds(x, e); x = up(x)) if (kin(x).some((o) => rows.includes(o) && stacked(o, x))) under = null
      if (!list && (head || flat || col) && under) list = under
      // A row of buttons over a calendar names nothing below it. Real names have a box of their own there, at least most of them.
      else if (under && !most(names.filter((o) => [under, ...kin(under)].some((x) => above(o, x))))) under = null
      // Names over a grid with several rows, such as the days over the hours or over the people: it stays in its own row and goes to the spot there that lies under the name. That is found out before it is pulled.
      const cell = () => {
        const out = (q) => itself(q, card), words = (x) => linesOf(x, out).join(' '), named = (x) => { const t = words(x); return /[\p{L}\d]/u.test(t) && ![...(up(x)?.children || [])].some((o) => o !== x && words(o) === t) }
        // Where each row has such names itself, as the weeks of a month have, the name is the place.
        const top = rows.at(-1), inside = (q) => { for (let p = q; p !== top; p = up(p)) if (out(p)) return true; return out(top) }
        if (!top || [top, ...top.querySelectorAll(e.tagName)].slice(0, 500).some((q) => akin(q, e) && above(e, q) && !inside(q) && named(q))) return null
        for (const b of rows) {
          // Each of the names has a cell of its own below it, which is narrow where a plan shows all the days of a month. Tabs or folders only stand somewhere above, and what lies there are cards or columns with a name.
          const h = box(b), all = [b, ...(up(b)?.children || [])].filter((x) => { const r = box(x); return x === b || (free(x, 11) && !holds(x, e) && !out(x) && Math.min(r.bottom, h.bottom) - Math.max(r.top, h.top) > Math.min(r.height, h.height) / 2) })
          if (most(names.filter((o) => all.some((x) => above(o, x))))) { const x = all.find((x) => x !== b && above(e, x)); return x && !named(x) ? x : null }
          // Or the row is one long strip on which the place is the time, as in a plan with a line for each person.
          if (b !== card && box(b).left <= m(e) && box(b).right >= m(e)) return rows.slice(0, rows.indexOf(b)).some((x) => getComputedStyle(x).position === 'absolute') && h.height < box(card).height * 4 && most(names.filter((o) => h.left <= m(o) && h.right >= m(o))) && rows.slice(rows.indexOf(b)).some((x) => kin(x).some((o) => stacked(o, x))) ? b : null
        }
        return null
      }
      if (!known && !mine && !col && names.length > 1) across = cell()
      if (w && !known) w.known = { n, all: [col, same, across], along }
      if (across) list = across
      for (const p of way) {
        const after = [], last = p === (col || (flat ? e : null))
        // What stands beside it and is of the same kind is another place, except in a column whose name and list are both plain boxes.
        for (let x = p.nextElementSibling; !list && x && (!twins(x, p) || (col && !last)); x = x.nextElementSibling) if (free(x)) after.push(x)
        // Without a name, only an empty box is taken for the place that the words are about.
        if (!list) list = (head || flat || col ? after.find((x) => cards(x) || (!says(x) && !twins(x, p))) || after.find((x) => !twins(x, p)) : after.slice(0, 1).find((x) => !says(x))) || null
        if (last) break
        if ((head || flat) && up(p) && up(p) !== document.body && free(up(p)) && clean(up(p).innerText) !== own) around ||= up(p)
      }
      const name = head || flat || !!across || !!(col && list)
      // The part of a box that can be seen. The window shows no more of it, and neither does a column that scrolls by itself.
      const part = (x) => {
        const v = x.ownerDocument.defaultView, r = box(x), s = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, v.innerWidth), bottom: Math.min(r.bottom, v.innerHeight) }
        for (let q = x, p = up(x); p && p !== x.ownerDocument.body && getComputedStyle(q).position !== 'fixed'; q = p, p = up(p)) if (/auto|scroll|hidden|clip|overlay/.test(getComputedStyle(p).overflow)) { const k = box(p); s.left = Math.max(s.left, k.left); s.top = Math.max(s.top, k.top); s.right = Math.min(s.right, k.right); s.bottom = Math.min(s.bottom, k.bottom) }
        return s.right - s.left > 4 && s.bottom - s.top > 4 ? s : null
      }
      // Of a list the spot under its name is taken, and of a branch with more branches in it its own line.
      const place = (x) => {
        const r = part(x) || box(x), m = middle(box(e)).x, [low, high] = [outside(x.ownerDocument, r.left + 4, r.top + 4), outside(x.ownerDocument, r.right - 4, r.bottom - 4)], keep = (k) => Math.min(Math.max(w.from[k], low[k]), high[k])
        if (x === across && w) return { x: outside(x.ownerDocument, Math.min(Math.max(m, r.left + 4), r.right - 4), r.top).x, y: keep('y') }
        // From one line to the next it goes straight up or down.
        if (x === list && along && w) return { x: keep('x'), y: (low.y + high.y) / 2 }
        const sub = x === e && x.matches('li,[role=treeitem]') && [...x.querySelectorAll('li,[role=treeitem]')].find(seen), end = sub && box(sub).top > r.top + 8 ? Math.min(r.bottom, box(sub).top) : r.bottom
        return outside(x.ownerDocument, (x === list || x === under) && m > r.left && m < r.right ? m : (r.left + r.right) / 2, (r.top + end) / 2)
      }
      const shown = (x) => !!part(x) && inView(place(x)), all = [...new Set((name ? [list, around, e] : [e, list, under]).filter(Boolean))]
      if (go && !shown(e)) e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
      if (go && !shown(all[0])) all[0].scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      if (w) Object.assign(w, { aim: name ? list : null, meant: [e, list, around].filter(Boolean) })
      const ends = (go ? all.filter(shown) : all).map(place), entry = mine && way.find((p) => itself(p, card)), b = entry && part(entry)
      // Many a list only makes room once the mouse is past the middle of an entry, seen from where it comes.
      if (b && w) {
        const at = (i, j) => outside(entry.ownerDocument, b.left + (b.right - b.left) * i, b.top + (b.bottom - b.top) * j), m = at(0.5, 0.5), { x, y } = w.from
        ends.push(Math.abs(m.y - y) >= Math.abs(m.x - x) ? at(0.5, m.y > y ? 0.85 : 0.15) : at(m.x > x ? 0.85 : 0.15, 0.5))
      }
      return { all: ends }
    },
    // The same without a mouse, for a window that nobody sees: first with the means of the browser, and where the page does not use them, step by step as a mouse goes. grab tells which of the two it is, and bring whether the place takes it.
    async grab() {
      const w = globalThis.fcPull, src = under(w.from).x.closest('[draggable=true]')
      w.at = w.from
      mice('down', w.at, true)
      await wait(250)
      w.data = new DataTransfer()
      const ev = new DragEvent('dragstart', { bubbles: true, cancelable: true, composed: true, view: window, clientX: w.at.x, clientY: w.at.y, dataTransfer: w.data })
      w.src = src?.dispatchEvent(ev) ? src : null
      return w.src ? 'drag' : 'mouse'
    },
    async bring(to) {
      const w = globalThis.fcPull, from = w.at, more = { dataTransfer: w.data }
      w.at = to
      if (w.src) {
        sends('dragenter', to, more)
        await wait(30)
        // The place says that it takes it by stopping what the browser would do.
        const no = sends('dragover', to, more)
        await wait(30)
        sends(no ? 'dragleave' : 'dragover', to, more)
        return !no
      }
      for (let k = 1; k <= 14; k++) { mice('move', { x: from.x + ((to.x - from.x) * k) / 14, y: from.y + ((to.y - from.y) * k) / 14 }, true); await wait(16) }
      mice('move', to, true)
      await wait(120)
      return true
    },
    async release(drop) {
      const w = globalThis.fcPull, more = { dataTransfer: w.data }
      if (!w.src) { if (!drop) await fcPage.bring(fcPage.home()); return void mice('up', w.at, false) }
      if (drop) sends('drop', w.at, more)
      w.src.dispatchEvent(new DragEvent('dragend', { bubbles: true, composed: true, view: window, clientX: w.at.x, clientY: w.at.y, ...more }))
    },
    key(key) {
      const e = used() || document.body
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
      if (e.readOnly && !e.disabled) return { error: 'fixed', say: about(e, 'field') }
      if (e.disabled) return { error: 'disabled', say: about(e, 'field') }
      heard = taken = swift = 0
      stood = new WeakSet(every('input,textarea,[contenteditable=true],[contenteditable=""]').filter((x) => typing(x) && seen(x)))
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
        const whole = wordsOf(w)
        const fits = (f) => { const all = w ? group.filter((x) => f(name(x).toLowerCase())) : []; return all.includes(e) ? e : all.length > 1 ? 'several' : all[0] }
        const hit = fits((x) => x === w) || fits((x) => whole.test(x)) || fits((x) => x.includes(w)) || (group.length === 1 || !w || /^(?:on|yes|true|1|x|checked)$/.test(w) ? e : null)
        if (!hit || hit === 'several') return { error: 'no such choice', choices: group.map(name) }
        const on = hit.checked ?? hit.getAttribute('aria-checked') === 'true'
        // Without a word a box is switched over, as a click would do.
        const off = /^(?:off|no|false|0|unchecked|none)$/.test(w) || (!w && on && hit.type !== 'radio')
        return { press: on === off ? id(hit) : 0, chosen: name(hit) + (off ? ' (off)' : ' (on)') }
      }
      if (!e?.options) return { error: e ? 'no list' : 'gone' }
      const all = [...e.options], one = (w) => { const o = all.find((x) => clean(x.text).toLowerCase() === w || x.value.toLowerCase() === w) || all.filter((x) => clean(x.text).toLowerCase().includes(w)); return Array.isArray(o) ? (o.length === 1 ? o[0] : null) : o }
      const tell = () => ['input', 'change'].forEach((x) => e.dispatchEvent(new Event(x, { bubbles: true })))
      // In a list that takes several, all of them can be given at once. Then the others are left out.
      const parts = e.multiple && !one(w) ? w.split(/\s*(?:[,;|]|\b(?:and|und)\b)\s*/).filter(Boolean).map(one) : []
      if (parts.length > 1 && parts.every((x) => x && !/greyed out/.test(option(x)))) {
        for (const x of all) x.selected = parts.includes(x)
        tell()
        return { chosen: chosen(e).replaceAll(', ', '", "') }
      }
      const hit = one(w)
      if (!hit) return { error: 'no such choice', choices: all.slice(0, 40).map(option) }
      if (/greyed out/.test(option(hit))) return { error: 'greyed', say: clean(hit.text), choices: all.filter((x) => x.value && !/greyed out/.test(option(x))).slice(0, 40).map((x) => clean(x.text)) }
      hit.selected = true
      tell()
      return { chosen: clean(hit.text), now: e.selectedOptions.length > 1 ? chosen(e) : '' }
    },
    // The words that stand on the page before a list opens. What is new afterwards belongs to the list.
    mark: () => { globalThis.fcOld = new WeakSet(every('body *').filter((e) => !e.firstElementChild && seen(e))); return true },
    // Whether a part stands in a window that Escape would close.
    boxed: (n) => !!find(n)?.closest('dialog,[role=dialog],[role=alertdialog]'),
    // What an open list offers, and the one that was asked for. Many mark the entry that Enter would take as selected, so only the field itself says what was chosen.
    // How to close a list that lies over the part that opened it: { x, y } a place on the empty sheet below the list, or { keys } if the keys go to the list.
    aside(n) {
      const e = find(n), r = e?.getBoundingClientRect()
      if (!r?.width) return null
      const all = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2), own = all.findIndex((x) => x.contains(e) || e.contains(x))
      const sheet = all.slice(0, Math.max(own, 0)).find((x) => { const b = x.getBoundingClientRect(); return !clean(x.innerText) && b.width >= innerWidth * 0.9 && b.height >= innerHeight * 0.9 })
      const [x, y] = [[4, 4], [innerWidth - 20, 4], [4, innerHeight - 20], [innerWidth - 20, innerHeight - 20]].find(([x, y]) => sheet && document.elementFromPoint(x, y) === sheet) || []
      return x ? { x: Math.round(x), y: Math.round(y) } : { keys: !!layer(used(), e) }
    },
    // What a list or its field shows right now.
    holds(n) { const e = find(n), f = e && (filled(e) ? e : inner(e)); return !e || (f && secret(f)) ? '' : clean(f ? (f.isContentEditable ? f.innerText : f.value) : spelled(e)) },
    // was: what the list or its field showed before anything was typed there. Many lists mark the entry that Enter would take in the same way as the chosen one, so only these words tell.
    offers(n, want, first, was = '') {
      const e = find(n)
      if (!e) return { error: 'gone' }
      const at = [e, inner(e)].filter(Boolean).flatMap((x) => ['aria-controls', 'aria-owns'].flatMap((a) => (x.getAttribute(a) || '').split(/\s+/))).filter(Boolean).map((k) => e.getRootNode().getElementById?.(k)).find((x) => x && seen(x))
      const shows = (x) => { const r = x.getBoundingClientRect(); if (!seen(x) || !r.width) return false; for (let p = up(x), i = 0; p && i < 4; p = up(p), i++) { const q = p.getBoundingClientRect(); if ((q.height < 3 || q.width < 3) && getComputedStyle(p).overflow !== 'visible') return false } return true }
      const plain = (x) => clean(x.innerText || x.textContent)
      let all = every('[role=option],[role=menuitemradio],[role=menuitem],[role=treeitem]', at || document).filter((x) => !e.contains(x) && shows(x))
      // Without such marks, a list is what was not there before.
      const bare = !all.length && globalThis.fcOld
      if (bare) all = every('body *').filter((x) => !x.firstElementChild && !globalThis.fcOld.has(x) && !SKIP.test(x.tagName) && plain(x).length > 0 && plain(x).length < 80 && shows(x))
      const rows = all.map((x) => ({ x, t: clean(bare ? plain(x) : name(x) || plain(x)) })).filter((r) => r.t), w = clean(want).toLowerCase()
      const whole = wordsOf(w)
      const one = (f) => { const l = w ? rows.filter((r) => f(r.t.toLowerCase())) : []; return l.length === 1 ? l[0] : null }
      const same = w && rows.find((r) => r.t.toLowerCase() === w), got = same || one((t) => t.startsWith(w)) || one((t) => whole.test(t)) || one((t) => t.includes(w)) || (first && w && !this.whom(n) && !rows.some((r) => r.t.includes('@')) && (rows.find((r) => r.t.toLowerCase().startsWith(w)) || rows.find((r) => whole.test(r.t.toLowerCase()))))
      // What the closed list showed, such as "Size M" or "Blue room", tells which entry is the chosen one. A mark alone can be the light that moves with the arrow keys.
      const shut = clean(was).toLowerCase(), held = (x) => { x = x.toLowerCase(); return !!shut && !/^(?:choose|select|pick|please)\b/.test(shut) && (x === shut || wordsOf(x).test(shut) || (x.startsWith(shut) && !/[\p{L}\p{N}]/u.test(x[shut.length]))) }
      const kept = !!got && held(got.t) && rows.every((r) => r === got || !held(r.t) || got.t.toLowerCase().includes(r.t.toLowerCase()))
      // now: what a list that takes no typing shows as chosen while it is closed.
      const now = kind(e) === 'choice' && ![e, inner(e)].some((x) => x && filled(x)) ? clean(spelled(e)) : ''
      // shut: the list says that it is closed, also while it still fades away.
      return { now, shut: [e, inner(e)].some((x) => x?.getAttribute('aria-expanded') === 'false'), n: got ? id(got.x) : 0, name: got?.t || '', acts: kind(e) === 'button', off: got ? got.x.getAttribute('aria-disabled') === 'true' : false, on: !!got && (got.x.getAttribute('aria-checked') === 'true' || (got.x.getAttribute('aria-selected') === 'true' && (!!got.x.closest('[aria-multiselectable=true]') || kept))), all: rows.map((r) => r.t).slice(0, 40), fits: w ? rows.filter((r) => r.t.toLowerCase().includes(w)).length : 0, open: e.getAttribute('aria-expanded') === 'true' || inner(e)?.getAttribute('aria-expanded') === 'true' || !!at }
    },
    // A field for people or an account. Which one of several is meant there, only the person can say.
    whom(n) {
      const e = find(n), said = e ? [name(e), e.name, e.id, e.type, e.autocomplete].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ') : ''
      return /\b(?:recipients?|cc|bcc|attendees?|guests?|invit\w*|people|persons?|members?|assign\w*|shar\w*|contacts?|users?|friends?|accounts?|payees?|beneficiar\w*|e-?mails?|empfänger|konto|destinataires?|compte|destinatarios?|cuenta)\b/i.test(said) || /^\(?(?:send|invite|share|transfer|pay|assign|senden|teilen|überweisen|envoyer|partager|enviar|compartir)\b/i.test(this.sender(n)?.name || '')
    },
    // The words that stand beside a field, within the frame that only belongs to it.
    beside(n) {
      const e = find(n)
      let box = null
      for (let p = e && up(e), i = 0; p && p !== document.body && p.tagName !== 'FORM' && i < 5; p = up(p), i++) { if ([...p.querySelectorAll('input,select,textarea,[contenteditable=true]')].some((x) => x !== e && !x.contains(e) && kind(x) && seen(x))) break; box = p }
      return box ? [...box.querySelectorAll('*')].filter((x) => x !== e && !x.firstElementChild && !x.closest('[role=listbox],[role=option],[role=menu],datalist,label') && seen(x)).map((x) => cut(clean(x.innerText), 120)).filter((t) => /[\p{L}\p{N}]/u.test(t)).slice(0, 60) : []
    },
    // How many entries the field suggests right now. Some sites move on to a field of their own as soon as somebody types.
    hints(n) {
      const e = used(), f = e && typing(e) && !secret(e) ? e : find(n), o = f && (globalThis.fcOld = null, this.offers(id(f), ''))
      return o?.open ? o.all.length : 0
    },
    // What hangs right below a field or above it as its suggestions, line by line. None of that is an answer to words that were sent, also where it comes late.
    tips(n) {
      const e = [find(n), used()].find((x) => x && typing(x) && seen(x)), wrap = e?.closest('[role=combobox]')
      const at = [e, wrap].filter(Boolean).flatMap((x) => told(x, 'aria-controls', 'aria-owns').split(/\s+/)).filter(Boolean).map((k) => e.getRootNode().getElementById?.(k)).find((x) => x && seen(x) && !x.contains(e))
      let box = null
      for (let p = e && (at || every('[role=option]').find(seen)); p && p !== document.body && !p.contains(e); p = up(p)) if (/absolute|fixed/.test(getComputedStyle(p).position) || p.matches('[popover]')) box = p
      if (!box) return []
      const a = e.getBoundingClientRect(), b = box.getBoundingClientRect()
      // What fills most of the window is no list of suggestions, unless the field says so.
      return b.left < a.right && b.right > a.left && Math.max(b.top - a.bottom, a.top - b.bottom) < 60 && (at || b.width * b.height < innerWidth * innerHeight * 0.5) ? lines(box).lines : []
    },
    took: (n) => taken === +n,
    swift: (n) => swift === +n,
    // Listens to what the page writes in the moment after the next press of Enter. A slogan that goes round hardly ever comes just then.
    sense() {
      const w = (globalThis.fcSense = { key: 0, said: [] }), hear = (e) => { if (e.key === 'Enter') w.key ||= performance.now() }
      const o = new MutationObserver((all) => {
        if (!w.key) return
        if (performance.now() - w.key > 250) return stop()
        for (const m of all) w.said.push(letters(m.type === 'characterData' ? m.target.data : [...m.addedNodes].map((x) => x.textContent).join(' ')).slice(0, 4000))
      }), stop = () => { o.disconnect(); removeEventListener('keydown', hear, true) }
      addEventListener('keydown', hear, true)
      o.observe(document, { subtree: true, childList: true, characterData: true })
      setTimeout(stop, 5000)
    },
    sensed(line) { const s = letters(line); return !!s && !!globalThis.fcSense?.said.some((x) => x.includes(s) || (x.length > 3 && s.includes(x))) },
    landed: (n) => heard === +n,
    // Whether the page has put another field in the place of the one that was typed into.
    anew(n) { const e = find(n); return !!e && !stood.has(e) },
    // The field that a site brought up in place of the one where somebody began to type. One that stood there before is only the next one in the row.
    instead(n) { const e = used(), f = find(n); return e && f && e !== f && typing(e) && !stood.has(e) && !secret(e) && !f.contains(e) && !e.contains(f) ? id(e) : 0 },
    blur() { used()?.blur?.() },
    // The field in which the cursor stands. One for a password is the person's alone.
    caret() { const e = used(); return e && kind(e) === 'field' && typing(e) && seen(e) && !secret(e) ? id(e) : 0 },
    // Whether the keys go to another part than this field by now, and not to a field that the page put in its place.
    strays(n) { const e = used() || document.body, f = find(n); return !!f && e !== f && !typing(e) && (e === document.body || !(e.contains(f) || f.contains(e))) },
    // Back into the field, behind what was typed.
    back(n) { const e = find(n); e?.focus(); if (e?.isContentEditable) { getSelection().selectAllChildren(e); getSelection().collapseToEnd() } else try { e.setSelectionRange(e.value.length, e.value.length) } catch {} },
    // A field that suggests words while somebody types. sure: only what says so itself, no guess from its name.
    suggests(n, sure) {
      const e = find(n)
      return !!e && (e.getAttribute('role') === 'combobox' || /list|both/.test(e.getAttribute('aria-autocomplete')) || !!e.getAttribute('aria-controls') || !!e.getAttribute('aria-owns') || !!e.closest('[role=combobox]') || !!e.list || (!sure && /search|suche|buscar|recherche|cerca|where|from|to|city|address|name/i.test(e.type + ' ' + name(e))))
    },
    // The field in which this site searches, or what brings it up: a sign with a glass, else the menu, where a narrow window has it. tried: what was clicked for that already.
    // own: the field itself says so, not only the button beside it.
    searcher(tried = []) {
      const FIND = 'search|find|look ?up|suche\\w*|finden|buscar|busca|recherche\\w*|chercher|cerca|zoek\\w*', is = (more) => new RegExp(`\\b(?:${FIND}${more})\\b`, 'i'), word = is('|keywords?|query'), plain = is('')
      const said = (e) => [name(e), e.placeholder, e.getAttribute('aria-label'), e.title, e.name, e.id, e.getAttribute('data-testid')].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ')
      const own = (e) => e.type === 'search' || e.getAttribute('role') === 'searchbox' || !!e.closest('[role=search],search') || plain.test(said(e)) || /^(?:q|query|kw|search\w*)$/i.test(e.name || '')
      const all = every('input,textarea,[contenteditable=true],[role=searchbox],[role=combobox]').filter((e) => seen(e) && kind(e) === 'field' && !secret(e) && !e.disabled && !e.readOnly && /^(?:|text|search|textarea|url)$/.test(e.tagName === 'INPUT' ? e.type : '') && ((e.tagName !== 'TEXTAREA' && !e.isContentEditable) || own(e)))
      // A sign with a glass right beside a field says it as well, whatever the field is called. A button that finds a picture for a message does not.
      const glass1 = (x) => new RegExp(`^\\(?(?:${FIND})\\b.{0,30}$`, 'i').test(name(x)) && !/\b(?:gifs?|emojis?|stickers?|photos?|pictures?|images?|files?|friends?|stores?|shops?|us)\b/i.test(name(x))
      const glassy = (e) => { for (let p = up(e), i = 0; p && i < 4; p = up(p), i++) { const near = [...p.querySelectorAll('button,a,[role=button],input[type=submit],input[type=image],svg,i,span')].filter((x) => seen(x) && /^(?:button|link)$/.test(kind(x))); if (near.length) return near.length < 5 && near.some(glass1) } return false }
      // A form that also wants a mail address or a longer text is a message to somebody.
      const letter = (e) => !!e.form && [...e.form.elements].some((x) => x !== e && (x.tagName === 'TEXTAREA' || /^(?:email|tel|password)$/.test(x.type)) && seen(x))
      const other = (e) => (new RegExp(`^\\W*(?:${FIND})\\b`, 'i').test(said(e)) ? 0 : /mail|newsletter|subscribe|phone|zip|password|coupon|voucher|comment|reply|message|feedback|\b(?:write|chat|your (?:query|question)|ask (?:us|me|our|a question))\b/i.test(said(e)) ? 9 : 0) + (!own(e) && letter(e) ? 9 : 0)
      const rate = (e) => (glassy(e) ? 4 : 0) + (e.type === 'search' || e.getAttribute('role') === 'searchbox' ? 6 : 0) + (word.test(said(e)) ? 5 : 0) + (/^(?:q|query|s|k|p|kw|search\w*)$/i.test(e.name || '') ? 4 : 0) + (e.closest('[role=search],search,form[action*="search" i],[class*="search" i],[id*="search" i]') ? 3 : 0) + (e.closest('header,[role=banner]') ? 1 : 0) - other(e) - (e.closest('footer') ? 2 : 0)
      const best = all.map((e) => ({ e, r: rate(e) })).filter((x) => x.r > 2).sort((a, b) => b.r - a.r)[0]
      if (best) return { n: id(best.e), name: name(best.e), own: own(best.e), lines: best.e.tagName === 'TEXTAREA' && best.e.getAttribute('role') !== 'combobox' && best.e.rows > 1, holds: clean(best.e.isContentEditable ? best.e.innerText : best.e.value) }
      const done = tried.map(find), signs = every('a,button,[role=button],summary,[onclick],svg,i,span,div').filter((e) => seen(e) && /^(?:button|link)$/.test(kind(e)) && !done.includes(e))
      const glass = signs.find((e) => /^\(?(?:open |show |toggle |go to )?(?:the )?(?:site |website )?(?:search|suche|buscar|recherche|zoeken|cerca)\b.{0,24}$|^\((?:[a-z]+ ){1,2}search\)$/i.test(name(e))) || signs.find((e) => name(e).length < 40 && /\b(?:open|show|toggle|expand|display)\b.{0,16}\bsearch\b/i.test(name(e)))
      // A field that waits in a closed part of the page: the button that opens this part says which one it is.
      const shut = glass ? [] : every('input[type=search],[role=searchbox],[role=search] input,search input,form[action*="search" i] input,input[name=q],input[name=query]').filter((e) => e.type !== 'hidden' && !seen(e) && !e.disabled && !secret(e))
      const opened = (e) => ['aria-controls', 'data-bs-target', 'data-target', 'popovertarget', 'href'].flatMap((a) => { const v = e.getAttribute(a) || ''; try { return a === 'href' && !/^#./.test(v) ? [] : v ? [...document.querySelectorAll(/^[#.[]/.test(v) ? v : v.split(/\s+/).map((k) => '#' + CSS.escape(k)).join())] : [] } catch { return [] } })
      const door = shut.length ? signs.find((e) => opened(e).some((x) => shut.some((f) => x.contains(f)))) : null
      const way = glass || door || signs.find((e) => (e.tagName !== 'A' || /^(?:#|javascript:|$)/i.test(e.getAttribute('href') || '')) && /^\(?(?:(?:open|show|toggle|main|mobile|site|the|hamburger) )*(?:menu|navigation|nav|navigation drawer|menü)\b(?: menu| button| icon)?\)?$/i.test(name(e)))
      return way ? { open: id(way), name: name(way), menu: !glass && !door } : null
    },
    // Many sites tell browsers themselves at which address they search: one with a gap for the words.
    async template() {
      const all = [], gap = /\{[^{}]*\}/
      const look = (x, depth) => {
        if (!x || typeof x !== 'object' || depth > 6) return
        if (/SearchAction/.test(x['@type'])) for (const y of [x.target].flat()) { const u = typeof y === 'string' ? y : y?.urlTemplate; if (typeof u === 'string' && gap.test(u)) all.push(u) }
        for (const y of Object.values(x)) look(y, depth + 1)
      }
      for (const e of [...document.querySelectorAll('script[type="application/ld+json"]')].slice(0, 20)) try { look(JSON.parse(e.textContent), 0) } catch {}
      // Others keep it in a small file. It is read here, so that a broken one only holds up its own page.
      const file = !all.length && document.querySelector('link[rel~=search][type="application/opensearchdescription+xml"]')?.href
      if (file && file.startsWith(location.origin + '/')) try {
        const told = await new Promise((done) => { const x = new XMLHttpRequest(); x.open('GET', file); x.overrideMimeType('text/xml'); x.responseType = 'document'; x.timeout = 4000; x.onloadend = () => done(x.status === 200 && x.responseURL.startsWith(location.origin + '/') ? x.responseXML : null); x.send() })
        for (const u of told?.getElementsByTagNameNS('*', 'Url') || []) {
          const m = u.getAttribute('template')
          if (!m || !/^text\/html/i.test(u.getAttribute('type')) || /^post$/i.test(u.getAttribute('method'))) continue
          // Some keep the gap in a line of its own: <Param name="query" value="{searchTerms}"/>.
          const more = [...u.getElementsByTagNameNS('*', 'Param')].map((x) => `${x.getAttribute('name')}=${x.getAttribute('value') || ''}`).join('&')
          all.push(m + (more ? (m.includes('?') ? '&' : '?') + more : ''))
        }
      } catch {}
      return all.slice(0, 3)
    },
    // The button that belongs to a field: the one of its form, or the nearest one behind it.
    sender(n, search) {
      const say = search ? /^\(?(?:(?:click|press|tap|hit|start|run|submit|begin|enter|site|quick) (?:\w+ ){0,2}?)?(?:search|find|look ?up|suchen?|finden|buscar|rechercher|cerca|zoeken)\b|^\(?(?:go|ok|show|submit)\b/i : /^\(?(?:search|send|post|submit|go|find|look ?up|reply|save|add|ok|apply|suchen|senden|buscar|enviar|rechercher|envoyer)\b/i
      const e = find(n), own = e?.form && [...e.form.elements].find((x) => (x.type === 'submit' || x.type === 'image') && seen(x) && (!search || !name(x) || say.test(name(x))))
      if (own) return { n: id(own), name: name(own) }
      for (let p = e && up(e), i = 0; p && i < 7; p = up(p), i++) {
        const all = [...p.querySelectorAll('button,a,input[type=button],[role=button],div,span,svg,i')].filter((x) => seen(x) && kind(x) === 'button' && !loose(x) && !x.contains(e) && e.compareDocumentPosition(x) & 4)
        // Of the whole page, only a button that plainly says search counts.
        const best = all.find((x) => (p === document.body ? /^\(?(?:search|find|look ?up|suche|buscar|rechercher)\b/i : say).test(name(x)))
        if (best) return { n: id(best), name: name(best) }
      }
      return null
    },
    fields: () => every('input,textarea,select,[contenteditable],[role=combobox],[role=searchbox],[role=textbox]').filter((e) => seen(e) && /^(?:field|choice)$/.test(kind(e))).slice(0, 8).map((e) => about(e, kind(e)).slice(0, 120)),
    // The part that carries these words, for a click that names no number.
    called(words) {
      const w = clean(words).toLowerCase(), all = w ? every('a,button,input,select,textarea,summary,[role],[onclick],[tabindex],label,li,td,div,span,svg').filter((e) => seen(e) && kind(e)) : []
      // "No" is not in "Publish now".
      const whole = wordsOf(w)
      const names = new Map(all.map((e) => [e, name(e).toLowerCase()])), same = all.filter((e) => names.get(e) === w), near = new Set(same.length ? same : all.filter((e) => whole.test(names.get(e))))
      // An entry of a menu and the link in it are one thing.
      const some = [...near].filter((e) => { for (let p = up(e); p; p = up(p)) if (near.has(p) && names.get(p) === names.get(e)) return false; return true })
      return { n: some.length === 1 ? id(some[0]) : 0, exact: same.length > 0, all: some.slice(0, 8).map((e) => about(e, kind(e))) }
    },
    // Enter begins a new line here, and what was typed still stands in the field. Some keep a hint of their own in it, which is no text of anybody.
    lined: (n, text) => { const e = find(n), t = clean(text); return !!e && !!t && (e.tagName === 'TEXTAREA' || e.isContentEditable) && clean(e.isContentEditable ? e.innerText : e.value).includes(t) && !/^(?:combobox|searchbox)$/.test(e.getAttribute('role')) },
    // Whether the keys go into a field right now, such as the one inside of an open list.
    types() { const e = used(); if (!e || !typing(e) || secret(e)) return false; if (e.select) try { e.select() } catch {} return true },
    // away: a link to another place of the site, and not to the next part of the same list, whose address counts on.
    what: (n) => { const e = reached(n), to = e?.closest('a[href]'); return e && { kind: kind(e), name: name(e) || kind(e), away: !!to && to.pathname !== e.ownerDocument.location.pathname && !/(?:^|[/?&_-])(?:p|pg|page|paged|start|offset|from|after|before|cursor|skip|seite|pagina)[=/_-]?\d|[?&](?:after|before|cursor|next)=|\/\d+\/?$/i.test(to.pathname + to.search), typed: kind(e) === 'choice' && !e.options && e.isContentEditable, range: e.type === 'range', list: drawn(e) || kind(e) === 'field' || (kind(e) === 'button' && (e.hasAttribute('aria-haspopup') || e.hasAttribute('aria-expanded'))) } },
    now: (n) => { const e = find(n), k = e && kind(e); return !e ? 'gone' : secret(e) ? '(private)' : k === 'radio' || k === 'checkbox' || k === 'switch' ? ((e.checked ?? e.getAttribute('aria-checked') === 'true') ? 'on' : 'off') : '"' + cut(clean(e.options ? chosen(e) : e.isContentEditable ? e.innerText : e.value ?? gauge(e)?.say), 90) + '"' },
    // A handle on a line, with the place where a mouse takes hold of it and the line that it goes along.
    slides(n, take) {
      const e = find(n)
      if (!e) return { error: 'gone' }
      if (e.disabled || e.getAttribute('aria-disabled') === 'true') return { error: 'disabled', say: about(e, kind(e)) }
      if (take) {
        e.scrollIntoView({ block: 'center', behavior: 'instant' })
        e.focus({ preventScroll: true })
        if (!globalThis.fcKeys) { globalThis.fcKeys = { heard: 0 }; e.ownerDocument.defaultView.addEventListener('keydown', () => globalThis.fcKeys.heard++, true) }
      }
      const b = e.getBoundingClientRect(), down = e.getAttribute('aria-orientation') === 'vertical', long = (x) => { const r = x.getBoundingClientRect(); return down ? r.height : r.width }
      let line = up(e)
      while (line && up(line) && long(line) < long(e) * 3) line = up(line)
      const { now, min, max, say, goes } = gauge(e)
      return { now, min, max, say, goes, mine: e.contains(used()), keys: globalThis.fcKeys?.heard || 0, name: name(e), down, x: b.left + b.width / 2, y: b.top + b.height / 2, long: line ? long(line) : 0 }
    },
    // The keys go to this part from now on. Letters never go into a field that belongs to the person alone.
    aim(n, letter) {
      const e = n ? find(n) : used()
      if (!e) return n ? { error: 'gone' } : {}
      if (letter && secret(e)) return { error: 'private', say: about(e, 'field') }
      if (n) { e.scrollIntoView({ block: 'nearest', behavior: 'instant' }); e.focus?.({ preventScroll: true }) }
      return { deaf: !!n && !e.contains(used()) }
    },
    value: (n) => { const e = find(n); return e && !secret(e) ? clean(e.isContentEditable ? e.innerText : e.value) : null },
    scroll(to) {
      const box = [document.scrollingElement, ...document.querySelectorAll('main,[role=main],div,section')].filter((e) => e && e.scrollHeight > e.clientHeight + 40 && (e === document.scrollingElement || /auto|scroll/.test(getComputedStyle(e).overflowY))).sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0] || document.scrollingElement
      const step = box.clientHeight * 0.85, seen = new MutationObserver(() => {})
      if (!to) return { at: Math.round(box.scrollTop), of: box.scrollHeight - box.clientHeight }
      box.scrollTo({ top: to === 'top' ? 0 : to === 'bottom' ? box.scrollHeight : box.scrollTop + (to === 'up' ? -step : step), behavior: 'instant' })
      // A page that is not on the screen does not hear that it was scrolled, so it is told. Hearing it twice does no harm.
      seen.observe(box, { subtree: true, childList: true })
      ;(box === document.scrollingElement ? document : box).dispatchEvent(new Event('scroll', { bubbles: true }))
      const drew = seen.takeRecords().some((m) => m.addedNodes.length)
      seen.disconnect()
      return { at: Math.round(box.scrollTop), of: box.scrollHeight - box.clientHeight, drew }
    },
    // Goes on through a long list that only draws its rows in view, and keeps what it shows on the way. With a word it stops where that stands.
    async roam({ word = '', most = 40, room = 2600, ms = 8000, back = false, top = false, choices = false } = {}) {
      // choices: only a list that hangs open over the page.
      const all = gaps().filter((g) => !choices || g.list.closest('[role=listbox]') || layer(g.list)), at = (g) => { const r = (g.page ? g.list : g.box).getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight }, g = all.filter(at).sort((a, b) => b.view - a.view)[0] || all[0]
      if (!g) return null
      const { box, list, page, view } = g, w = clean(word).toLowerCase(), end = Date.now() + ms, was = box.scrollTop, bare = (l) => l.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()
      // Lists draw as soon as they hear that they were scrolled. Where rows come from a server, that takes longer.
      const drawn = (most) => new Promise((done) => { let a; const out = () => { clearTimeout(a); o.disconnect(); done() }, o = new MutationObserver(() => { clearTimeout(a); a = setTimeout(out, 12) }); o.observe(list, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] }); a = setTimeout(out, most) })
      const to = async (y) => {
        const from = box.scrollTop, at = new MutationObserver(() => {})
        at.observe(list, { subtree: true, childList: true })
        const p = drawn(140)
        box.scrollTo({ top: y, behavior: 'instant' })
        ;(page ? document : box).dispatchEvent(new Event('scroll', { bubbles: page }))
        // Some have drawn the new rows by now, and the others do it in a moment.
        if (at.takeRecords().some((m) => m.addedNodes.length)) await wait(0)
        else await p
        at.disconnect()
        return Math.abs(box.scrollTop - from) > 1
      }
      const read = () => lines(list).lines
      if (top) await to(page ? box.scrollTop + g.top : 0)
      let last = read().map(bare), found = !!w && top && last.some((l) => l.toLowerCase().includes(w)), size = 0, ended = false
      const got = top ? [...last] : []
      for (let still = 0; !found; ) {
        if (Date.now() > end || (!w && (got.length >= most || size >= room))) break
        const moved = await to(box.scrollTop + (back ? -1 : 1) * view * 0.8)
        let now = read().map(bare)
        const same = () => now.length === last.length && now.every((l, i) => l === last[i])
        for (let i = 0; same() && i < (fcPage.busy() ? 20 : moved && !still ? 1 : 0); i++) { await drawn(140); now = read().map(bare) }
        // What stands above and below the rows is the same all the time, and the rows drawn before often stand there once more.
        let a = 0, b = 0
        while (a < last.length && a < now.length && last[a] === now[a]) a++
        while (b < last.length - a && b < now.length - a && last.at(-1 - b) === now.at(-1 - b)) b++
        const before = last.slice(a, last.length - b), rows = now.slice(a, now.length - b), known = new Set(before)
        let k = Math.min(before.length, rows.length)
        while (k && !(back ? rows.slice(-k).every((l, i) => l === before[i]) : rows.slice(0, k).every((l, i) => l === before[before.length - k + i]))) k--
        const fresh = k ? (back ? rows.slice(0, -k) : rows.slice(k)) : rows.filter((l) => !known.has(l))
        if (back) got.unshift(...fresh)
        else got.push(...fresh)
        size += fresh.join('\n').length
        last = now
        found = !!w && fresh.some((l) => l.toLowerCase().includes(w))
        still = fresh.length ? 0 : still + 1
        if (!moved || still > 2) { ended = true; break }
      }
      if (w && !found && ended) await to(was)
      const here = gaps().find((x) => x.list === list || x.box === box)
      return { lines: got, found, ended, rows: got.length, first: here?.first, last: here?.last, of: here?.of || g.of, about: here?.about ?? g.about }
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
        const k = kind(e), v = k === 'checkbox' ? (e.checked ? 'on' : 'off') : secret(e) ? (e.value ? '(private)' : '') : k === 'choice' ? (e.value ? clean(e.options ? chosen(e) : e.value) : '') : clean(e.value)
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
          const v = k === 'choice' ? (e.value ? clean(e.options ? chosen(e) : e.value) : '') : k === 'file' ? [...e.files].map((x) => x.name).join(', ') : clean(e.isContentEditable ? e.innerText : e.value)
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
    // The field that has the keys.
    into() { const e = used(); return e && typing(e) ? id(e) : 0 },
    // Where Enter would go.
    active() {
      const e = used()
      return e?.form && e.tagName !== 'TEXTAREA' && !/^(?:search)$/.test(e.type) ? id(e) : 0
    },
    // The name of the button that Enter or Space presses here: the one in use, or the send button of the form.
    enters(n, space) {
      const e = n ? find(n) : used()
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
    // A line that no button belongs to, such as the one of a list of tasks.
    alone(n) { const e = find(n); return e?.tagName === 'INPUT' && /^(?:text|search|)$/.test(e.getAttribute('type') || '') && !this.unsent(n) && !this.sender(n) && every('input,textarea,select,[contenteditable]').filter((x) => x !== e && seen(x) && /^(?:field|choice)$/.test(kind(x))).length === 0 && ![up(e), up(up(e) || e)].some((p) => p && p !== document.body && within(p).some((x) => kind(x) === 'button')) },
    // How a part is marked, for pages that show only by its look that it was chosen.
    marks(n) {
      const e = find(n), all = e ? [e, up(e), e.firstElementChild].filter((x) => x && !/^(?:BODY|HTML|MAIN)$/.test(x.tagName)).map((x) => [...(x.classList || [])].filter((c) => !/hover|focus|ripple|touch|pressed-?down/i.test(c))) : []
      return { chosen: all.flat().filter((c) => /(?:^|[-_])(?:selected|active|checked|current|chosen|picked|on|pressed|highlighted)$/i.test(c)).length, look: all.map((c) => c.join(' ')).join('|') }
    },
    options: (n) => { const e = find(n); return e?.tagName === 'SELECT' ? [...e.options].filter((o) => o.value && !/greyed out/.test(option(o))).slice(0, 40).map((o) => clean(o.text)) : null },
    // Optional cookies are turned down for the person, the way they would do it themselves. Many sites hide that one step further, behind the settings.
    // alone: the question fills a frame of its own, which another site shows over the page.
    noCookies(further, alone) {
      const is = globalThis.fcCookie, full = document.body?.innerText || ''
      const whole = alone && /\bcookies?\b/i.test(full) && full.length < 30000 && !every('input').some((e) => /^(?:email|tel|password|number)$/.test(e.type) && seen(e))
      // The kinds of cookies to tick are no words about them either.
      const words = (b) => [...b.querySelectorAll('a,button,[role=button],label')].reduce((t, x) => t.replace(clean(x.innerText) || '\u0000', ' '), clean(b.innerText))
      // A baker writes about cookies as well, but not about consent, partners or visits.
      const talks = (s) => /cookie/i.test(s) && /\b(?:us(?:e|es|ing)|consent|accept\w*|agree|allow|reject|declin\w+|privacy|polic(?:y|ies)|partners?|third.part\w+|vendors?|analy\w+|traffic|track\w*|advert\w*|ads|personali[sz]\w*|essential|necessary|browser|device|verwenden|nutzen|setzen|datenschutz|utili[sz]\w+|partenaires|usamos|privacidad|socios|usiamo|utilizziamo|gebruiken)\b|confidentialit|zustimm|akzept|einwillig|notwendig|accepter|acepta|rechaza|accett/iu.test(s)
      // "Decline" also stands on offers and invoices. The words right beside the button have to be about cookies, in a layer or a box of that name.
      const asks = (e, sure) => {
        if (alone) return whole
        let box = e.parentElement, own = false
        for (let i = 0; box && i < 7 && !/\p{L}/u.test(words(box)); i++) box = box.parentElement
        if (!box || box === document.body || !/cookie/i.test(words(box)) || (sure && !talks(words(box))) || words(box).length > 1500 || box.querySelector('h1,main,nav,footer')) return false
        for (let x = box; x && x !== document.body && !own; x = x.parentElement) own = /fixed|sticky/.test(getComputedStyle(x).position) || x.matches('dialog,[role=dialog],[role=alertdialog]') || /cookie|consent/i.test([x.id, x.getAttribute('class'), x.getAttribute('aria-label')].join(' '))
        return own
      }
      // The settings that such a question opens hold many more words.
      const about = (e) => { if (alone) return whole; const l = layer(e); return !!l && /cookie/i.test(l.innerText) && l.innerText.length < 30000 && !l.querySelector('main,nav') }
      const stays = (e) => e.tagName !== 'A' || !e.getAttribute('href') || /^(?:#|javascript:)/i.test(e.getAttribute('href'))
      const all = every('button,[role=button],a,input[type=button],input[type=submit],span,div').filter((e) => (!/^(?:SPAN|DIV)$/.test(e.tagName) || e.textContent.length < 50) && seen(e) && !e.disabled)
      const pick = (re, fits) => all.find((e) => re.test(name(e)) && (/^(?:BUTTON|A|INPUT)$/.test(e.tagName) || kind(e) === 'button') && fits(e))
      const no = pick(is.no, (e) => asks(e) || (further && about(e)))
      if (no) { no.click(); return { said: name(no) } }
      if (!further) {
        // Its settings are opened once. A page about cookies keeps such a button for good.
        const more = !globalThis.fcMore && pick(is.more, (e) => stays(e) && asks(e, true))
        if (!more) return null
        globalThis.fcMore = true
        more.click()
        return { more: name(more) }
      }
      const save = pick(is.save, about)
      if (!save) return null
      // Nothing that can be left out stays ticked. An account or an order can keep its own boxes in such a window, so it is only saved when every box that is on in it is plainly about cookies.
      const box = alone ? document : layer(save), BOXES = 'input[type=checkbox],[role=switch],[role=checkbox]'
      const on = () => [...box.querySelectorAll(BOXES)].filter((x) => (x.checked ?? x.getAttribute('aria-checked') === 'true') && !x.disabled && x.getAttribute('aria-disabled') !== 'true')
      const says = (x) => { const s = name(x); if (/\p{L}{3}/u.test(s) && !/^(?:on|off|toggle|switch|checkbox|active|enabled|allow|consent|yes|no)$/i.test(s)) return s; for (let p = up(x), i = 0; p && i < 6; p = up(p), i++) { const t = clean(p.innerText || p.textContent); if (/\p{L}{3}/u.test(t.replace(s, ''))) return t.slice(0, 300) } return '' }
      const mild = (x) => { const s = says(x); return /cookie|analy|stati?sti|measur|metric|performan|marketing|advert|werb|publi[cz]i|\bads?\b|target|personali|profil|preferen|präferen|function|funktion|funcional|fonction|funzional|social|sozial|media|medien|track|third.part|drittanbieter|partner|vendor|audience|legitimate|(?:store|access).{0,20}information|sale of|experience|comfort|komfort|optional|non.?essential|unclassified|research|embedded|geolocation|select .{0,20}content|improve services/i.test(s) && !/two.?factor|\bcodes?\b|password|sign.?in|log.?in|payment|alert|notif|newsletter|allerg|insur|deliver|\border|remind|backup/i.test(s) }
      const ticked = on()
      if (!box.querySelector(BOXES) || !ticked.every(mild)) return { left: true }
      if (ticked.length && !globalThis.fcOff) { globalThis.fcOff = Date.now(); for (const x of ticked) x.click() }
      // Some draw their boxes anew a moment later, and some do not let go of them at all.
      const late = on().length > 0
      if (late && Date.now() - globalThis.fcOff < 1200) return null
      globalThis.fcOff = 0
      if (late) return { left: true }
      save.click()
      return { said: name(save) }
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
