'use strict'
// One movement from the first frame to the ready chat. Only position, scale and opacity change.
window.opening = (() => {
  const by = (id) => document.getElementById(id)
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const steps = { window: [0.12, 'Checking files', 0.56], backup: [0.3, 'Saving a copy of your chats before the new version opens them', 0.6], harness: [0.62, 'Opening your projects', 0.8], page: [0.84, 'Loading your chats', 0.96], chat: [1, 'Ready'] }
  let gone = false, shown = '', later
  function step(name, error) {
    if (error) return (by('note').textContent = error)
    const now = steps[name] ? name : 'window'
    const [part, text, next] = steps[now]
    if (now !== shown) {
      // A quick move to the finished part, then slowly on while the next one runs.
      shown = now
      const line = by('progress')
      line.classList.remove('slow')
      line.style.setProperty('--done', part)
      clearTimeout(later)
      if (next) later = setTimeout(() => {
        line.classList.add('slow')
        line.style.setProperty('--done', next)
      }, 380)
    }
    if (by('note').textContent !== text) by('note').textContent = text
  }
  // Glides from where it stands now to the place of "to".
  function glide(from, to, options) {
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect()
    if (!a.width || !b.width) return
    from.style.transformOrigin = '0 0'
    return from.animate({ transform: ['none', `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${b.height / a.height})`] }, options)
  }
  function leave() {
    const splash = by('splash')
    if (gone) return
    gone = true
    splash.classList.add('ready')
    const header = document.querySelector('header'), brand = header.querySelector('.brand')
    const icon = brand.querySelector('img'), name = brand.querySelector('span')
    if (calm.matches || !splash.animate || document.hidden) return
    splash.classList.add('leaving')
    const ease = 'cubic-bezier(0.22, 0.9, 0.24, 1)', long = { duration: 560, easing: ease, fill: 'forwards' }
    // The drawing may still run when everything was ready early. It continues from there.
    for (const id of ['aura', 'splashTitle', 'progress', 'note']) by(id).animate({ opacity: 0 }, { duration: 170, easing: 'ease-in', fill: 'forwards' })
    icon.style.visibility = 'hidden'
    const move = glide(by('mark'), icon, long)
    ;[name, ...[...header.children].filter((x) => x !== brand)].forEach((x, i) =>
      x.animate({ opacity: [0, 1], transform: ['translateY(-7px)', 'none'] }, { duration: 420, delay: 180 + i * 35, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' }))
    const end = () => {
      icon.style.visibility = ''
      splash.classList.remove('leaving')
      for (const x of splash.querySelectorAll('*')) for (const a of x.getAnimations()) if (!(a instanceof CSSAnimation)) a.cancel()
      by('mark').style.transformOrigin = ''
    }
    Promise.resolve(move?.finished).then(end, end)
  }
  function back() {
    if (gone) shown = ''
    gone = false
    by('splash').classList.remove('ready', 'leaving')
  }
  return { step, leave, back }
})()
