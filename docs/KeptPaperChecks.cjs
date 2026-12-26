'use strict'
// The same as KeptBookChecks for Word and PowerPoint files, on its own because both take a while.
process.env.FC_PART = 'papers'
require('./SheetIssueChecks.cjs')
