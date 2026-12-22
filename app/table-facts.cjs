'use strict'
// For an unambiguous missing-column question, cite the scanner's counts and row numbers.
// Never infer an ID from a sample or a previous answer. Leave complex analysis to the model.
function missing(intent, result) {
  if (!intent || intent.multiple || intent.select !== 'inspect_table' || result?.error || !result?.file)
    return
  const clean = (s) =>
    String(s)
      .toLowerCase()
      .replace(/[_-]/g, ' ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const q = ' ' + clean(intent.text.replace(result.file, '')) + ' '
  if (
    !/\b(?:missing|blank|empty|unassigned|no value|doesn t have|doesnt have|without|has no|have no|hasn t got)\b/.test(
      q,
    ) ||
    /\b(?:compare|difference|why|explain|summarize|analyse|analyze|export|calculate|fill|assign|replace|how to|filter|where|except|excluding|only include|greater|less than|format|sort|group|distinct|and also|per|each)\b/.test(
      q,
    )
  )
    return
  const headers = result.sample_including_header?.[0]
  if (
    !Array.isArray(headers) ||
    !Array.isArray(result.missing_by_column) ||
    !Array.isArray(result.missing_examples)
  )
    return
  const positions = headers
    .map((h, k) => [clean(h), k])
    .filter(
      ([h]) =>
        h.length >= 2 &&
        h.length <= 50 &&
        (q.includes(' ' + h + ' ') || q.includes(' ' + h + 's ')) &&
        !['id', 'ticket', 'case', 'item', 'row', 'record', 'index', 'no', 'sheet', 'name of'].includes(h),
    )
  const matches = positions.filter(
    ([h]) => !positions.some(([a]) => a !== h && (' ' + a + ' ').includes(' ' + h + ' ')),
  )
  if (matches.length !== 1 || headers.some((h, k) => k !== matches[0][1] && clean(h) === matches[0][0]))
    return
  const [label, k] = matches[0],
    column = String(headers[k])
  const count = result.missing_by_column[k],
    examples = result.missing_examples[k]
  if (
    !/^[\p{L}\p{N} _-]{1,60}$/u.test(column) ||
    !Array.isArray(examples) ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > result.data_rows
  )
    return
  if (!['owner', 'assignee'].includes(label) && /\bunassigned\b/.test(q)) return
  const list = examples.slice(0, 6).map(([n, id]) => {
    const row = 'row ' + n
    if (!id || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/.test(id) || /^(?:gh[pousr]_|github_pat_|sk-)/i.test(id))
      return row
    return id + ' (' + row + ')'
  })
  const resultLine =
    count === 0
      ? 'No blank values in ' + column + '.'
      : (count === 1 ? '1 row has ' : count + ' rows have ') +
        'a blank ' +
        column +
        ' field.' +
        (list.length
          ? ' ' + list.join(', ') + (count > list.length ? ' and ' + (count - list.length) + ' more.' : '.')
          : '')
  const labelFile = result.file.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/[\[\]<>*_~`]/g, '\\$&')
  return (
    resultLine +
    '\n\n' +
    labelFile +
    ' · ' +
    (result.worksheet ? 'first sheet, stored values · ' : '') +
    (result.truncated ? 'partial scan · ' : '') +
    result.data_rows +
    ' data ' +
    (result.data_rows === 1 ? 'row' : 'rows') +
    ' checked.'
  )
}
module.exports = { missing }
