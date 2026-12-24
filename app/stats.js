/* global api, esc, err, modal, toast, $ */
// The stats page: lifetime numbers, a calendar of active days, and the speed on each device.
;(() => {
  const DAY = 86400000
  const short = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1) + 'K' : Math.round(n).toLocaleString())
  const time = (ms) => {
    const m = Math.round(ms / 60000)
    return m < 1 ? (ms > 0 ? 'Under 1 min' : '0 min') : m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'
  }
  const many = (n, one, more) => n.toLocaleString() + ' ' + (n === 1 ? one : more)
  const key = (at) => new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const words = (day, how) => new Date(day + 'T12:00').toLocaleDateString(undefined, how)
  // What the model calls a tool is not what a person would call it.
  const plain = (name) => name.replace(/^mcp__\w+?__/, '').replace(/[_.-]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

  function tiles(s) {
    const t = (label, value, note) => `<div class="st-tile"><small>${label}</small><b>${esc(value)}</b><em>${esc(note)}</em></div>`
    return (
      '<div class="st-tiles">' +
      t('Tokens', short(s.tokens), `${short(s.read)} read, ${short(s.write)} written`) +
      t('Work time', time(s.workMs), `on ${many(s.activeDays, 'day', 'days')}`) +
      t('Jobs finished', s.jobs.toLocaleString(), s.failed ? `${s.failed.toLocaleString()} stopped with an error` : 'none stopped with an error') +
      t('Days in a row', s.streak.toLocaleString(), `counting since ${words(s.since, { day: 'numeric', month: 'long', year: 'numeric' })}`) +
      '</div>'
    )
  }
  // One square per day, one column per week, the last 26 weeks. The middle of the used days sets the steps,
  // so one very busy day does not make all others look empty.
  function calendar(days) {
    const used = Object.values(days).map((d) => d.tokens).filter(Boolean).sort((a, b) => a - b)
    const at = (p) => used[Math.min(used.length - 1, Math.floor(used.length * p))] || 0
    const steps = [at(0.25), at(0.5), at(0.75)]
    const now = new Date()
    now.setHours(12, 0, 0, 0)
    const first = now.getTime() - (25 * 7 + ((now.getDay() + 6) % 7)) * DAY
    let cells = '', months = '', last = -1
    for (let w = 0; w < 26; w++) {
      const month = new Date(first + w * 7 * DAY).getMonth()
      months += `<span>${month !== last && w < 25 ? new Date(first + w * 7 * DAY).toLocaleDateString(undefined, { month: 'short' }) : ''}</span>`
      last = month
      for (let d = 0; d < 7; d++) {
        const day = first + (w * 7 + d) * DAY
        if (day > now.getTime() + DAY / 2) { cells += '<i class="none"></i>'; continue }
        const k = key(day), x = days[k]
        const step = x?.tokens ? 1 + steps.filter((v) => x.tokens > v).length : 0
        const say = words(k, { weekday: 'long', day: 'numeric', month: 'long' }) + (x?.tokens ? `<br><b>${short(x.tokens)} tokens</b><br>${time(x.workMs)}, ${many(x.jobs, 'job', 'jobs')} finished` : '<br>No activity')
        cells += `<i class="s${step}" data-tip="${esc(say)}"></i>`
      }
    }
    return `<section><h3>Active days</h3><div class="st-cal"><div class="st-months">${months}</div><div class="st-days">${cells}</div></div><div class="st-key"><span>Less</span><i class="s0"></i><i class="s1"></i><i class="s2"></i><i class="s3"></i><i class="s4"></i><span>More tokens</span></div></section>`
  }
  function bars(title, rows, empty) {
    const top = Math.max(1, ...rows.map((r) => r.value))
    return `<section><h3>${title}</h3>${
      rows.length
        ? '<div class="st-bars">' + rows.map((r) => `<div data-tip="${esc(r.tip)}"><span>${esc(r.name)}</span><u><s style="--w:${Math.max(0.01, r.value / top)}"></s></u><b>${esc(r.show)}</b></div>`).join('') + '</div>'
        : `<p class="st-empty">${empty}</p>`
    }</section>`
  }
  function speeds(rows) {
    if (!rows.length) return ''
    const n = (x) => (x ? Math.round(x).toLocaleString() : 'not measured')
    return (
      '<section><h3>Speed on each device</h3><table class="st-speed"><thead><tr><th>Device</th><th>Model</th><th>Reads</th><th>Writes</th></tr></thead><tbody>' +
      rows.map((r) => `<tr><td>${esc(r.device)}</td><td>${esc(r.model)}</td><td>${n(r.read)}</td><td>${n(r.write)}</td></tr>`).join('') +
      '</tbody></table><small class="st-note">Tokens per second.</small></section>'
    )
  }
  function tips(root) {
    const tip = document.createElement('div')
    tip.className = 'st-tip'
    tip.hidden = true
    root.append(tip)
    root.addEventListener('pointermove', (e) => {
      const on = e.target.closest?.('[data-tip]')
      tip.hidden = !on
      if (!on) return
      if (tip.innerHTML !== on.dataset.tip) tip.innerHTML = on.dataset.tip
      const box = root.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top
      tip.style.transform = `translate(${Math.max(0, Math.min(box.width - tip.offsetWidth, x - tip.offsetWidth / 2))}px, ${y > tip.offsetHeight + 14 ? y - tip.offsetHeight - 12 : y + 18}px)`
    })
    root.addEventListener('pointerleave', () => (tip.hidden = true))
  }
  window.showStats = async () => {
    let s
    try {
      s = await api.stats()
    } catch (e) {
      return toast(err(e))
    }
    if (!s.tokens)
      return modal('Stats', '<div class="st-page"><p class="st-first">Nothing counted yet</p><p class="st-empty">Ask something or start a job, and your numbers appear here. Only numbers are kept, and only on this drive.</p></div>', [], 'Stats')
    const models = s.models.slice(0, 6).map((m) => ({ name: m.name, value: m.read + m.write, show: short(m.read + m.write), tip: `<b>${esc(m.name)}</b><br>${short(m.read)} tokens read, ${short(m.write)} written<br>${time(m.ms)} of computing on ${many(m.days, 'day', 'days')}` }))
    const tools = s.tools.slice(0, 8).map((t) => ({ name: plain(t.name), value: t.count, show: t.count.toLocaleString(), tip: `<b>${esc(plain(t.name))}</b><br>used ${many(t.count, 'time', 'times')}` }))
    modal(
      'Stats',
      `<div class="st-page">${tiles(s)}${calendar(s.days)}<div class="st-two">${bars(s.favorite && s.models.length > 1 ? `Models, most used: ${esc(s.favorite)}` : 'Models', models, '')}${bars('Tools used most', tools, 'No tools used yet.')}</div>${speeds(s.speeds || [])}<small class="st-note">Counted on this drive only. Never any text from a chat.</small></div>`, [],
      'Stats',
    )
    tips($('panel').querySelector('.st-page'))
  }
})()
