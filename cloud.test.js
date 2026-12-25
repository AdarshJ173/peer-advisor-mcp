import {codexWorkerToken} from './worker-token.js'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createApp } from './app.js'

async function fixture(t, wakeClaude, directory) {
  const secret = randomBytes(32).toString('hex')
  const server = createServer().listen(0, '127.0.0.1')
  await once(server,'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  let app = createApp(origin, secret, wakeClaude, directory)
  server.on('request',(req,res)=>app(req,res))
  function restart(key=secret) {
    app.locals.closeAuth()
    app = createApp(origin, key, wakeClaude, directory)
  }
  const clients = []
  t.after(async () => {
    await Promise.all(clients.map(client => client.close()))
    server.close()
    server.closeAllConnections()
    app.locals.closeAuth()
    if (directory) rmSync(directory,{force:true,recursive:true})
  })
  async function connect(token = secret) {
    const client = new Client({name:'cloud-test',version:'1'})
    await client.connect(new StreamableHTTPClientTransport(new URL(origin+'/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer '+token } }
    }))
    clients.push(client)
    return client
  }
  return { origin, secret, connect, restart }
}

test('OAuth discovery, registration, owner consent, PKCE, code replay and rotation', async t => {
  const directory=mkdtempSync(join(tmpdir(),'oauth-'))
  const { origin, secret, connect, restart } = await fixture(t,undefined,directory)
  const resource = origin + '/mcp'
  const denied = await fetch(resource,{method:'POST'})
  assert.equal(denied.status,401)
  const metadata = denied.headers.get('www-authenticate').match(/resource_metadata="([^"]+)"/)[1]
  assert.equal((await (await fetch(metadata)).json()).resource,resource)
  const meta = await (await fetch(origin+'/.well-known/oauth-authorization-server')).json()
  const redirect_uri = 'https://example.org/callback'
  const registration = await fetch(meta.registration_endpoint,{method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({redirect_uris:[redirect_uri],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token']})})
  const {client_id} = await registration.json()
  assert.ok(client_id)
  restart()
  const code_verifier = randomBytes(32).toString('base64url')
  const code_challenge = createHash('sha256').update(code_verifier).digest('base64url')
  const params = new URLSearchParams({client_id,redirect_uri,resource,code_challenge,code_challenge_method:'S256',response_type:'code',state:'test'})
  const consent = await fetch(meta.authorization_endpoint+'?'+params)
  // no-referrer makes Chromium send Origin: null on the same-site POST.
  assert.equal(consent.headers.get('referrer-policy'),'strict-origin')
  const page = await consent.text()
  const key = page.match(/name="key" value="([^"]+)"/)?.[1]
  assert.ok(key)
  const approve = secret => fetch(origin+'/approve',{method:'POST',headers:{origin},redirect:'manual',body:new URLSearchParams({key,secret})})
  for (const other of ['null','https://untrusted.example']) {
    const denied = await fetch(origin+'/approve',{method:'POST',headers:{origin:other},redirect:'manual',body:new URLSearchParams({key,secret})})
    assert.equal(denied.status,403)
  }
  const tabPath = page.match(/id="tab" href="(\/connect\/[^"]+)"/)[1]
  assert.ok(!tabPath.includes(key) && !tabPath.includes(secret))
  const tab = await fetch(origin+tabPath)
  assert.equal(tab.headers.get('cache-control'),'no-store')
  assert.ok((await tab.text()).includes('value="'+key+'"'))
  const wrong = await approve('incorrect')
  assert.equal(wrong.status,403)
  assert.match(await wrong.text(),/secret didn’t match/)
  assert.equal((await fetch(origin+tabPath)).status,200)
  const url = new URL((await approve(secret)).headers.get('location'))
  assert.equal(url.searchParams.get('state'),'test')
  assert.equal((await fetch(origin+tabPath)).status,410)
  assert.equal((await approve(secret)).status,410)
  const exchange = fields => fetch(meta.token_endpoint,{method:'POST',body:new URLSearchParams({client_id,resource,...fields})})
  const grant = {code:url.searchParams.get('code'),code_verifier,redirect_uri,grant_type:'authorization_code'}
  assert.equal((await exchange({...grant,code_verifier:'x'.repeat(43)})).status,400)
  const tokens = await (await exchange(grant)).json()
  assert.ok(tokens.access_token)
  assert.equal((await exchange(grant)).status,400)
  const refresh = {grant_type:'refresh_token',refresh_token:tokens.refresh_token}
  const disk=readFileSync(join(directory,'peer-oauth.sqlite'))
  for(const value of [client_id,secret,tokens.access_token,tokens.refresh_token,redirect_uri])
    assert.equal(disk.includes(value),false)
  restart()
  const next = await (await exchange(refresh)).json()
  assert.ok(next.access_token && next.refresh_token !== tokens.refresh_token)
  restart()
  assert.equal((await exchange(refresh)).status,400)
  const client = await connect(next.access_token)
  assert.equal((await client.listTools()).tools.length,12)
  restart(randomBytes(32).toString('hex'))
  assert.equal((await fetch(meta.authorization_endpoint+'?'+params)).status,400)
  assert.equal((await fetch(resource,{method:'POST',headers:{authorization:'Bearer '+next.access_token}})).status,401)
})

test('independent HTTP sessions can exchange advice in both directions', async t => {
  const { connect } = await fixture(t)
  const a = await connect()
  const b = await connect()
  async function call(client,name,args) {
    const res = await client.callTool({ name, arguments:args })
    assert.ok(!res.isError,res.content[0].text)
    return JSON.parse(res.content[0].text)
  }
  for (const [caller, advisor, provider] of [[a,b,'codex'],[b,a,'claude']]) {
    const {ticket} = await call(caller,'ask_'+provider,{question:'What is 2+2?',seconds:0})
    const job = await call(advisor,'receive_question',{provider,seconds:0})
    const status = await call(caller,'advisor_status',{})
    assert.equal(status[provider].polledWithin45s,true)
    assert.equal(status[provider].claimed,1)
    assert.equal(job.question,'What is 2+2?')
    assert.equal((await call(advisor,'receive_question',{provider,seconds:0})).status,'idle')
    const args = {claim:job.claim,answer:'4'}
    await call(advisor,'send_answer',args)
    assert.equal((await advisor.callTool({name:'send_answer',arguments:args})).isError,true)
    assert.equal((await call(caller,'check_answer',{ticket,seconds:0})).advice,'4')
  }
})

test('an advisor failure is terminal and never counted as advice', async t => {
  const { connect } = await fixture(t)
  const client = await connect()
  const call = (name,args) => client.callTool({name,arguments:args})
  const read = response => JSON.parse(response.content[0].text)
  const {ticket} = read(await call('ask_codex',{question:'test',seconds:0}))
  const {claim} = read(await call('receive_question',{provider:'codex',seconds:0}))
  const failure = 'login_required'
  assert.equal((await call('send_answer',{claim,answer:'false success',failure})).isError,true)
  await call('send_answer',{claim,failure})
  assert.deepEqual(read(await call('check_answer',{ticket,seconds:0})),{status:'failed',reason:failure})
  assert.equal(read(await call('advisor_status',{})).codex.claimed,0)
})

test('terminal PKCE token is short-lived and isolated from the main relay', async t => {
  const { origin, secret, connect } = await fixture(t)
  const { authorizeTest } = await import('./terminal.js')
  const tokens = await authorizeTest(origin,async url => {
    const page = await (await fetch(url)).text()
    assert.match(page,/isolated inbox/)
    const key = page.match(/name="key" value="([^"]+)"/)[1]
    const approval = await fetch(origin+'/approve',{method:'POST',headers:{origin},body:new URLSearchParams({key,secret})})
    assert.equal(approval.status,200)
    const client_id = new URL(url).searchParams.get('client_id')
    assert.equal((await fetch(origin+'/terminal',{method:'POST',body:new URLSearchParams({client_id,code_verifier:'wrong'})})).status,204)
  },10)
  assert.equal(tokens.expires_in,600)
  assert.equal(tokens.refresh_token,undefined)
  const client = await connect(tokens.access_token)
  const owner = await connect()
  const call = (client,name,args) => client.callTool({name,arguments:args})
  const read = res => JSON.parse(res.content[0].text)
  const before = read(await call(owner,'advisor_status',{})).codex
  const {ticket} = read(await call(owner,'ask_codex',{question:'private',seconds:0}))
  assert.equal((await call(client,'check_answer',{ticket,seconds:0})).isError,true)
  assert.equal(read(await call(client,'receive_question',{provider:'codex',seconds:0})).status,'idle')
  assert.deepEqual(read(await call(owner,'advisor_status',{})).codex,{...before,waiting:before.waiting+1})
  await call(client,'ask_codex',{question:'isolated',seconds:0})
  const {claim,question} = read(await call(client,'receive_question',{provider:'codex',seconds:0}))
  assert.equal(question,'isolated')
  assert.equal((await call(owner,'send_answer',{claim,answer:'wrong'})).isError,true)
})

