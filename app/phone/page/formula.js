// Turns a formula in the writing of TeX into MathML, which the iPhone draws by itself. A name that is not known here
// stays in the formula as a word, so nothing gets lost.
const el = (tag, props, ...inner) => {
  const n = document.createElementNS('http://www.w3.org/1998/Math/MathML', tag)
  for (const [k, v] of Object.entries(props || {})) n.setAttribute(k, v)
  n.append(...inner)
  return n
}
const pairs = (text) => new Map(text.trim().split(/\s+/).map((p) => p.split(':')))
const LETTERS = pairs(`alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ
  varrho:ϱ sigma:σ varsigma:ς tau:τ upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ
  Omega:Ω infty:∞ hbar:ℏ ell:ℓ Re:ℜ Im:ℑ aleph:ℵ emptyset:∅ varnothing:∅ imath:ı jmath:ȷ degree:° square:□ blacksquare:■ checkmark:✓ triangle:△ angle:∠ partial:∂ nabla:∇`)
const SIGNS = pairs(`times:× cdot:⋅ div:÷ pm:± mp:∓ le:≤ leq:≤ leqslant:≤ ge:≥ geq:≥ geqslant:≥ ne:≠ neq:≠ approx:≈ equiv:≡ sim:∼ simeq:≃ cong:≅ propto:∝ to:→
  rightarrow:→ longrightarrow:⟶ leftarrow:← gets:← uparrow:↑ downarrow:↓ Rightarrow:⇒ implies:⟹ Longrightarrow:⟹ Leftarrow:⇐ iff:⟺ Leftrightarrow:⇔
  leftrightarrow:↔ mapsto:↦ in:∈ notin:∉ ni:∋ subset:⊂ subseteq:⊆ supset:⊃ supseteq:⊇ cup:∪ cap:∩ setminus:∖ forall:∀ exists:∃ nexists:∄ neg:¬ lnot:¬ land:∧
  wedge:∧ lor:∨ vee:∨ oplus:⊕ otimes:⊗ odot:⊙ perp:⊥ parallel:∥ circ:∘ bullet:• star:⋆ ast:∗ dots:… ldots:… cdots:⋯ vdots:⋮ ddots:⋱ prime:′ langle:⟨ rangle:⟩
  lfloor:⌊ rfloor:⌋ lceil:⌈ rceil:⌉ lbrace:{ rbrace:} vert:| lvert:| rvert:| Vert:‖ lVert:‖ rVert:‖ mid:∣ ll:≪ gg:≫ because:∵ therefore:∴ models:⊨ vdash:⊢ top:⊤ bot:⊥
  int:∫ iint:∬ iiint:∭ oint:∮ colon:: asymp:≍ prec:≺ succ:≻ triangleq:≜ coloneqq:≔`)
