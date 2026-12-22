'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
const exe=path.resolve(__dirname,'../runtime/python/python.exe')
const base=path.resolve(__dirname,'../data')
fs.mkdirSync(base,{recursive:true})
const root=fs.mkdtempSync(path.join(base,'Python (module) '))
let passed=0
function run(args,enabled=true,ok=true,extra={}){
  const env={SystemRoot:process.env.SystemRoot,TEMP:root,TMP:root,...(enabled?{FC_PROJECT_PYTHON:'1'}:{}),...extra}
  const p=cp.spawnSync(exe,['-B',...args],{cwd:root,windowsHide:true,encoding:'utf8',env,timeout:12000})
  if(p.error)throw p.error
  if(ok){assert.equal(p.status,0,p.stderr);assert.equal(p.stdout.trim(),'project-import-ok')}
  else{assert.notEqual(p.status,0);assert.match(p.stderr,/No module named '?fc_qa_local'?/)}
  passed++
}
const program='import fc_qa_local\nprint(fc_qa_local.value)'
try{
  fs.writeFileSync(path.join(root,'fc_qa_local.py'),"value='project-import-ok'\n")
  fs.writeFileSync(path.join(root,'probe.py'),program)
  fs.writeFileSync(path.join(root,'json.py'),"raise RuntimeError('Shadowed stdlib')\n")
  fs.mkdirSync(path.join(root,'nested folder'))
  fs.writeFileSync(path.join(root,'nested folder','local_sibling.py'),"value='project-import-ok'\n")
  fs.writeFileSync(path.join(root,'nested folder','child.py'),program.replaceAll('fc_qa_local','local_sibling'))
  for(const args of [['-c',program],['probe.py'],['-m','fc_qa_local']]){
    if(args[0]!=='-m')run(args)
    run(args,false,false)
  }
  run(['-m','probe'])
  run(['nested folder/child.py'])
  run(['-c','import json\n'+program])
  for(const arg of ['-I','-BI','-P','-E','-S'])run([arg,'-c',program],true,false)
  run(['-c',program],true,false,{PYTHONSAFEPATH:'1'})
  console.log(passed+' portable Python import checks passed.')
} finally {
  const real=fs.realpathSync(root)
  if(path.dirname(real)!==fs.realpathSync(base) || !path.basename(real).startsWith('Python (module) ')) throw Error('Unexpected test location')
  fs.rmSync(real,{recursive:true,force:true})
}
