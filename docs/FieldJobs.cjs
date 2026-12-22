'use strict'
// Hard jobs, one for each field: accounting, finance, computer science, mathematics, physics, engineering.
// Every job holds rules hidden in long documents, dirty data, traps and results that build on each other.
// The numbers come from a seed: FC_FIELD_SEED=123 node docs/RealModelBench.cjs "field physics". A seed that no run has
// used before gives a first contact score. Only the final files count, and each point is checked against the truth.
const path = require('node:path')
const { digest } = require('./StressJobs.cjs')
const FIELDS = { ...require('./FieldMoney.cjs'), ...require('./FieldScience.cjs') }
const JOBS = Object.fromEntries(Object.entries(FIELDS).map(([name, job]) => [name, {
  domain: job.domain, files: {}, limit: 3600000, ask: job.ask,
  build: async (cwd) => { const T = await job.build(cwd); return { T, was: digest(path.join(cwd, job.keep)) } },
  check: async ({ cwd, answer, built }) => {
    const tests = job.tests({ cwd, built: built.T, answer }), missing = {}
    for (const [n, f] of Object.entries(tests)) try { await f() } catch (e) { missing[n] = String(e.message).replaceAll(cwd, '').slice(0, 260) || 'failed' }
    if (digest(path.join(cwd, job.keep)) !== built.was) missing.input = 'a file was changed'
    const all = Object.keys(tests).length + 1, bad = Object.keys(missing).length
    return { pass: !bad, score: `${all - bad}/${all}`, missing }
  },
}]))
module.exports = { JOBS, FIELDS }
