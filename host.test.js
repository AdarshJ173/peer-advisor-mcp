import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'node:https'
import { createServer as portServer } from 'node:net'
import { execFileSync,spawn } from 'node:child_process'
import { readFileSync,mkdtempSync,writeFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createApp } from './app.js'
import { deviceCode } from './listener.js'

test('recognize only official device sign-in output',()=>{
  assert.equal(deviceCode('https://auth.openai.com/codex/device\n  TEST-ABCDE\n'),'TEST-ABCDE')
  assert.equal(deviceCode('TEST-ABCDE'),undefined)
})
test('private worker signs in, answers through HTTPS, resumes after restart and signs out', {timeout:30000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'hosted-'))
  const cert=join(dir,'cert.pem')
  const key=join(dir,'key.pem')
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'})
  const relay=createServer({cert:readFileSync(cert),key:readFileSync(key)}).listen(0,'127.0.0.1')
  await once(relay,'listening')
  const secret=randomBytes(32).toString('hex')
  const origin='https://127.0.0.1:'+relay.address().port
  const app=createApp(origin,secret)
  relay.on('request',app)
  const portCheck=portServer().listen(0,'127.0.0.1')
  await once(portCheck,'listening')
  const port=portCheck.address().port
  portCheck.close()
  const host='http://127.0.0.1:'+port
  const env={HOME:dir,PATH:dir+':'+process.env.PATH,CODEX_HOME:dir+'/profile',PORT:String(port),
    PEER_SECRET:secret,PEER_URL:origin+'/mcp',PUBLIC_URL:'https://worker.example.org',NODE_EXTRA_CA_CERTS:cert}
  writeFileSync(join(dir,'codex'),`#!/usr/bin/env node
const fs=require('fs')
const store=process.env.CODEX_HOME+'/fake'
if(process.env.PEER_SECRET) process.exit(2)
if(process.argv[2]==='logout') fs.unlinkSync(store)
else if(process.argv[2]==='exec') fs.writeFileSync(process.argv[process.argv.indexOf('-o')+1],'hello')
else if(process.argv[3]==='status'){
 if(!fs.existsSync(store)) process.exit(1)
 console.log('Logged in using ChatGPT')
}else{
 console.log('https://auth.openai.com/codex/device\\nTEST-ABCDE')
 setTimeout(()=>fs.writeFileSync(store,'yes'),900)
}
`,{mode:0o700})
  let child,cookie=''
  t.after(async()=>{
    child.kill()
    relay.close()
    relay.closeAllConnections()
    rmSync(dir,{recursive:true,force:true})
  })
  const post=(path,fields)=>fetch(host+path,{method:'POST',headers:{origin:env.PUBLIC_URL,cookie},body:new URLSearchParams(fields),redirect:'manual'})
  async function until(predicate) {
    for(let attempt=0;attempt<80;attempt++) {
      if(await predicate()) return
      await delay(100)
    }
    assert.fail('Expected state was not reached')
  }
  async function start() {
    child=spawn(process.execPath,['host.js'],{env,stdio:'inherit'})
    await until(()=>fetch(host+'/health').then(r=>r.ok).catch(()=>false))
    await delay(250)
    assert.equal((await fetch(host+'/status')).status,401)
    assert.equal((await post('/unlock',{secret:'wrong'})).status,403)
    const res=await post('/unlock',{secret})
    assert.equal(res.status,303)
    cookie=res.headers.get('set-cookie').split(';')[0]
  }
  const status=async()=> (await fetch(host+'/status',{headers:{cookie}})).json()
  await start()
  await until(async()=> (await status()).phase==='authorizing')
  assert.match(await (await fetch(host,{headers:{cookie}})).text(),/TEST-ABCDE/)
  assert.doesNotMatch(await (await fetch(host)).text(),/TEST-ABCDE/)
  await until(async()=> (await status()).phase==='listening')
  const {relay:makeRelay}=await import('./relay.js')
  const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js')
  const {Client}=await import('@modelcontextprotocol/sdk/client/index.js')
  const [a,b]=InMemoryTransport.createLinkedPair()
  const caller=new Client({name:'test',version:'1'})
  await Promise.all([caller.connect(a),makeRelay(app.locals.room).connect(b)])
  const res=await caller.callTool({name:'ask_codex',arguments:{question:'hi',seconds:4}})
  assert.equal(JSON.parse(res.content[0].text).advice,'hello')
  await caller.close()
  child.kill()
  await once(child,'exit')
  await start()
  await until(async()=> (await status()).phase==='listening')
  assert.equal((await post('/logout',{})).status,303)
  assert.equal((await status()).phase,'offline')
})
