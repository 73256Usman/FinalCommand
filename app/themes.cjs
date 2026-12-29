'use strict'
// The looks a person can choose in Personalize. A theme names a few colors. Every gray of the app (colors.css) and of the
// chat engine is moved to its place between them, so a theme covers all windows and nothing keeps its old gray.
const fs = require('node:fs'), path = require('node:path')
const NAMES = 'well bg side raise card pop bubble line pill edge mut dim read ink act light'.split(' ')
const theme = (name, note, day, colors, sky) => ({ name, note, day, sky, ...Object.fromEntries(colors.split(' ').map((c, i) => [NAMES[i], '#' + c])) })
// A glow without an edge: many steps on a bell curve.
const bell = (w, h, y, rgb, peak) =>
  `radial-gradient(ellipse ${w}% ${h}% at 50% ${y}%,${Array.from({ length: 13 }, (_, i) => `rgb(${rgb} / ${((peak * (Math.exp(-4.2 * (i / 12) ** 2) - Math.exp(-4.2))) / (1 - Math.exp(-4.2))).toFixed(3)}) ${Math.round((100 * i) / 12)}%`)})`
const plain = (c) => `linear-gradient(${c},${c})`
const THEMES = {
  moon: theme('Moonlit Shore', 'Cool, like moonlight', false, '09090a 131313 0f0f10 1d1e22 202227 282a31 2c2f38 26282d 3b3f4b 4a4e5a a5a7b1 bcbec7 dcdde2 f8f8fa f3f3f6 eef0f7',
    [bell(30.2, 32, 55, '255 255 255', 0.15), bell(15.1, 30, 66, '255 255 255', 0.09), bell(45.2, 40, 54, '197 198 203', 0.27), 'linear-gradient(180deg,#131313 0,#191a1e 16%,#24262d 34%,#30333c 52%,#24262d 66%,#191a1e 80%,#131313 96%)']),
  nickel: theme('Nickel Diffusion', 'Like brushed metal', false, '0f0f0e 1b1b1a 151514 242322 292827 32302f 373533 2c2b2a 464441 56534f aeaaa3 c3bfb8 e2dfda faf8f5 ddd6cd ece5dc',
    [bell(19.7, 56, 52, '221 214 205', 0.34), bell(48.7, 66, 52, '120 119 118', 0.42), plain('#1b1b1a')]),
  shell: theme('Shell Radiance', 'Warm evening light', false, '100f0c 1d1b18 161411 272420 2c2924 36322b 3c372f 2f2b26 50493d 60584b b5ab9b cbc2b3 e9e1d5 fdf8f0 eeddc4 f4e6cf',
    [bell(19.7, 56, 52, '238 221 196', 0.36), bell(48.7, 66, 52, '108 100 89', 0.5), plain('#1d1b18')]),
  graphite: theme('Deep Graphite', 'Plain dark gray', false, '151515 212121 1b1b1b 292929 2d2d2d 353535 393939 303030 494949 565656 adadad c0c0c0 dedede f7f7f7 ededed ffffff',
    [bell(46.4, 60, 52, '255 255 255', 0.045), plain('#212121')]),
  ivory: theme('Ivory Mineral', 'Light, like good paper', true, 'e6dccd fcf7ef f3ece1 fffaf2 fffdf9 fffefb efe6d8 e6dccd ffffff cabda9 645a49 5a5041 3b3329 2b241a 3a3024 b48a48',
    [bell(26.7, 58, 52, '255 255 255', 1), bell(63.8, 90, 50, '254 247 238', 1), plain('#e9dfd1')]),
  porcelain: theme('Soft Porcelain', 'Light and clean', true, 'dcdcdf f6f6f7 ececee f8f8f9 ffffff ffffff e6e6e9 dedee1 ffffff bdbdc3 5a5a61 505056 303034 1b1b1e 242427 6d7689',
    [bell(26.7, 58, 52, '255 255 255', 1), bell(63.8, 90, 50, '246 246 247', 1), plain('#e0e0e3')]),
}
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
// Where a gray of today goes: brightness from 0 to 255, then the color of the theme.
const DARK = [[0, 'well'], [14, 'well'], [22, 'bg'], [27, 'raise'], [36, 'card'], [44, 'pop'], [50, 'bubble'], [60, 'pill'], [66, 'edge'], [136, 'mut'], [170, 'mut'], [190, 'dim'], [222, 'read'], [244, 'ink'], [255, 'ink']]
const LIGHT = [[0, 'ink'], [37, 'ink'], [48, 'read'], [97, 'dim'], [152, 'mut'], [205, 'edge'], [222, 'line'], [231, 'bubble'], [238, 'side'], [246, 'bg'], [255, 'card']]
const move = (t, scale, color) => {
  const at = rgb(color).reduce((a, b) => a + b) / 3, i = Math.max(1, scale.findIndex(([x]) => x >= at)), [x, a] = scale[i - 1], [y, b] = scale[i], k = (at - x) / (y - x)
  return '#' + rgb(t[a]).map((v, n) => Math.round(v + (rgb(t[b])[n] - v) * k).toString(16).padStart(2, '0')).join('')
}
const once = (make) => { let v; return () => (v ??= make()) }
const own = once(() => [...fs.readFileSync(path.join(__dirname, 'colors.css'), 'utf8').matchAll(/(--c-[\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]))
const engine = once(() => {
  try { return [...new Map([...fs.readFileSync(path.join(__dirname, '../runtime/harness/node_modules/@deepseek-ai/dsh-client-ui-theme/lib/client.js'), 'utf8').matchAll(/(--dsw-static-neutral-[\w-]+):(#[\da-f]{3,6})/g)].map((m) => [m[1], m[2].length < 7 ? m[2].replace(/\w/g, '$&$&') : m[2]]))] } catch { return [] }
})
// On a light page the bright signal colors of the dark one cannot be read.
const SIGNAL = [[/^--c-red-(?:1[6-9]\d)/, '#8f2828'], [/^--c-amber-1/, '#7c5100'], [/^--c-green-1/, '#155636'], [/^--c-(?:blue|violet)-(?:1[7-9]|2)/, '#3c4962']]
const palette = (t, scale) => own().flatMap(([name, value]) => {
  if (/^--c-gray-\d+[a-z]?$|^--c-white$/.test(name)) return [name + ':' + move(t, scale, value)]
  const solid = /-a(\d+)$/.exec(name)
  if (/^--c-white-a/.test(name)) return [`${name}:rgb(${rgb(t.ink).join(' ')} / ${(solid[1] / 255).toFixed(3)})`]
  const signal = t.day && SIGNAL.find(([is]) => is.test(name))
  return signal ? [name + ':' + (solid ? `rgb(${rgb(signal[1]).join(' ')} / ${(solid[1] / 255).toFixed(3)})` : signal[1])] : []
}).join(';')
const set = (list) => Object.entries(list).map(([k, v]) => `${k}:${v}!important`).join(';')
const TIMES = { instant: 90, quick: 160, smooth: 240, slow: 420 } // The four times of motion.css.
const SIZES = { large: 16, larger: 18 }
// The style for one page: 'bar' is the main window, 'chat' the page of the engine. Empty means today's look.
function css({ theme: id, glow, motion, textSize }, where) {
  const t = Object.hasOwn(THEMES, id) && THEMES[id], out = []
  if (t && where === 'bar') out.push(`html:root:root:root${t.day ? '.light' : ':not(.light)'}{${palette(t, t.day ? LIGHT : DARK)};--bg:${t.side};--accent:${t.act};--fc:${t.act}}`, `html:root:root${t.day ? '.light' : ':not(.light)'} :is(header,body,header .brand){background:${t.side}}`)
  if (t && where === 'chat') {
    // Only while the page really is dark or light, as the theme needs it. A choice under Appearance goes first.
    const body = `body${t.day ? ':not([data-ds-dark-theme])' : '[data-ds-dark-theme]'}`, page = `:root:has(> ${body})`, scale = t.day ? LIGHT : DARK, lights = { '--fc-accent': t.act, '--fc-light': t.light }
    out.push(
      `${page}{${palette(t, scale)};${set(lights)}}`,
      `${body}{${set({ ...Object.fromEntries(engine().map(([k, v]) => [k, move(t, scale, v)])), ...lights, '--fc-sky': t.sky.join(','), '--dsw-alias-bg-base': t.bg, '--dsw-specific-bubble': t.bubble, '--dsw-menu-surface-fill': t.pop, '--dsw-specific-sidebar-fill': t.side, ...(t.day && { '--dsw-alias-state-error-primary': '#8f2828', '--dsw-alias-link': '#155b8a', '--shiki-token-comment': t.mut, '--shiki-token-string-expression': '#155636' }) })}}`,
      `${page} :is(.fc-pop,.fc-find > div,._62tZbq_surface > ._62tZbq_material){--fc-glass:${t.pop}!important}`,
      `${body} .hHd-Xa_root.hHd-Xa_root{--dsw-specific-sidebar-fill:${t.side};background:${t.side}!important}`,
    )
    // The app's own menus are dark on a light page too. In a light theme their colors turn around.
    if (t.day) out.push(`${page} .fc-pop{${palette(t, DARK)};color:${t.ink}}`)
  }
  if (where === 'chat' && ['work', 'off'].includes(glow)) out.push(`:root{--fc-glow:${glow}}${glow === 'work' ? "[data-phase='hero'] " : ''}:is(.fc-halo,.fc-edge){display:none}`) // Unseen, but it would go on moving.
  if (where === 'chat' && SIZES[textSize]) out.push(`body{--dsh-content-font-size:${SIZES[textSize]}px!important}`)
  if (motion === 'calm') out.push(`:root:root{${Object.entries(TIMES).map(([k, ms]) => `--fc-${k}:${ms * 1.4}ms`).join(';')};--fc-pace:1.4}`)
  // Next to nothing instead of nothing: the pages wait for the end of some movements.
  if (motion === 'off') out.push(':root{--fc-still:1}*,*::before,*::after,::backdrop{animation-duration:0.01ms!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0.01ms!important;transition-delay:0s!important;scroll-behavior:auto!important}')
  return out.filter(Boolean).join('\n')
}
// The frame that Windows draws around the app, and the first color before anything is drawn.
const frame = ({ theme: id }, day) => {
  const t = THEMES[id]
  return t && t.day === day ? { color: t.side, symbolColor: t.dim, page: t.bg } : day ? { color: '#f6f6f7', symbolColor: '#353536', page: '#f6f6f7' } : { color: '#161617', symbolColor: '#cccbd5', page: '#161617' }
}
const day = (id) => !!(Object.hasOwn(THEMES, id) && THEMES[id].day)
// Today's look needs no rules of its own. This is only its picture in Personalize.
const today = theme('FinalCommand', 'The look you know', false, '0f0f10 161617 161617 1b1b1c 242425 202021 303031 303031 383840 404041 aaaaaa bdbdbf dddddd f4f4f4 eeeeee ffffff', [bell(34, 40, 56, '255 255 255', 0.2), plain('#161617')])
const list = () => Object.entries({ today, ...THEMES }).map(([id, { name, note, sky, side, bg, card, edge, ink, mut, act, light }]) => ({ id, name, note, sky: sky.join(','), side, bg, card, edge, ink, mut, act, light }))
module.exports = { THEMES, css, frame, day, list }
