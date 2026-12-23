/* global api, esc, err, modal, btn, hide, toast, $ */
// "Report a problem": the person sees every word first, and only they can send it, on GitHub.
;(() => {
  const mark = $('problemBtn'), start = $('tellBtn')
  window.paintProblem = (s) => {
    if (mark.hidden === !!s.problem) mark.hidden = !s.problem
    start.hidden = !s.error
  }
  async function open() {
    let text
    try { text = await api.problem('text') } catch (e) { return toast(err(e)) }
    modal(
      'Report a problem',
      '<div id="tell"><label for="tellWords">What happened?</label><textarea id="tellWords" rows="3" maxlength="2000" placeholder="What did you do, and what went wrong?"></textarea>' +
        '<label for="tellText">What the app adds</label><textarea id="tellText" rows="11" spellcheck="false">' + esc(text) + '</textarea>' +
        '<small>Your chats, files, folders and names are left out. You can change or delete anything here. GitHub opens with this text, and nothing is sent until you press the button there. Reports are public and need a free GitHub account.</small></div>',
      [btn('Cancel', null, hide), btn('Copy', null, async () => {
        await api.copy([$('tellWords').value.trim(), $('tellText').value.trim()].filter(Boolean).join('\n\n'))
        toast('Copied.')
      }), btn('Continue on GitHub', null, async () => {
        try {
          await api.problem('open', $('tellWords').value, $('tellText').value)
          hide()
        } catch (e) { toast(err(e)) }
      }, 'primary')],
    )
    $('tellWords').focus()
    void api.problem('seen').catch(() => {})
  }
  window.openProblem = mark.onclick = start.onclick = open
})()
