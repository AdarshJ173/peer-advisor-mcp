import express from 'express'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { mkdirSync,chmodSync } from 'node:fs'
import { createListener } from './listener.js'

const {PUBLIC_URL:origin,PEER_SECRET:secret,PEER_URL,PORT,CODEX_HOME} = process.env
const endpoint=new URL(PEER_URL)
if (!secret || secret.length<32 || secret.includes('${{') || !origin?.startsWith('https://') ||
    !CODEX_HOME || endpoint.protocol!=='https:' || endpoint.pathname!=='/mcp') throw new Error('Invalid worker configuration')
process.umask(0o077)
mkdirSync(CODEX_HOME,{recursive:true,mode:0o700})
chmodSync(CODEX_HOME,0o700)
const worker=createListener(endpoint,secret)
const digest=s=>createHash('sha256').update(s).digest()
const app=express()
app.disable('x-powered-by')
app.use((req,res,next)=>{
  res.set({
    'Cache-Control':'no-store',
    'Referrer-Policy':'strict-origin',
    'Content-Security-Policy':"default-src 'none'; connect-src 'self'; style-src 'self'; img-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Robots-Tag':'noindex, nofollow, noarchive',
    'X-Content-Type-Options':'nosniff'
  })
  next()
})
app.get('/health',(_,res)=>res.json({ok:true}))
for (const name of ['consent/style.css','docs/mark.svg','console.js','console.css'])
  app.get('/'+name,(_,res)=>res.sendFile(name,{root:import.meta.dirname}))
let session,expires=0
function signed(req) {
  const token=req.headers.cookie?.match(/(?:^|; *)__Host-peer=([a-f0-9]{64})(?:;|$)/)?.[1]
  return token && Date.now()<expires && timingSafeEqual(digest(token),digest(session))
}
function page(res,body) {
  return res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Codex worker · Peer Advisor</title>
<link rel="icon" href="/docs/mark.svg"><link rel="stylesheet" href="/consent/style.css">
<link rel="stylesheet" href="/console.css"><script defer src="/console.js"></script></head>
<body><main><header><img width="38" height="38" src="/docs/mark.svg" alt="">Peer Advisor <span>CODEX</span></header>
${body}</main></body></html>`)
}
function unlock(res,error='') {
  return page(res,`<h1>Connect Codex</h1>
<p>Use your ChatGPT account to answer questions from your private relay. The worker stays on Railway when you close this page.</p>
<form method="post" action="/unlock"><label for="secret">Relay secret</label>
<div class="field"><input id="secret" type="password" name="secret" placeholder="Paste PEER_SECRET" autocomplete="off" required><button id="show" hidden type="button">Show</button></div>
${error?'<p role="alert" id="error">'+error+'</p>':''}
<details><summary>Where is my secret?</summary><p>In Railway, open peer-advisor-mcp → Variables. Use the same PEER_SECRET you used for Claude.</p></details>
<button class="primary" type="submit">Connect or check status →</button></form>
<section><p>Only the relay owner should sign in. All approved clients can use your Codex allowance. Railway stores the CLI login on a persistent volume until you sign out. Enter your ChatGPT credentials only on OpenAI’s website.</p></section>`)
}
const labels={
  offline:['Signed out','Start a new sign-in to receive questions.'],
  checking:['Checking sign-in','Checking the saved Codex login.'],
  starting:['Getting a device code','Waiting for the official Codex CLI.'],
  authorizing:['Sign in with ChatGPT','Copy the code below and enter it on OpenAI’s site. Return here after you approve.'],
  connecting:['Connecting to the relay','Checking the connection to your private inbox.'],
  reconnecting:['Reconnecting','Retrying automatically. If this persists, check the relay status and secret.'],
  thinking:['Answering a question','Codex is working on a consultation.'],
  listening:['Listening for questions','Send a fresh ask_codex request from Claude. You can close this page.'],
  expired:['Sign in again','OpenAI rejected the saved session. Start a fresh sign-in.'],
  login_error:['Sign-in did not finish','The code may have expired or the CLI could not reach OpenAI. Please retry.'],
  signing_out:['Signing out','Removing the saved login.'],
  logout_error:['Sign-out incomplete','Retry to remove the saved login.']
}
app.get('/',(req,res)=>{
  if (!signed(req)) return unlock(res)
  const {phase,code,completed,lastResult}=worker.state()
  const [title,detail]=labels[phase]
  const retry=['expired','login_error','offline'].includes(phase)
  const busy=['thinking','checking','signing_out'].includes(phase)
  return page(res,`<div id="state" data-phase="${phase}" data-count="${completed}" data-result="${lastResult||''}">
    <h1>${title}</h1><p>${detail}</p>
    ${code?`<div class="site"><strong id="code">${code}</strong><button id="copy" hidden>Copy</button></div>
    <a class="primary" href="https://auth.openai.com/codex/device" target="_blank" rel="noopener noreferrer">Open OpenAI sign-in ↗</a>
    <p>Keep the code private. If prompted, enable device code sign-in in ChatGPT → Settings → Security.</p>`:''}
    ${retry?'<form method="post" action="/start"><button class="primary">Start sign-in</button></form>':''}
    ${phase==='listening'||phase==='thinking'?`<div class="site">Replies since restart: ${completed}</div><p>Last delivery: ${lastResult||'No replies yet'}</p>`:''}
    <section><a href="/">Refresh status</a>
    ${!busy&&phase!=='offline'?'<form method="post" action="/logout"><button>Sign out of Codex</button></form>':''}
    <p>The control page locks after 20 minutes. This does not stop the worker.</p></section></div>`)
})
app.get('/status',(req,res)=>{
  if (!signed(req)) return res.sendStatus(401)
  const {phase,completed,lastResult}=worker.state()
  res.json({phase,completed,lastResult})
})
app.use(express.urlencoded({extended:false,limit:'4kb'}))
app.post(['/unlock','/start','/logout'],async(req,res)=>{
  if (req.headers.origin!==origin) return res.status(403).send('Open the worker page in your regular browser and try again.')
  if (req.path==='/unlock') {
    if (typeof req.body?.secret!=='string'||!timingSafeEqual(digest(req.body.secret),digest(secret)))
      return unlock(res.status(403),'Check the relay secret and try again.')
    session=randomBytes(32).toString('hex')
    expires=Date.now()+1200000
    res.cookie('__Host-peer',session,{secure:true,httpOnly:true,sameSite:'lax',path:'/',maxAge:1200000})
  } else if (!signed(req)) return res.sendStatus(403)
  if (req.path==='/logout') await worker.logout()
  else worker.signIn()
  res.redirect(303,'/')
})
app.listen(Number(PORT||3000),'0.0.0.0',()=>void worker.start())