test('agents can discover the guide without authenticating or breaking the MCP challenge', async t => {
  const { origin, connect } = await fixture(t)
  const endpoint = origin+'/mcp'
  const get = accept => fetch(endpoint,{headers:{accept},redirect:'manual'})
  const head = await fetch(endpoint,{method:'HEAD'})
  assert.equal(head.status,200)
  assert.match(head.headers.get('vary'),/Accept/)
  assert.match(head.headers.get('link'),/llms.txt/)
  const web = await get('text/html')
  const docs = web.headers.get('location')
  assert.equal(web.status,302)
  assert.match(docs,/github\.io\/peer-advisor-mcp\/$/)
  assert.equal((await (await get('application/json')).json()).guide,docs+'llms.txt')
  assert.match(await (await get('text/plain')).text(),/ask_codex/)
  const stream = await get('text/event-stream')
  assert.equal(stream.status,401)
  assert.match(stream.headers.get('link'),/service-doc/)
  const post = await fetch(endpoint,{method:'POST'})
  assert.equal(post.status,401)
  const meta = await (await fetch(origin+'/.well-known/oauth-protected-resource/mcp')).json()
  assert.equal(meta.resource_documentation,docs)
  const client = await connect()
  const snapshot = await (await fetch(origin+'/tools.json')).json()
  assert.deepEqual(snapshot.tools,(await client.listTools()).tools)
})

