'use strict'
// "Fix this sheet", "put the result in A6:C6 and save the finished workbook": the person has a workbook and wants it back changed. A step that
// makes a new file gave them two rows of its own instead, and everything that had been in the workbook was gone.
const fs = require('node:fs'), path = require('node:path')
const BOOK = String.raw`(?:work ?books?|spread ?sheets?|(?:work)?sheets?|excel(?: files?)?|templates?|trackers?|[\w-]*\.xls[xm])`, PART = String.raw`(?:columns?|rows?|cells?|tables?|tabs?|files?|headers?|headings?|formulas?|duplicates?|totals?)`
const THE = String.raw`(?:the|this|that|these|those|my|our|its|attached|uploaded)\s+(?:(?!(?:to|into|in|on|as|from|for|with|and|or|an?)\s)[\w.'’-]+\s+){0,4}?`, CELL = String.raw`(?:(?:'[^'\n]{1,31}'|[\w]{1,31})!)?\$?[A-Z]{1,3}\$?\d{1,7}(?::\$?[A-Z]{1,3}\$?\d{1,7})?\b`
const DO = String.raw`\b(?:chang|edit|updat|modif|fix|repair|correct|adjust|sort|re-?order|re-?arrang|fill|complet|clean|tidy|format|delet|remov|clear|renam|replac|highlight|extend)(?:e|y)?\b`, INTO = String.raw`\b(?:add|append|insert|put|enter|write|apply)\b(?!\s+up\b)[^.!?;\n]{0,80}?\b(?:to|in|into|on)\s+`
const WHOLE = new RegExp(`${DO}[^.!?;\\n]{0,60}?\\b${THE}${BOOK}(?![\\w-])|${INTO}${THE}${BOOK}(?![\\w-])`, 'i')
const RESULT = new RegExp(String.raw`\b(?:put|write|place|enter|apply|insert)\s+(?:the\s+|your\s+|all\s+)*(?:results?|outputs?|answers?|values?|formulas?)\s+(?:in|into|to|at)\s+(?:(?:the\s+)?(?:cells?|range)\s+)?` + CELL, 'i')
const SOME = new RegExp(`${DO}[^.!?;\\n]{0,60}?\\b(?:${THE}${PART}\\b|(?:columns?|rows?|cells?)\\s+[A-Z\\d]{1,7}\\b)|${INTO}(?:${THE}${PART}\\b|columns?\\s+[A-Z]{1,3}\\b)|\\b(?:save|return|send back|export)\\b[^.!?;\\n]{0,20}\\b(?:finished|updated|edited|changed|modified|sorted|corrected|fixed|completed|filled|cleaned)\\b`, 'i')
// "Create a new Excel summary from it" is a file of its own. "Make a copy of the workbook" is none.
const NEW = /\b(?:create|make|build|generate|prepare|produce|draft|design|compile|assemble|give me|get me|need|want)\s+(?:me\s+|us\s+)?(?:a|an|another|one|new)\s+(?!(?:[\w-]+\s+){0,3}?(?:copy|version)\b)(?:[\w'’-]+,?\s+){0,6}?(?:excel|xlsx|spread ?sheet|work ?book)\b|\b(?:in|into)\s+(?:a|an|another|one)\s+(?:(?:new|separate|clean|single)\s+)?(?:[\w-]+\s+){0,2}?(?:excel|xlsx|spread ?sheet|work ?book)\b/i
// "Make budget.xlsx and add a chart to the workbook" speaks of the one that is made there.
const NAMED = /\b(?:create|make|build|generate|prepare|produce)\s+(?:me\s+|us\s+)?[\w-]+\.xls[xm]\b|\b(?:put|turn|convert|combine|merge|collect|copy)\b[^.!?;\n]{0,60}(?:\.\w+\s+)?\b(?:in|into)\s+[\w-]+\.xls[xm]\b/i
// "Modify this spreadsheet, create a new tab" can only be done in the file. A script that printed the tab was told as the finished workbook (issue 225).
const SAVES = /\b(?:save|export|store|return|send back)\b[^!?;\n]{0,80}?(?:\.xls[xm]\b|\b(?:excel|xlsx|work ?book|spread ?sheet)\b)|\b(?:add|create|insert|make|build|rename)\s+(?:me\s+|us\s+)?(?:(?:an?|the|another|one|two|three|this|that)\s+)?(?:(?:new|first|second|third|separate|extra|additional|other|summary)\s+)*(?:tabs?|(?:work)?sheets?)\b(?!\s+of\s+paper)/i
const LEAVES = /\b(?:do not|don['’]?t|dont|never|without|instead of|rather than)\b[^.,;!?\n]*/gi
function changes(ask) {
  const said = String(ask || '').slice(0, 40000).replace(LEAVES, ' ')
  if (NAMED.test(said)) return false
  return WHOLE.test(said) || RESULT.test(said) || (SOME.test(said) && !NEW.test(said))
}
// The attached workbooks that the request wants to have changed, each with what a script opens it by, or null.
// more.copies: where the app keeps them, { name, file }. more.other: something else is to be made as well, such as a PDF.
function wanted(ask, excel, attached, tables, folder, more = {}) {
  const names = [...new Set((attached || []).filter((n) => /\.xls[xm]$/i.test(n || '')))]
  if (!names.length) return null
  // "Update sales.xlsx" means the attached one as well.
  const said = names.reduce((s, n) => s.replaceAll(n, 'the attached workbook'), String(ask || ''))
  if (!((excel || SAVES.test(said)) && changes(said)) && !filled(said, names, attached, more)) return null
  // A file of that name in the project is another one. Then the script needs the place of the copy.
  return names.slice(0, 6).map((name) => ({ name, opens: fs.existsSync(path.join(folder || '.', name)) ? tables?.find((t) => t.name === name)?.file || '' : name }))
}
// "Do D4 to D15 please, values only" (issue 408). A new workbook is no change of this one, and beside other files "this list" can be one of those.
function filled(said, names, attached, { copies = [], other = false } = {}) {
  if (NAMED.test(said) || NEW.test(said)) return false
  const only = !other && names.length === new Set(attached).size && !/\b[\w-]+\.(?!com\b|org\b|net\b)[a-z]\w{1,4}\b|https?:/i.test(said), { asked, reader } = require('./cells-asked.cjs')
  return asked(said, { only, open: names.length === 1 ? reader(copies.find((c) => c.name === names[0])?.file) : undefined })
}
function way(books) {
  const many = books.length > 1, macros = books.some((b) => /\.xlsm$/i.test(b.name))
  return `The person wants the attached workbook ${books.map((b) => JSON.stringify(b.name)).join(' or ')} back with the changes of the request${many ? ', whichever of them it means' : ''}, so open it and change it with run_python and openpyxl. Never use doc_analytics build_spreadsheet for it: that makes a new workbook, and everything the person has in theirs would be missing. First print the names of the sheets and the rows with their cell addresses: ${books.map((b) => (b.opens ? `openpyxl.load_workbook(${JSON.stringify(b.opens.replaceAll('\\', '/'))})` : `openpyxl.load_workbook(...) with the readOnlyCopy of ${b.name}`)).join(', ')}. With data_only=True it shows the results of formulas, but never save that one. Then change only the cells that the request is about, on the sheet where they stand, and save the workbook in the project folder under a short clear name. A formula is the text that begins with =, never with the name of its cell in front. Every other sheet, cell and format stays as it is.${macros ? ' Its macros only stay with keep_vba=True and a name that ends in .xlsm.' : ''}`
}
module.exports = { wanted, changes, way }
