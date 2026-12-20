import {storeFile,lookupFile} from '../attachments.js'
import {checkWorkspace} from './check.js'
import express from 'express'
import {login} from './login.js'
import {workspaceStatus,forgetWorkspace} from '../relay.js'
import {forgetFiles} from '../attachments.js'

const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function page(res,title,body) {
  res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <script defer src="/account.js"></script><title>${title} · Peer Advisor</title><link rel="stylesheet" href="/account.css">
  <main><header>Peer Advisor &nbsp; / &nbsp; Cloud beta</header><h1>${title}</h1>${body}</main></html>`)
}
const action=(url,label,fields='')=>`<form method="post" action="/account/${url}">${fields}<button>${label}</button></form>`
export function dashboard(app,origin,accounts,env,request) {
  // Only remember successful status checks from an actual OAuth client for 10 minutes.
  const checks=new Map()
  function lastCheck(id){
    const now=Date.now()
    for(const [key,time] of checks)if(time+600000<=now)checks.delete(key)
    return checks.get(id)??null
  }
  function recordCheck(id){lastCheck(id); checks.set(id,Date.now())}
  const {user,enabled}=login(app,origin,accounts,env,request)
  const links=tab=>!enabled.length?'<p>Private beta sign-in is awaiting setup. No accounts can connect yet.</p>':enabled.map(p=>`<a class="btn" href="/signin/${p}${tab?'?tab='+tab:''}">Continue with ${p==='github'?'GitHub':'Google'}</a>`).join('')
  async function consent(res,grant) {
    const me=await user(res.req)
    if(!me)return page(res,'Sign in to connect',links(grant.tab))
    grant.consentOwner=me.id
    page(res,'Review access',`<p>Grant <strong>${esc(new URL(grant.redirectUri).origin)}</strong> access to workspace <code>${me.id}</code>?</p>
      <p>This app can read files, claim questions, send answers and use connected advisors. This may consume your plan. Approve only an app you trust.</p>
      <form method="post" action="/approve"><input type="hidden" name="key" value="${grant.key}"><button>Approve access</button></form>
      <a href="/account">Cancel</a>`)
  }
  app.get('/account.js',(_,res)=>res.sendFile('account.js',{root:import.meta.dirname}))
  app.get('/account.css',(_,res)=>res.sendFile('account.css',{root:import.meta.dirname}))
  app.use('/account',express.urlencoded({extended:false,limit:'8kb'}),async(req,res,next)=>{
    if(req.method!=='GET' && req.get('origin')!==origin)return res.sendStatus(403)
    req.me=await user(req)
    if(req.me)return next()
    if(req.method!=='GET')return res.sendStatus(401)
    page(res,'Your workspace','<p>Use the same sign-in provider on every device. Google and GitHub create separate workspaces.</p>'+links())
  })
  app.get('/account',async(req,res)=>{
    const {id,configured}=req.me
    const workers=await accounts.list(id)
    const prefs=await accounts.preferences(id)
    const status=workspaceStatus(id)
    const rows=Object.entries(status).map(([name,v])=>`<tr><th>${esc(name)}</th><td>${v.polledWithin45s?'Recent poll':'Quiet'}</td><td>${v.waiting}</td><td>${v.claimed}</td></tr>`).join('')
    page(res,'Your workspace',`<small>${id}</small>
      <section><h2>Connect an app</h2>
      <p>1. Add a remote MCP connector named <strong>Peer Advisor Beta</strong>. Keep your existing personal connector. Choose OAuth and sign in with the same account.</p>
      <code id="endpoint">${esc(origin)}/mcp</code><button type="button" data-copy="endpoint">Copy MCP URL</button>
      <p>2. Select the beta connector in your app. Send this test prompt.</p>
      <code id="prompt">Use Peer Advisor Beta to call advisor_status once. Show the result without sending any questions.</code>
      <button type="button" class="secondary" data-copy="prompt">Copy test prompt</button>
      <p>3. Check here for recent activity. This check sends no AI questions.</p>
      <button type="button" id="check">Check connection</button>
      <div role="status" id="connection"></div></section>
      <section><h2>Activity</h2><p>Recent polls cover the last 45 seconds. Claude tasks can wake on demand.</p>
      <table><tr><th>Inbox</th><th>Activity</th><th>Waiting</th><th>Busy</th></tr>${rows}</table><a href="/account">Refresh</a></section>
      <section><h2>Worker access</h2>
      <p>Create one key per receiver. Use distinct names like codex and codex-work. Reissuing a key replaces it immediately.</p>
      ${workers.map(w=>action('disable','Revoke '+esc(w.inbox),`<input type="hidden" name="inbox" value="${esc(w.inbox)}"><small>Expires ${w.expiry.toISOString().slice(0,10)}</small>`)).join('')}
      ${action('worker','Create 30-day key','<label>Inbox name<input name="inbox" maxlength="48" required pattern="[a-z][a-z0-9\\-]{0,47}" placeholder="codex"></label>')}</section>
      <section><h2>Claude cloud task</h2><p>${configured?'Trigger saved':'No trigger configured'}. Attach this workspace’s MCP connector to your task first.</p>
      ${configured?action('clear','Remove trigger'):''}
      ${action('task','Save trigger','<label>Anthropic routine fire URL<input required type="url" name="url"></label><label>Routine token<input required name="token" type="password" autocomplete="off"></label>')}</section>
      <section><h2>Model defaults</h2><p>Explicit requests take priority. A receiver may have its own limits. Send blank values to clear a preference.</p>
      ${prefs.map(p=>`<p><strong>${esc(p.inbox)}</strong> · ${esc(p.model||'automatic')} · ${esc(p.effort||'default')}</p>`).join('')}
      ${action('preferences','Save defaults','<label>Inbox<input required name="inbox" maxlength="48"></label><label>Model ID<input name="model" maxlength="100"></label><label>Effort<select name="effort"><option value="">Automatic</option><option>none</option><option>minimal</option><option>low</option><option>medium</option><option>high</option><option>xhigh</option></select></label>')}</section>
      <section><h2>Temporary files</h2><p>Choose a file up to 16 MiB. Paste the returned marker into a question within 15 minutes.</p>
      <input id="file" type="file" aria-label="File to share"><button type="button" id="upload">Upload to workspace</button><output aria-live="polite"></output></section>
      <section><h2>Privacy</h2><a href="/account/export">Export settings and activity counts</a>
      ${action('logout','Sign out')}${action('revoke','Disconnect all apps and workers and clear trigger')}
      ${action('delete','Delete workspace','<label>Type DELETE to remove this workspace<input required pattern="DELETE" name="confirm"></label>')}</section>`)
  })
  app.post('/account/check',async(req,res)=>{
    const {id,configured}=req.me
    res.json({...await checkWorkspace(id),configured,external:lastCheck(id)})
  })
  app.get('/account/export',async(req,res)=>res.attachment('peer.json').json({...req.me,generation:undefined,preferences:await accounts.preferences(req.me.id),workers:await accounts.list(req.me.id),activity:workspaceStatus(req.me.id)}))
  app.post('/account/upload',express.raw({type:'application/octet-stream',limit:'16mb',inflate:false}),async(req,res)=>{
    if(!Buffer.isBuffer(req.body))return res.sendStatus(400)
    const f=await storeFile(req.me.id,decodeURIComponent(req.get('X-File-Name')||''),req.body)
    res.json({id:f.meta.id})
  })
  app.get('/account/file/:id',(req,res)=>{
    const file=lookupFile(req.me.id,req.params.id)
    res.attachment(file.meta.name).type('application/octet-stream').send(file.data)
  })
  app.post('/account/:op',async(req,res)=>{
    const {id}=req.me
    const {inbox,url,token,confirm}=req.body||{}
    switch(req.params.op){
      case 'worker': {
        if(typeof inbox!=='string' || (await accounts.list(id)).length>=16)return res.sendStatus(400)
        const key=await accounts.issue(id,inbox)
        return page(res,'Save this worker key',`<p>Shown once. Store it in your receiver’s private environment. Never paste it into a chat.</p><code>${key}</code><p><a href="/account">Done</a></p>`)
      }
      case 'preferences':await accounts.prefer(id,inbox,req.body.model,req.body.effort);break
      case 'disable': await accounts.disable(id,inbox);break
      case 'task':
        if(typeof url!=='string'||typeof token!=='string')return res.sendStatus(400)
        await accounts.setTask(id,{CLAUDE_FIRE_URL:url,CLAUDE_FIRE_TOKEN:token});break
      case 'clear':await accounts.setTask(id,null);break
      case 'revoke':await accounts.revoke(id);checks.delete(id);break
      case 'delete':
        if(confirm!=='DELETE')return res.sendStatus(400)
        await accounts.remove(id)
        checks.delete(id)
        forgetWorkspace(id)
        forgetFiles(id)
        break
      default:return res.sendStatus(404)
    }
    res.redirect(303,'/account')
  })
  return {user,accounts,consent,recordCheck}
}