const BIG = pairs('sum:∑ prod:∏ coprod:∐ bigcup:⋃ bigcap:⋂ bigoplus:⨁ bigotimes:⨂ bigvee:⋁ bigwedge:⋀')
const NAMES = new Set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln lg exp det dim ker gcd deg arg Pr hom'.split(' '))
const UNDER = new Set('lim max min sup inf limsup liminf argmax argmin'.split(' '))
const OVER = { bar: '¯', overline: '¯', hat: '^', widehat: '^', vec: '→', overrightarrow: '→', dot: '˙', ddot: '¨', tilde: '~', widetilde: '~', overbrace: '⏞', check: 'ˇ' }
const GAPS = { ',': '0.17em', ':': '0.22em', '>': '0.22em', ';': '0.28em', ' ': '0.33em', '!': '-0.17em', quad: '1em', qquad: '2em' }
const FENCES = { pmatrix: '()', bmatrix: '[]', Bmatrix: '{}', vmatrix: '||', Vmatrix: '‖‖' }
const HOLLOW = { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }
const QUIET = new Set('displaystyle textstyle scriptstyle limits nolimits nonumber notag big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr mathstrut hfill'.split(' '))
const hollow = (s) => [...s].map((c) => HOLLOW[c] || (/[A-Z]/.test(c) ? String.fromCodePoint(0x1d538 + c.charCodeAt(0) - 65) : c)).join('')
export function formula(text, block = false) {
  const t = text.slice(0, 6000).match(/\\[a-zA-Z]+\*?|\\[^a-zA-Z]|[{}^_&~]|\d+(?:[.,]\d+)*|\s+|[^\\{}^_&~\s\d]/gu) || []
  let i = 0, deep = 0
  const skip = () => { while (t[i] !== undefined && !t[i].trim()) i++ }
  const one = (list) => (list.length === 1 ? list[0] : el('mrow', null, ...list))
  const sign = (s, more) => el('mo', more, s), word = (s) => el('mtext', null, s)
  function until(end) {
    const out = []
    for (skip(); t[i] !== undefined && !end(t[i]); skip()) { const x = whole(); if (x) out.push(x) }
    return out
  }
  /** What stands in the braces after a name, or the one sign that follows it. */
  function part() {
    skip()
    if (t[i] !== '{') return t[i] === undefined || t[i] === '}' ? el('mrow') : single() || el('mrow')
    i++
    const r = one(until((x) => x === '}'))
    i++
    return r
  }
  function letters() {
    skip()
    if (t[i] !== '{') return t[i++] || ''
    let n = 0, s = ''
    for (; i < t.length; i++) {
      if (t[i] === '{' && !n++) continue
      if (t[i] === '}' && !--n) { i++; break }
      s += t[i]
    }
    return s.replace(/\\([^a-zA-Z])/g, '$1')
  }
  function rows(end) {
    const out = [[[]]]
    for (skip(); t[i] !== undefined && t[i] !== end; skip()) {
      if (t[i] === '&') { i++; out.at(-1).push([]) }
      else if (t[i] === '\\\\') { i++; skip(); if (t[i] === '[') { while (t[i] !== undefined && t[i] !== ']') i++; i++ } out.push([[]]) }
      else if (t[i] === '\\hline') i++
      else { const x = whole(); if (x) out.at(-1).at(-1).push(x) }
    }
    if (out.length > 1 && out.at(-1).length === 1 && !out.at(-1)[0].length) out.pop()
    return out
  }
  function place() {
    const name = letters(), out = []
    if (/^array/.test(name)) letters()
    const table = el('mtable', { class: /align|split|gather|equation/.test(name) ? 'lines' : name === 'cases' ? 'cases' : '' }, ...rows('\\end').map((r) => el('mtr', null, ...r.map((c) => el('mtd', null, ...c)))))
    if (t[i] === '\\end') { i++; letters() }
    const [a, b] = FENCES[name] || (name === 'cases' ? ['{', ''] : '')
    if (a) out.push(sign(a))
    out.push(table)
    if (b) out.push(sign(b))
    return one(out)
  }
  function fence() { skip(); const s = t[i++] || ''; return s === '.' ? '' : s === '\\|' ? '‖' : SIGNS.get(s.slice(1)) || s.replace('\\', '') }
  function named(name) {
    if (LETTERS.has(name)) return el('mi', /^[A-Z]|infty|degree|partial|nabla/.test(name) ? { mathvariant: 'normal' } : null, LETTERS.get(name))
    if (SIGNS.has(name)) return sign(SIGNS.get(name), /^[lr]?[vV]ert$|floor|ceil|angle/.test(name) ? { stretchy: 'false' } : null)
    if (BIG.has(name)) return Object.assign(sign(BIG.get(name)), { wide: true })
    if (NAMES.has(name)) return el('mi', null, name)
    if (UNDER.has(name)) return Object.assign(sign(name.replace(/^(lim|arg)(?=.)/, '$1 '), { movablelimits: 'true', form: 'prefix' }), { wide: true })
    if (/^[dtc]?frac$/.test(name)) return el('mfrac', null, part(), part())
    if (/^[dt]?binom$/.test(name)) return el('mrow', null, sign('('), el('mfrac', { linethickness: '0' }, part(), part()), sign(')'))
    if (name === 'sqrt') {
      skip()
      if (t[i] !== '[') return el('msqrt', null, part())
      i++
      const n = one(until((x) => x === ']'))
      i++
      return el('mroot', null, part(), n)
    }
    if (Object.hasOwn(OVER, name)) return el('mover', { accent: 'true' }, part(), sign(OVER[name], /over|wide/.test(name) ? { stretchy: 'true' } : { stretchy: 'false' }))
    if (name === 'underline' || name === 'underbrace') return Object.assign(el('munder', null, part(), sign(name === 'underline' ? '_' : '⏟', { stretchy: 'true' })), { wide: name !== 'underline' })
    if (/^(?:text|textrm|textit|textbf|mbox|hbox|textsf|texttt)$/.test(name)) return word(letters().replace(/ /g, '\u00a0'))
    if (/^(?:mathrm|operatorname\*?|mathsf|mathtt|rm)$/.test(name)) return el('mi', { mathvariant: 'normal' }, letters().replace(/\\[,;: ]/g, ' '))
    if (/^(?:mathbf|boldsymbol|bm|bf)$/.test(name)) return el('mrow', { class: 'bold' }, part())
    if (name === 'mathbb') return el('mi', { mathvariant: 'normal' }, hollow(letters()))
    if (/^(?:mathcal|mathscr|mathfrak|mathit)$/.test(name)) return part()
    if (name === 'boxed') return el('mrow', { class: 'boxed' }, part())
    if (name === 'left') {
      const a = fence(), inner = until((x) => x === '\\right')
      i++
      const b = fence()
      return el('mrow', null, ...(a ? [sign(a)] : []), ...inner, ...(b ? [sign(b)] : []))
    }
    if (name === 'begin') return place()
    if (name === 'not') { const x = part(); x.append?.('\u0338'); return x }
    if (/^(?:color|textcolor)$/.test(name)) { letters(); return name === 'color' ? null : part() }
    if (name === 'tag') return word('\u2003(' + letters() + ')')
    if (/^p?mod$/.test(name)) return word(name === 'pmod' ? '\u2003(mod ' + letters() + ')' : ' mod ')
    if (name === 'middle' || name === 'right') return sign(fence())
    return QUIET.has(name.replace('*', '')) ? null : word(name)
  }
  function single() {
    const x = t[i++]
    if (x === '{') { i--; return part() }
    if (x === '}' || x === '&' || x === '^' || x === '_') return null
    if (x === '~') return el('mspace', { width: '0.33em' })
    if (x[0] === '\\') {
      const name = x.slice(1)
      if (name === '\\') return null
      if (Object.hasOwn(GAPS, name)) return el('mspace', { width: GAPS[name] })
      return /^[a-zA-Z]/.test(name) ? named(name) : sign(name === '|' ? '‖' : name, { stretchy: 'false' })
    }
    if (/\d/.test(x)) return el('mn', null, x)
    if (/\p{L}/u.test(x)) return el('mi', null, x)
    return sign(x === '-' ? '−' : x === '*' ? '∗' : x === "'" ? '′' : x, /[()[\]|/]/.test(x) ? { stretchy: 'false' } : null)
  }
  /** One sign with what stands above and below it. */
  function whole() {
    if (++deep > 80) { deep--; i = t.length; return word('…') }
    const base = single()
    let up, low
    for (skip(); t[i] === '^' || t[i] === '_' || t[i] === "'"; skip()) {
      const x = t[i++]
      if (x === '_') low = part()
      else if (x === '^') up = up ? el('mrow', null, up, part()) : part()
      else up = el('mrow', null, ...(up ? [up] : []), sign('′'))
    }
    deep--
    if (!up && !low) return base
    const b = base || el('mrow')
    return b.wide ? el(up && low ? 'munderover' : up ? 'mover' : 'munder', null, b, ...(low ? [low] : []), ...(up ? [up] : [])) : el(up && low ? 'msubsup' : up ? 'msup' : 'msub', null, b, ...(low ? [low] : []), ...(up ? [up] : []))
  }
  const all = rows(), row = el('mrow', null, ...(all.length > 1 || all[0].length > 1 ? [el('mtable', { class: 'lines' }, ...all.map((r) => el('mtr', null, ...r.map((c) => el('mtd', null, ...c)))))] : all[0][0]))
  return el('math', { ...(block && { display: 'block' }), 'aria-label': text.trim().slice(0, 300) }, row)
}
