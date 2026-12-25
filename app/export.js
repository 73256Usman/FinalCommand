'use strict'
async function exportPanel() {
  let current,
    working = false
  const word = btn('Save Word', null, () => save('docx'))
  const pdf = btn('Save PDF', null, () => save('pdf'), 'primary')
  modal(
    'Export report',
    '<label>Report title<input id="reportTitle" maxlength="128" placeholder="Enter a title"></label><label>Report text<textarea rows="12" id="reportText" maxlength="65000" placeholder="Paste a draft here, or use the latest answer."></textarea></label><small id="reportHint" role="status">Opening this chat…</small><div class="reportNote">Use ## for headings and - for bullets. Each save makes a new file.</div>',
    [btn('Back', null, toolbox), word, pdf],
  )
  const title = $('reportTitle'),
    draft = $('reportText'),
    hint = $('reportHint')
  function valid() {
    return title.isConnected && $('dialog').open
  }
  function check() {
    word.disabled = pdf.disabled = working || !current || !title.value.trim() || !draft.value.trim()
  }
  title.oninput = draft.oninput = check
  check()
  try {
    current = await api.report({ type: 'load' })
    if (!valid()) return
    if (!draft.value) draft.value = current.answer
    hint.textContent = current.answer
      ? 'Latest answer from ' + current.project + '. Check figures and sources.'
      : 'Paste your text for ' + current.project + '.'
    check()
    title.focus()
  } catch (e) {
    hint.textContent = err(e)
  }
  async function save(format) {
    if (working || !current) return
    working = true
    check()
    try {
      const out = await api.report({
        type: 'export',
        sid: current.sid,
        title: title.value.trim(),
        body: draft.value.trim(),
        format,
      })
      if (!out.canceled) unsaved = false
      if (valid())
        hint.textContent = out.canceled
          ? 'Not saved. Your draft is still here.'
          : 'Saved ' + out.name + '  ·  ' + Math.ceil(out.size / 1024) + ' KB'
    } catch (e) {
      hint.textContent = err(e)
    } finally {
      working = false
      check()
    }
  }
}
