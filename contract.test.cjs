const test = require('node:test')
const assert = require('node:assert/strict')
const {compare} = require('./engine.js')

test('values can change without changing the contract', () => {
  assert.deepEqual(compare({id: 1}, {id: 2}).changes, [])
})
test('removing a subtree reports one risk', () => {
  assert.equal(compare({user: {id: 1}}, {}).risks, 1)
})
test('changing an observed type is risky', () => {
  assert.equal(compare({id: 1}, {id: '1'}).risks, 1)
})
test('optional fields in arrays need review', () => {
  const result = compare([{id: 1}], [{id: 2}, {}])
  assert.equal(result.changes[0].reason, 'Missing in some objects')
  assert.equal(result.risks, 0)
})
test('adding a field is informational', () => {
  assert.equal(compare({}, {id: 1}).changes[0].risk, 'added')
})

test('read BOM-prefixed JSON through the CLI', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'diff-'))
  try {
    const file = path.join(dir, 'input.json')
    fs.writeFileSync(file, '\ufeff{"ok":true}')
    const output = require('node:child_process').execFileSync(process.execPath,
      [require.resolve('./engine.js'), file, file])
    assert.deepEqual(JSON.parse(output).changes, [])
  } finally { fs.rmSync(dir, {recursive:true, force:true}) }
})

test('strict CI flags partial fields but permits additions', () => {
  const fs = require('node:fs'), path = require('node:path')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'review-'))
  try {
    const paths = ['a','b'].map(name=>path.join(dir,name))
    fs.writeFileSync(paths[0],'[{"id":1}]')
    fs.writeFileSync(paths[1],'[{"id":2},{}]')
    const run = (...flags)=>require('node:child_process').spawnSync(process.execPath,
      [require.resolve('./engine.js'),...flags,...paths])
    assert.equal(run().status,0)
    assert.equal(run('--fail-on-review').status,1)
    fs.writeFileSync(paths[1],'[{"id":2,"new":true}]')
    assert.equal(run('--fail-on-review').status,0)
  } finally { fs.rmSync(dir,{recursive:true,force:true}) }
})

test('direct comparison rejects non-JSON values', () => {
  for (const value of [undefined, NaN, Infinity, 1n, new Date(), [undefined], {id:()=>1}])
    assert.throws(() => compare({},value), /Expected a JSON/)
  assert.deepEqual(compare({ok:true, n:null}, {ok:false,n:null}).changes, [])
})

test('strict review detects a drop in coverage for an already optional field', () => {
  const before = [{id:1}, {id:2}, {}];
  const after = [{id:1}, {}, {}];
  assert.deepEqual(compare(before, after).changes.map(({risk, path}) => [risk, path]),
    [['review', '/*/id']]);
  assert.deepEqual(compare(after, before).changes, []);
});

test('coverage counts only object parents, including in mixed arrays', () => {
  const result = compare([{id:1}, null], [null, {id:2}, {}, {}])
  const finding = result.changes.find(change => change.path === '/*/id')
  assert.deepEqual(finding.coverage, {
    before: {present:1, total:1}, after: {present:1, total:3}
  })
})

test('path contract checks required fields, mixed types and literal stars',()=>{
  const {profile,checkContract}=require('./engine.js')
  const data=profile([{id:1,'*':true},{id:'2'}])
  const errors=checkContract(data,{'/*/id':'number','/*/~2':'boolean','/*/x':'string'})
  assert.deepEqual(errors.map(e=>e.reason),['Unexpected type','Required field missing','Required field missing'])
  assert.deepEqual(checkContract(profile({'a/b':null}),{'/a~1b':'null'}),[])
  assert.throws(()=>checkContract(data,{'bad':'number'}))
  assert.throws(()=>checkContract(data,{'/id':'integer'}))
})

test('NDJSON profiles match arrays, reject invalid records and enforce CLI contract',async()=>{
  const {profile,profileLines}=require('./engine.js')
  const fs=require('node:fs'), path=require('node:path')
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'lines-'))
  const data=path.join(dir,'sample'), schema=path.join(dir,'contract')
  try {
    fs.writeFileSync(data,'\uFEFF{"id":1}\r\n\n{}\n')
    assert.deepEqual(await profileLines(data),profile([{id:1},{}]))
    fs.writeFileSync(schema,'{"/*/id":"number"}')
    const run=()=>require('node:child_process').spawnSync(process.execPath,
      [require.resolve('./engine.js'),'--ndjson','--schema',schema,data,data])
    assert.equal(run().status,1)
    fs.writeFileSync(data,'{"id":3}\n')
    assert.equal(run().status,0)
    fs.appendFileSync(data,'bad json')
    assert.equal(run().status,2)
    await assert.rejects(profileLines(data))
  } finally {fs.rmSync(dir,{recursive:true,force:true})}
})

test('timed comparison checks schema and omits response values',async()=>{
  const {check}=require('./timing.cjs')
  const url='https://example.org/'
  const fake=async()=>Response.json({id:'private-value'})
  const r=await check(url,{id:2},5000,fake)
  assert.equal(r.risks,1)
  assert.ok(!JSON.stringify(r).includes('private-value'))
  await assert.rejects(check(url,{},1,async()=>new Response('x',{status:503})))
  await assert.rejects(check(url,{},1,async()=>new Response('x'.repeat(1048577))))
  await assert.rejects(check('http://example.org',{},1,fake))
})
