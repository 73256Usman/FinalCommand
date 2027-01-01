// Only to compare, never to be merged. Wordings of the line for a name that the table does not hold: where the sum of everything stands, and what it is said to be.
'use strict'
const L = /^Looked up by the app for this question: nothing in the table is called "([^"]*)"( \([^)]*\))?\. Perhaps one of its names means the same, perhaps none\. Added up by the app, only ([^.]*)\. (By .*?)\. Everything together: ([\d.]+)\.$/
const way = (f) => (t, q) => { const m = L.exec(t || ''); if (!m) throw new Error('no such line: ' + t); const [, x, gloss = '', w, by, n] = m, how = new RegExp(`\\b(in|by|with) ${x}\\b`, 'i').exec(q)?.[1]; return f({ x, gloss, w, by, n, how, said: how ? `${how} ${x}` : x }) }
const same = 'Perhaps one of its names means the same, perhaps none.', for0 = 'Looked up by the app for this question:'
module.exports = {
  w1: (t) => t,
  w2: way(({ x, gloss, w, by, n }) => `${for0} nothing in the table is called "${x}"${gloss}. ${same} Added up by the app, only ${w}. ${by}. Everything ${w}, whatever it was for: ${n}.`),
  w3: way(({ x, gloss, w, by, n }) => `${for0} nothing in the table is called "${x}"${gloss}. ${same} Added up by the app, only ${w}. ${by}. Everything ${w}, whatever it was for or however it was paid: ${n}.`),
  w4: way(({ said, gloss, w, by, n }) => `${for0} the table does not say how much of it was "${said}"${gloss}. ${same} Added up by the app, all ${w}. ${by}. Everything together: ${n}.`),
  w5: way(({ x, gloss, w, by, n }) => `${for0} ${n} is everything ${w}, and nothing in the table is called "${x}"${gloss}. ${same} Added up by the app, only ${w}. ${by}.`),
  w6: way(({ x, gloss, w, by }) => `${for0} nothing in the table is called "${x}"${gloss}. ${same} Added up by the app, only ${w}. ${by}.`),
  c1: way(({ how, said, w, by, n }) => how && `${for0} the table does not say how much of it was "${said}". Added up by the app, all ${w}. ${by}. Everything together: ${n}.`),
  c2: way(({ how, said, w, by, n }) => how && `${for0} the table does not say what was "${said}". Added up by the app, everything ${w}: ${n}. ${by}.`),
  // Only for "going out": what it is, before the look at the names.
  g1: way(({ x, gloss, w, by, n }) => gloss && `${for0} nothing in the table is called "${x}". That is an evening in a restaurant, a cinema or a bar: perhaps one of its names is such a thing, perhaps none. Added up by the app, only ${w}. ${by}. Everything together: ${n}.`),
  g2: way(({ x, gloss, w, by, n }) => gloss && `${for0} nothing in the table is called "${x}". That is an evening in a restaurant, a cinema or a bar: perhaps one of its names is such a thing, perhaps none. Added up by the app, only ${w}. ${by}. Everything ${w}, whatever it was for: ${n}.`),
}