test('route between independent named clients in every direction, with legacy aliases intact', async t => {
  const { connect } = await fixture(t)
  const names = ['claude','codex','chatgpt','gemini','antigravity','custom-1']
  const clients = new Map(await Promise.all(names.map(async name=>[name,await connect()])))
  const read = res => JSON.parse(res.content[0].text)
  async function call(who,name,args) {
    const result = await clients.get(who).callTool({name,arguments:args})
    assert.ok(!result.isError,result.content[0].text)
    return read(result)
  }
  for (const from of names) for (const to of names) {
    if (from===to) continue
    const question = from+' to '+to
    let listening
    if(to==='gemini') {
      listening=call(to,'receive_question',{provider:to,seconds:10})
      for(let i=0;i<50 && !(await call(from,'advisor_status',{})).gemini.readyNow;i++)
        await new Promise(resolve=>setTimeout(resolve,20))
    }
    const {ticket} = await call(from,'ask_peer',{provider:to,question,model:'example',effort:'low',seconds:0})
    const job = await (listening ?? call(to,'receive_question',{provider:to,seconds:0}))
    assert.equal(job.question,question)
    assert.equal(job.model,'example')
    assert.equal(job.effort,'low')
    await call(to,'send_answer',{claim:job.claim,answer:question})
    assert.deepEqual(await call(from,'check_answer',{ticket,seconds:0}),{status:'answered',advice:question})
  }
  const status = await call('gemini','advisor_status',{})
  assert.equal(status['custom-1'].polledWithin45s,true)
  for (const provider of ['','bad name','__proto__','../../file','a'.repeat(49)]) {
    const bad = await clients.get('claude').callTool({name:'ask_peer',arguments:{provider,question:'x',seconds:0}})
    assert.equal(bad.isError,true)
  }
})

test('worker contact, turn start, lost contact and a terminal reply stay distinct',async t=>{
  const {activity} = await import('./progress.js')
  const {connect}=await fixture(t)
  const client=await connect()
  const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text)
  const {ticket,stage}=await call('ask_codex',{question:'hi',seconds:0})
  assert.equal(stage,'no_recent_listener')
  const {claim}=await call('receive_question',{provider:'codex',seconds:0})
  const check=()=>call('check_answer',{ticket,seconds:0})
  assert.equal((await check()).stage,'claimed')
  await call('send_answer',{claim,progress:'turn_started'})
  assert.equal((await check()).stage,'turn_started')
  assert.equal(activity({claim,stage:'turn_started',beat:1000,until:300000},0,37000).stage,'contact_lost')
  await call('send_answer',{claim,answer:'ok'})
  assert.deepEqual(await check(),{status:'answered',advice:'ok'})
})

test('derived worker credential cannot submit new requests or read another provider inbox', async t=>{
  const {codexWorkerToken}=await import('./worker-token.js')
  const {connect,secret}=await fixture(t)
  const worker=await connect(codexWorkerToken(secret))
  assert.deepEqual((await worker.listTools()).tools.map(x=>x.name),['advisor_status','receive_question','send_answer'])
  const denied=await worker.callTool({name:'receive_question',arguments:{provider:'claude',seconds:0}})
  assert.equal(denied.isError,true)
  const status=await worker.callTool({name:'receive_question',arguments:{provider:'codex',seconds:0}})
  assert.equal(JSON.parse(status.content[0].text).status,'idle')
})

