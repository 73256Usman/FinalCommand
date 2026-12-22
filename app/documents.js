'use strict'
// Read only a selected page. Keep the source local until the user attaches an excerpt.
async function readPdf(source) {
  let task,
    doc,
    n = 1,
    busy = false,
    dead = false,
    caption = ''
  const back = btn('Previous', null, () => show(n - 1))
  const next = btn('Next', null, () => show(n + 1))
  const asImage = btn('Attach page', null, () => attach(true), 'primary')
  const asText = btn('Add text', null, () => attach(false))
  modal(
    'Read a PDF',
    '<div class="pdfBody"><label class="choosePDF">Choose a local PDF<input type="file" id="pdfFile" accept="application/pdf,.pdf"></label><div class="pdfBar"><span id="pdfStatus" role="status">Select a file up to 45 MB.</span><label>Page <input type="number" value="1" min="1" id="pdfPage" disabled></label></div><canvas id="pdfView" hidden></canvas><textarea id="pdfText" hidden maxlength="9000" rows="5" aria-label="Selected page text"></textarea><small>Use Attach page for scans or diagrams. Use Add text for an editable excerpt. Review before sending.</small></div>',
    [back, next, asText, asImage],
  )
  const file = $('pdfFile'),
    page = $('pdfPage'),
    status = $('pdfStatus'),
    canvas = $('pdfView'),
    field = $('pdfText')
  const alive = () => !dead && canvas.isConnected
  const dispose = () => {
    dead = true
    task?.destroy().catch(() => {})
    canvas.width = canvas.height = 0
  }
  $('dialog').addEventListener('close', dispose, { once: true })
  function buttons() {
    file.disabled = busy
    page.disabled = !doc || busy
    back.disabled = busy || !doc || n === 1
    next.disabled = busy || !doc || n >= doc.numPages
    asText.disabled = busy || !field.value.trim()
    asImage.disabled = busy || canvas.hidden
  }
  async function show(k) {
    if (busy || !doc) return
    n = Number.isInteger(k) && k > 0 && k <= doc.numPages ? k : n
    page.value = n
    busy = true
    field.value = ''
    canvas.hidden = field.hidden = true
    buttons()
    try {
      status.textContent = 'Opening page ' + n + '…'
      const p = await doc.getPage(n)
      if (!alive()) return
      const viewport = p.getViewport({ scale: 1 }),
        max = Math.max(viewport.width, viewport.height)
      if (!Number.isFinite(max) || max <= 0) throw Error('Page size is not supported.')
      const fit = p.getViewport({ scale: Math.min(3, 1450 / max) })
      canvas.width = Math.ceil(fit.width)
      canvas.height = Math.ceil(fit.height)
      await p.render({ canvasContext: canvas.getContext('2d'), viewport: fit }).promise
      if (!alive()) return
      canvas.hidden = false
      const text = (await p.getTextContent()).items
        .map((i) => (i.str || '') + (i.hasEOL ? '\n' : ' '))
        .join('')
        .trim()
      field.value = text.slice(0, 9000)
      field.hidden = !text
      status.textContent =
        'Page ' +
        n +
        ' of ' +
        doc.numPages +
        (text.length > 9000
          ? ' · First 9,000 characters'
          : !text
            ? ' · Image only'
            : ' · ' + text.length.toLocaleString() + ' characters')
      p.cleanup()
    } catch (e) {
      status.textContent = 'Could not render this page. ' + e.message.slice(0, 110)
    } finally {
      busy = false
      buttons()
    }
  }
  async function open(f) {
    if (!f || busy) return
    canvas.hidden = field.hidden = true
    field.value = ''
    busy = true
    status.textContent = 'Opening…'
    buttons()
    try {
      if (task) await task.destroy()
      doc = null
      if (f.size > 45 * 1024 ** 2) throw Error('Split large documents into files under 45 MB.')
      const pdf = await import('./vendor/pdf.min.mjs')
      pdf.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs'
      caption = f.name.replace(/[\r\n<>]/g, ' ').slice(0, 110)
      task = pdf.getDocument({
        data: new Uint8Array(await f.arrayBuffer()),
        isEvalSupported: false,
        useSystemFonts: true,
        disableFontFace: true,
        stopAtErrors: true,
        maxImageSize: 24000000,
      })
      doc = await task.promise
      if (!alive()) return
      page.max = doc.numPages
      busy = false
      await show(1)
    } catch (e) {
      status.textContent =
        e.name === 'PasswordException' ? 'Open an unlocked copy of this document.' : e.message.slice(0, 160)
    } finally {
      busy = false
      buttons()
    }
  }
  async function attach(image) {
    if (busy || !doc) return
    busy = true
    buttons()
    try {
      await api.insertDocument(
        image
          ? { image: canvas.toDataURL('image/jpeg', 0.92), name: 'page-' + n + '.jpg' }
          : {
              text:
                '\n[Source excerpt from ' +
                caption +
                ', page ' +
                n +
                ']\n' +
                field.value.trim() +
                '\n[End of excerpt]\n',
            },
      )
      hide()
    } catch (e) {
      status.textContent = err(e)
    } finally {
      busy = false
      buttons()
    }
  }
  file.onchange = () => open(file.files[0])
  field.oninput = buttons
  page.onchange = () => show(Number(page.value))
  page.onkeydown = (e) => {
    if (e.key === 'Enter') show(Number(page.value))
  }
  buttons()
  if (source) await open(new File([source.bytes], source.name, { type: 'application/pdf' }))
}
api.onPDF((source) => readPdf(source))
