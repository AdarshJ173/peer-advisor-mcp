import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomBytes,createHash} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {hostedApp} from './runtime.js'

test('two browser identities, OAuth restart, workers, files, tickets and revocation',{skip:!process.env.TEST_DATABASE_URL},async t=>{
  const {default:pg}=await import('pg')
  const db=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL})
  const key=randomBytes(32).toString('hex')
  const dir=mkdtempSync(tmpdir()+'/hosted-')
  const http=createServer().listen(0,'127.0.0.1')
  await once(http,'listening')
  const origin='http://127.0.0.1:'+http.address().port
  const mock=async(url,opts)=>opts.method==='POST'?
    Response.json({access_token:opts.body.get('code')}):
    url.includes('googleapis.com')?Response.json({sub:opts.headers.authorization.split(' ')[1]}):
    Response.json({id:Number(opts.headers.authorization.split(' ')[1])})
  const make=()=>hostedApp(db,origin,key,dir,{GITHUB_ID:'client',GITHUB_SECRET:'fixture',GOOGLE_ID:'id',GOOGLE_SECRET:'fixture',BETA_SUBJECTS:'github:1,google:1'},mock)
  let app=await make()
  http.on('request',(req,res)=>app(req,res))
  t.after(async()=>{http.close();http.closeAllConnections();app.locals.closeAuth();await db.end();rmSync(dir,{recursive:true})})
  const get=(path,cookie='')=>fetch(origin+path,{redirect:'manual',headers:{cookie}})
  const post=(path,fields,cookie='')=>fetch(origin+path,{method:'POST',redirect:'manual',headers:{origin,cookie},body:new URLSearchParams(fields)})
  async function login(code,provider='github'){
    const start=await get('/signin/'+provider)
    const state=new URL(start.headers.get('location')).searchParams.get('state')
    const path='/signin/'+provider+'/callback?state='+state+'&code='+code
    assert.equal((await get(path)).status,403)
    const res=await get(path,start.headers.get('set-cookie').split(';')[0])
    if(code===3)return assert.equal(res.status,403)
    assert.equal(res.status,303)
    return res.headers.getSetCookie().find(x=>x.startsWith('__Host-peer=')).split(';')[0]
  }
  await login(3)
  const a=await login(1),b=await login(1,'google')
  const worker=async cookie=>(await (await post('/account/worker',{inbox:'codex'},cookie)).text()).match(/pw_[\w-]+/)[0]
  assert.match(await (await get('/account',a)).text(),/Temporary files/)
  assert.equal((await post('/account/preferences',{inbox:'codex',model:'test-a',effort:'low'},a)).status,303)
  assert.equal((await post('/account/preferences',{inbox:'codex',model:'test-b',effort:'high'},b)).status,303)
  assert.equal((await post('/account/task',{url:'https://example.com',token:'invalid'},a)).status,400)
  const routine='https://api.anthropic.com/v1/claude_code/routines/trig_example/fire'
  assert.equal((await post('/account/task',{url:routine,token:'dummy-for-ci'},a)).status,303)
  const data=await db.query('SELECT task FROM peers WHERE task IS NOT NULL')
  assert.ok(data.rows.length && !data.rows[0].task.includes('dummy-for-ci'))
  assert.equal((await (await get('/account/export',b)).json()).configured,false)
  const file=await fetch(origin+'/account/upload',{method:'POST',headers:{origin,cookie:a,'content-type':'application/octet-stream','x-file-name':'a.txt'},body:'private'})
  const fileId=(await file.json()).id
  assert.equal(await (await get('/account/file/'+fileId,a)).text(),'private')
  assert.equal((await get('/account/file/'+fileId,b)).status,400)
  const wa=await worker(a),wb=await worker(b)
  assert.notEqual(wa,wb)
  const redirect_uri='https://example.org/callback'
  const {client_id}=await (await fetch(origin+'/register',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({redirect_uris:[redirect_uri],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token']})})).json()
  async function connect(cookie){
    const code_verifier=randomBytes(32).toString('base64url')
    const code_challenge=createHash('sha256').update(code_verifier).digest('base64url')
    const params=new URLSearchParams({client_id,redirect_uri,resource:origin+'/mcp',code_challenge,code_challenge_method:'S256',response_type:'code'})
    const page=await (await get('/authorize?'+params,cookie)).text()
    const grant=page.match(/name="key" value="([^"]+)"/)[1]
    assert.equal((await post('/approve',{key:grant},cookie===a?b:a)).status,410)
    const res=await post('/approve',{key:grant},cookie)
    const code=new URL(res.headers.get('location')).searchParams.get('code')
    return (await post('/token',{grant_type:'authorization_code',code,code_verifier,client_id,redirect_uri})).json()
  }
  const ta=await connect(a),tb=await connect(b)
  assert.ok(ta.access_token && tb.access_token)
  const call=async(token,name,args={})=>{
    const r=await fetch(origin+'/mcp',{method:'POST',headers:{authorization:'Bearer '+token,
      'content-type':'application/json',accept:'application/json, text/event-stream'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})})
    if(!r.ok)return r.status
    const {result,error}=await r.json()
    if(error||result.isError)return 'denied'
    return JSON.parse(result.content[0].text)
  }
  assert.equal(await call(key,'advisor_status'),401)
  app.locals.closeAuth();app=await make()
  const refresh=await (await post('/token',{client_id,grant_type:'refresh_token',refresh_token:ta.refresh_token})).json()
  const alice=refresh.access_token,bob=tb.access_token
  const check=async cookie=>(await post('/account/check',{},cookie)).json()
  assert.equal((await check(a)).external,null)
  assert.equal((await check(a)).tools,10)
  await call(wa,'advisor_status')
  assert.equal((await check(a)).external,null)
  await call(alice,'advisor_status')
  assert.ok((await check(a)).external)
  assert.equal((await check(b)).external,null)
  const question=await call(alice,'ask_codex',{question:'hello',seconds:0})
  assert.ok(question.ticket)
  assert.equal(await call(bob,'check_answer',{ticket:question.ticket,seconds:0}),'denied')
  const receive=(token,provider='codex')=>call(token,'receive_question',{provider,seconds:0})
  assert.equal((await receive(wb)).status,'idle')
  assert.equal(await receive(wa,'claude'),'denied')
  const incoming=await receive(wa)
  assert.equal(incoming.model,'test-a')
  assert.equal(incoming.effort,'low')
  const {claim}=incoming
  assert.ok(claim)
  app.locals.closeAuth();app=await make()
  assert.equal((await receive(wa)).status,'idle')
  assert.equal(await call(wb,'send_answer',{claim,answer:'wrong'}),'denied')
  assert.equal((await call(wa,'send_answer',{claim,answer:'ok'})).status,'sent')
  assert.equal((await call(alice,'check_answer',{ticket:question.ticket,seconds:0})).advice,'ok')
  const {id}=await (await fetch(origin+'/files',{method:'POST',headers:{authorization:'Bearer '+alice,'content-type':'application/octet-stream','x-file-name':'test.txt'},body:'hello'})).json()
  assert.ok(id)
  app.locals.closeAuth();app=await make()
  assert.equal((await call(alice,'read_attachment',{id})).base64,'aGVsbG8=')
  assert.equal((await call(alice,'check_answer',{ticket:question.ticket,seconds:0})).advice,'ok')
  assert.equal(await call(bob,'read_attachment',{id}),'denied')
  assert.equal((await post('/account/revoke',{},a)).status,303)
  assert.equal(await call(alice,'advisor_status'),401)
  const revoked=await post('/token',{client_id,grant_type:'refresh_token',refresh_token:refresh.refresh_token})
  assert.equal((await revoked.json()).error,'invalid_grant')
  assert.equal(await call(wa,'advisor_status'),401)
  assert.equal((await get('/account/export',a)).headers.get('content-type').startsWith('text/html'),true)
  const override=await call(bob,'ask_codex',{question:'hello',model:'override',effort:'medium',seconds:0})
  assert.ok(override.ticket)
  const explicit=await receive(wb)
  assert.equal(explicit.model,'override')
  assert.equal(explicit.effort,'medium')
  assert.ok((await call(bob,'advisor_status')).codex)
  assert.equal((await post('/account/delete',{confirm:'DELETE'},b)).status,303)
  assert.equal(await call(bob,'advisor_status'),401)
})
