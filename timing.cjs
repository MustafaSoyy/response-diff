// Record one public JSON GET at a time. No cookies, redirects or saved bodies.
const {compare}=require('./engine.js')
async function sample(url, get=fetch){
  const target=new URL(url)
  if(target.protocol!=='https:'||target.username||target.password)throw Error('Use HTTPS without credentials')
  const start=performance.now()
  const response=await get(target,{redirect:'error',signal:AbortSignal.timeout(5000)})
  if(!response.ok)throw Error('HTTP '+response.status)
  let size=0
  const chunks=[]
  for await(const part of response.body){
    size+=part.length
    if(size>1048576)throw Error('Response exceeds 1 MiB')
    chunks.push(part)
  }
  const ms=Math.round(performance.now()-start)
  return {ms,size,data:JSON.parse(Buffer.concat(chunks).toString())}
}
async function check(url,baseline,budget,get){
  if(!Number.isFinite(budget)||budget<=0)throw Error('Expected a positive latency budget')
  const {ms,size,data}=await sample(url,get)
  const report=compare(baseline,data)
  return {ms,size,overBudget:ms>budget,...report}
}
module.exports={check}
if(require.main===module){
  const [url,file,limit='1500']=process.argv.slice(2)
  Promise.resolve().then(()=>check(url,JSON.parse(require('fs').readFileSync(file,'utf8')),Number(limit)))
    .then(r=>{console.log(JSON.stringify(r,null,2));process.exitCode=r.overBudget||r.risks?1:0})
    .catch(()=>{console.error('Check URL, response, time limit and baseline JSON.');process.exitCode=2})
}
