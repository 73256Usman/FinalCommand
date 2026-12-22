'use strict'
// Only explicitly named inputs from the current user message can reach a helper.
// The model, previous turns, outputs, and untrusted pages cannot supply a different target.
const research = require('./research.cjs')
const catalog = {
  ...research.descriptions,
  ...require('./web-archive.cjs').desc,
  ...require('./quantitative.cjs').descriptions,
  ...require('./casebook.cjs').desc,
  compare_sources:
    'Compare up to two public sources with each other or a named local record. Each address requires review.',
  ocr_page: 'Read a scanned image or PDF page with Tesseract. English text only.',
  convert_document: 'Extract Markdown from a PowerPoint, Word, Excel or PDF file with MarkItDown.',
  bandit_review: 'Review a Python file with Bandit. Does not execute or modify it.',
  dependency_review: 'Review pinned Python or npm dependencies using OSV after approval.',
  code_symbols: 'Find Python classes and functions with Serena and Jedi without executing the project.',
  browser_check: 'Use Playwright on a temporary page preview. Optionally click one named button.',
  devtools_check: 'Inspect a temporary page snapshot and its console with Chrome DevTools.',
  github_activity: 'Read issues, pull requests or CI runs for a named GitHub repository after review.',
  library_docs: 'Look up current programming documentation with Context7 after review.',
}
const names = Object.keys(catalog)
function parse(text) {
  if (
    typeof text !== 'string' ||
    text.length > 540 ||
    /[\n\r\x00-\x08]|(?:^|\s)(?:\.\.[\\/]|[a-z]:[\\/]|\\\\)|\b(?:do n[o’']?t|dnt|don['’]?t|never|avoid|instead of|without|skip|stop|cancel|only explain|no tools|pretend|hypothetically|what if|how (?:do|can|would|should) i|(?:how (?:to|does)|what (?:does|is)) (?:a |the )?(?:serena|bandit|osv|tesseract|playwright|devtools|context7|markitdown))\b/i.test(
      text,
    )
  )
    return
  if (
    /\b(?:what happens if|just (?:tell|show|explain)|do not|no need|describe how|how to (?:use|run|install)|no (?:need|permission|scans?|network))\b/i.test(
      text,
    )
  )
    return
  const lab =
    require('./web-archive.cjs').parse(text) ||
    require('./quantitative.cjs').parse(text) ||
    require('./casebook.cjs').parse(text) ||
    research.parse(text)
  if (lab) return lab
  const s = text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  const files = [
    ...s.matchAll(
      /(?:^|[\s(])(?:"([^"<>\r\n]+?)"|'([^'<>\r\n]+?)'|\x60([^\x60<>\r\n]+?)\x60|([^\s()<>"'\x60]+?))(?=[.,?!]*(?:\s|$|\)))/g,
    ),
  ]
    .map((m) => m[1] || m[2] || m[3] || m[4])
    .filter(
      (x) =>
        /\.(?:png|jpe?g|webp|bmp|tiff?|docx|pptx|xlsx|pdf|py|html?|txt|json|csv|tsv|md)$/i.test(x) &&
        !/^https?:/i.test(x),
    )
  const urls = s.match(/https:\/\/[^\s'"<>\x60]+/gi) || []
  if (
    files.length <= 1 &&
    urls.length <= 2 &&
    urls.length > 0 &&
    files.length + urls.length >= 2 &&
    (!files.length || /\.(?:txt|md|csv|tsv)$/i.test(files[0])) &&
    /\b(?:compare|double[- ]check|cross[- ]check|match(?:es)?|verify|agree|consistent|discrepanc(?:y|ies)|check (?:against|both))\b/i.test(
      s,
    ) &&
    !/\b(?:write|edit|delete|upload|send|publish|post|save|execute|run|install|sign in|login|push|clone)\b/i.test(
      s.replace(/https:\/\/\S+/gi, ''),
    )
  ) {
    return {
      name: 'compare_sources',
      file: files[0],
      urls: urls.map((u) => u.replace(/[.,!;?:)\]]+$/, '')),
      question: s
        .replace(/https:\/\/\S+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    }
  }
  if (files.length > 1 || urls.length > 1) return
  const file = files[0]
  const page = Number(s.match(/\b(?:page|part|section)\s*#?\s*(\d+)\b/i)?.[1] || '1')
  const local = (name) => ({ name, file, page })
  if (
    /\b(?:playwright|browser_check|chrome devtools|devtools(?:_check)?|browser (?:preview|test))\b/i.test(s)
  ) {
    const dev = /\bdevtools(?:_check)?\b/i.test(s)
    if ((!file || !/\.html?$/i.test(file)) && !urls.length) return
    if (file && urls.length) return
    const button = s.match(/\b(?:click|press|tap)(?: on)?(?: the)?(?: button)?\s+["']([^"']{1,84})["']/i)?.[1]
    return {
      name: dev ? 'devtools_check' : 'browser_check',
      file,
      url: urls[0]?.replace(/[.?!,]+$/, ''),
      button,
      invalidClick: /\b(?:click|tap|press)\b/i.test(s) && (!button || dev),
    }
  }
  if (file && !urls.length) {
    if (
      /\b(?:ocr|ocr_page|tesseract|scan(?:ned)?|extract text|read (?:the )?(?:text|image)|what does .+ say)\b/i.test(
        s,
      ) &&
      /\.(?:png|webp|bmp|tiff?|jpe?g|pdf)$/i.test(file)
    )
      return local('ocr_page')
    if (
      /\.(?:pptx|xlsx|pdf|docx)$/i.test(file) &&
      (/\b(?:markitdown|markdown|convert_document)\b/i.test(s) ||
        (/\.pptx$/i.test(file) &&
          /\b(?:read|extract|summari[sz]e|review|about|slides?|tell|show)\b/i.test(s)))
    )
      return local('convert_document')
    if (/\.py$/i.test(file) && /\b(?:bandit(?:_review)?|security (?:check|review)|audit)\b/i.test(s))
      return local('bandit_review')
    if (
      /\.py$/i.test(file) &&
      /\b(?:serena|symbols?|classes|methods|functions|code_symbols|outline)\b/i.test(s)
    )
      return local('code_symbols')
    if (
      /(?:^|[\\/])(?:requirements\.txt|package-lock\.json)$/i.test(file) &&
      /\b(?:osv|dependenc(?:y|ies)|dependency_review|advisories)\b/i.test(s)
    )
      return local('dependency_review')
  }
  if (
    /\b(?:github|github_activity)\b/i.test(s) &&
    !file &&
    /\b(?:show|list|read|check|get|latest|recent|open|status|show me|fetch|github_activity)\b/i.test(s)
  ) {
    const matches = [
      ...s.matchAll(
        /(?:https:\/\/github\.com\/|(?:^|\s))([a-z0-9][a-z0-9-]{0,38}\/[\w.-]{1,100})(?=[\s?.,!/]|$)/gi,
      ),
    ]
    if (matches.length !== 1) return
    const repository = matches[0][1].replace(/\.$/, '').replace(/\.git$/i, '')
    const action = /\b(?:ci|runs?|workflows?|builds?|actions)\b/i.test(s)
      ? 'runs'
      : /\b(?:pull requests?|prs?)\b/i.test(s)
        ? 'pulls'
        : /\bissues?\b/i.test(s)
          ? 'issues'
          : null
    if (action && !/\b(?:push|commit|merge|delete|edit|close|change|post|create)\b/i.test(s))
      return { name: 'github_activity', repository, action }
  }
  if (!file && !urls.length && /\b(?:context7|library_docs)\b/i.test(s)) {
    const match = s.match(
      /\b(?:context7|library_docs)\s*[:,-]?\s*(?:(?:to )?(?:look up|find|check|get|search|read|show) )?(?:the )?(?:(?:documentation|docs) )?(?:(?:for|on|about) )?([@a-z0-9][a-z0-9._/@+-]{0,65})\b([^\n]{0,170})$/i,
    )
    if (
      match &&
      !/^(?:please|me|docs|documentation|find|for|what|how|to|the|a|about|with|it|and|on|can|is|does)$/i.test(
        match[1],
      ) &&
      !/https?:|[\\:=]|@[^/ ]+\.|[\w-]{36}|(?:password|secret|token|key|bearer|private|\.env)\b/i.test(
        match[1] + match[2],
      )
    )
      return { name: 'library_docs', library: match[1], query: (match[1] + match[2]).trim() }
  }
}
module.exports = { names, catalog, parse }