import { claudeTask } from './claude-task.js'
test('Claude task receives no question text and polling never fires again', async t => {
  const url='https://api.anthropic.com/v1/claude_code/routines/trig_test/fire'
  const config={CLAUDE_FIRE_URL:url,CLAUDE_FIRE_TOKEN:'test-token'}
  assert.equal(claudeTask({}),undefined)
  assert.throws(()=>claudeTask({...config,CLAUDE_FIRE_URL:url+'.example.org'}))
  const session={type:'routine_fire',claude_code_session_id:'session_test',
    claude_code_session_url:'https://claude.ai/code/session_test'}
  const unsafe=claudeTask(config,async()=>Response.json({...session,claude_code_session_url:'https://example.org/'}))
  assert.deepEqual(await unsafe(),{trigger:'accepted'})
  const calls=[]
  const {connect}=await fixture(t,claudeTask(config,async (...args)=>{
    calls.push(args)
    return Response.json(session)
  }))
  const client=await connect()
  const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text)
  await call('ask_codex',{question:'skip',seconds:0})
  const {ticket,stage}=await call('ask_peer',{provider:'claude',question:'private',seconds:0})
  assert.equal(stage,'trigger_requesting')
  await call('check_answer',{ticket,seconds:1})
  const pending=await call('check_answer',{ticket,seconds:0})
  assert.equal(pending.stage,'trigger_accepted')
  assert.equal(pending.claudeRunUrl,session.claude_code_session_url)
  assert.equal(calls.length,1)
  const [[endpoint,options]]=calls
  assert.equal(endpoint,url)
  assert.equal(options.redirect,'error')
  assert.equal(options.body,'{}')
  assert.equal(options.headers.authorization,'Bearer test-token')
  const {claim}=await call('receive_question',{provider:'claude',seconds:0})
  await call('send_answer',{claim,answer:'test'})
  assert.equal((await call('check_answer',{ticket,seconds:0})).advice,'test')
})

test('a trigger failure leaves the ticket claimable', async t=>{
  const {connect}=await fixture(t,async()=>{throw new Error('private details')})
  const client=await connect()
  const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text)
  const result=await call('ask_claude',{question:'hi',seconds:1})
  assert.equal(result.stage,'trigger_unknown')
  assert.ok((await call('receive_question',{provider:'claude',seconds:0})).claim)
})

test('Gemini refuses offline delivery even after a recent poll, leaving no ticket',async t=>{
  const {connect}=await fixture(t)
  const client=await connect()
  const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text)
  await call('receive_question',{provider:'gemini',seconds:0})
  const result=await call('ask_peer',{provider:'gemini',question:'test',seconds:25})
  assert.equal(result.reason,'advisor_unavailable')
  assert.equal(result.ticket,undefined)
  const {gemini}=await call('advisor_status',{})
  assert.equal(gemini.polledWithin45s,true)
  assert.equal(gemini.readyNow,false)
  assert.equal(gemini.waiting,0)
})

