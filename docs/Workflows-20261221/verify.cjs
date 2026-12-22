'use strict'
// Offline verification of the exported numbers. Does not open any chat, load
// a model or contact the network. Only the attached, unquoted CSVs are valid.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const read=f=>fs.readFileSync(path.join(__dirname,f),'utf8').replace(/^\uFEFF/,'').trim()
const records=f=>{
  const [header,...data]=read(f).split(/\r?\n/)
  const keys=header.split(',')
  return data.map(line=>{
    const values=line.split(',')
    assert.equal(values.length,keys.length)
    return Object.fromEntries(keys.map((key,i)=>[key,values[i]]))
  })
}
const n=s=>{assert.match(s,/^\d+$/);assert(Number.isSafeInteger(+s));return +s}
const sum=(data,k)=>data.reduce((v,r)=>v+n(r[k]),0)
const totals=(data,keys)=>keys.map(k=>sum(data,k))
const steps=records('steps.csv'), truth=JSON.parse(read('ground-truth.json')), report=records('scorecard.csv')
const groups=new Map()
const keys=['input','cached','generated','processed','calls']
for(const r of steps){
  assert.equal(n(r.input)+n(r.cached)+n(r.generated),n(r.processed))
  for(const k of [r.build+' '+r.model,r.session,r.session+' '+r.turn]){
    if(!groups.has(k))groups.set(k,[])
    groups.get(k).push(r)
  }
}
assert.equal(steps.length,120)
assert.equal(groups.size,Object.keys(truth).length)
for(const [k,rows] of groups)assert.deepEqual(totals(rows,keys),truth[k],k)
const most=Object.keys(truth).filter(k=>/^[A-Z] \d+$/.test(k)).sort((a,b)=>truth[b][3]-truth[a][3])[0]
console.log('Most expensive session and turn',most,'processed',truth[most][3],'generated',truth[most][2])
for(const m of ['Vector','Sentinel'])console.log(m,'old / new processed',truth['old '+m][3],truth['new '+m][3])
const files={A:'jobs15V',B:'jobs15S',C:'jobs16V',D:'jobs16S'}
const counts=new Map()
const cols=['new_input','cached_input','generated','processed','tool_calls_or_proposals']
for(const r of report){
  const seq=(counts.get(r.session)||0)+1
  assert.equal(n(r.turn),seq,r.session)
  counts.set(r.session,seq)
  assert.equal(n(r.new_input)+n(r.cached_input)+n(r.generated),n(r.processed))
  assert(n(r.elapsed_ms)>0 && n(r.model_steps)>0)
}
for(const k of Object.keys(files)) for(let t=1;t<=5;t++){
  const row=report.filter(r=>r.session===files[k] && n(r.turn)===t)
  assert.equal(row.length,1)
  assert.deepEqual(totals(row,cols),truth[k+' '+t])
}
const loads=records('loads.csv')
for(const session of ['A','B']){
  const get=m=>n(loads.find(r=>r.session===session&&r.profile===m).allocated_context_tokens)
  console.log('Session',session,'extra context with Vector',get('Vector')-get('Sentinel'))
}
for(const app of new Set(report.map(r=>r.app))){
  const rows=report.filter(r=>r.app===app)
  console.log(app,JSON.stringify({sessions:new Set(rows.map(x=>x.session)).size,turns:rows.length,
    ...Object.fromEntries(['model_steps',...cols].map(k=>[k,sum(rows,k)]))}))
}
const observations=JSON.parse(read('observations.json'))
const latest=report.filter(r=>/^(logs|live)25[VS]$/.test(r.session))
assert.equal(observations.length,12)
assert.equal(latest.length,12)
for(const r of latest){
  const match=observations.filter(x=>x.session===r.session&&x.turn===n(r.turn))
  assert.equal(match.length,1)
  const o=match[0]
  assert.equal(o.model,r.model)
  assert(o.sameChat&&o.workers===1&&o.headUnchanged&&o.questions===0)
  assert.equal(o.operations.length,n(r.tool_calls_or_proposals))
  assert.equal(o.operations.length,n(r.tool_results))
  if(o.session.startsWith('live')){
    const reading=o.turn===1?'2025-07 427.87 ppm':'2026-10 426.69 ppm'
    assert(o.operations.some(op=>op.reading===reading))
    assert(o.mentionsTicket)
    if(o.turn===2)assert(o.answerContainsBothReadings)
  }else if(o.turn===2){
    assert.deepEqual(o.operations.map(x=>x.tool),['github_account','github_repository'])
  }
}
console.log('Final series',latest.length,'turns,',sum(latest,'tool_results'),'matched tool results')
const suites=read('installed-checks.txt').split(/\r?\n/)
assert.equal(suites.length,24)
console.log('Installed checks',suites.slice(0,-1).reduce((a,s)=>a+n(s.split(' ')[1]),0))
console.log('Accounting checks passed. Task outcomes require evidence review.')