test('receivers publish model catalogs that callers can list', async () => {
  const { relay } = await import('./relay.js')
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
  const server = relay('catalog-room')
  const [a,b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({name:'t',version:'1'})
  await client.connect(b)
  const call = async (name,args) => JSON.parse((await client.callTool({name,arguments:args})).content[0].text)
  assert.equal((await call('list_models',{})).providers.length,0)
  await call('publish_models',{provider:'perplexity',models:[{id:'pplx_asi_gemini_neon',name:'Gemini 4 Neon',efforts:['low','medium','high']}]})
  const listed = await call('list_models',{provider:'perplexity'})
  assert.equal(listed.providers[0].models[0].id,'pplx_asi_gemini_neon')
  await client.close()
})

test('binary questions and replies, auth boundaries and byte exact chunk reads',async t=>{
  const {origin,secret,connect}=await fixture(t)
  const caller=await connect(),advisor=await connect()
  const call=async(c,name,args)=>{
    const r=await c.callTool({name,arguments:args})
    assert.ok(!r.isError,r.content[0].text)
    return JSON.parse(r.content[0].text)
  }
  const headers={Authorization:'Bearer '+secret,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent('नमस्ते.bin')}
  const body=randomBytes(700000)
  const upload=options=>fetch(origin+'/files',{method:'POST',body,headers:options})
  assert.equal((await upload({})).status,401)
  assert.equal((await upload({...headers,Origin:'https://wrong.example'})).status,403)
  assert.equal((await upload({...headers,'X-File-Name':'..%2Fx'})).status,400)
  const res=await upload(headers)
  assert.equal(res.status,201)
  const meta=await res.json()
  assert.equal(meta.sha256,createHash('sha256').update(body).digest('hex'))
  const url=origin+'/files/'+meta.id
  assert.equal((await fetch(url)).status,401)
  assert.equal((await fetch(url,{headers:{Authorization:'Bearer '+codexWorkerToken(secret)}})).status,403)
  const file=await fetch(url,{headers})
  assert.match(file.headers.get('content-disposition'),/^attachment;/)
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),body)
  const {ticket}=await call(caller,'ask_peer',{provider:'custom',question:'Read [file:'+meta.id+']',seconds:0})
  const job=await call(advisor,'receive_question',{provider:'custom',seconds:0})
  assert.equal(job.attachments[0].id,meta.id)
  const parts=[]
  let offset=0
  do{
    const part=await call(advisor,'read_attachment',{id:meta.id,offset,length:150001})
    parts.push(Buffer.from(part.base64,'base64'))
    offset=part.nextOffset
  }while(offset!==null)
  assert.deepEqual(Buffer.concat(parts),body)
  const args={claim:job.claim,attachments:[{name:'answer.txt',base64:'Zm9v'}]}
  assert.ok((await advisor.callTool({name:'send_answer',arguments:{...args,progress:'starting'}})).isError)
  await call(advisor,'send_answer',{...args,answer:'Here'})
  const reply=await call(caller,'check_answer',{ticket,seconds:0})
  assert.match(reply.advice,/foo/)
  assert.equal((await call(caller,'read_attachment',{id:reply.attachments[0].id})).base64,'Zm9v')
  for(const attachment of [{name:'bad',base64:'!!'},{id:randomUUID()},{name:'x',url:'https://example.org'}]){
    const bad=await caller.callTool({name:'ask_codex',arguments:{attachments:[attachment],question:'x',seconds:0}})
    assert.ok(bad.isError)
  }
})

test('native MCP image previews and original isolation',async t=>{
  const {connect}=await fixture(t)
  const client=await connect()
  const {default:sharp}=await import('sharp')
  const image=await sharp({create:{width:64,height:32,channels:3,background:'#ab41ff'}}).png().toBuffer()
  const call=(name,args)=>client.callTool({name,arguments:args})
  const ask=await call('ask_claude',{question:'Color?',seconds:0,attachments:[{name:'sample.png',base64:image.toString('base64')}]})
  const job=await call('receive_question',{provider:'claude',seconds:0})
  const {claim,attachments}=JSON.parse(job.content[0].text)
  assert.equal(job.content[1]?.type,'image')
  assert.equal(job.content[1].mimeType,'image/jpeg')
  const {lookupFile}=await import('./attachments.js')
  assert.throws(()=>lookupFile('other',attachments[0].id))
  await call('send_answer',{claim,answer:'image',attachments:[{id:attachments[0].id}]})
  const response=await call('check_answer',{ticket:JSON.parse(ask.content[0].text).ticket,seconds:0})
  assert.deepEqual(response.content[1],job.content[1])
})

test('small inline markers, Office previews, unreadable binary and expiry',async()=>{
  const {prepare,lookupFile,readFilePart}=await import('./attachments.js')
  const room=randomUUID()
  const doc='UEsDBBQAAAAIAK+gkl3wnwb3HgAAACEAAAARAAAAd29yZC9kb2N1bWVudC54bWyzKbcqsLMptyqx80jNyclXKM8vykmx0QcJgMgCOwBQSwECFAMUAAAACACvoJJd8J8G9x4AAAAhAAAAEQAAAAAAAAAAAAAAgAEAAAAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAEAAQA/AAAATQAAAAAA'
  const job=await prepare(room,{question:'Read [file64:sample.docx:'+doc+']',
    attachments:[{name:'x.bin',base64:'AAEC'}]},'question')
  assert.match(job.question,/Hello world/)
  assert.ok(!job.question.includes(doc))
  assert.equal(job.attachments[0].preview,'original-only')
  assert.equal(job.attachments[1].preview,'office-text')
  const {id}=job.attachments[1]
  lookupFile(room,id).until=0
  assert.throws(()=>readFilePart(room,{id,offset:0,length:10}),/expired/)
})
