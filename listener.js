import { heartbeat } from './progress.js'
import { codexWorkerToken } from './worker-token.js'
import './proxy.js'
import { execFile, spawn } from 'node:child_process'
import { promisify, stripVTControlCharacters } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { consult } from './codex.js'

const run = promisify(execFile)
const loginEnv = () => Object.fromEntries(['PATH','HOME','CODEX_HOME','LANG','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE','NODE_EXTRA_CA_CERTS']
  .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))

export function deviceCode(output) {
  const text = stripVTControlCharacters(output)
  if (!text.includes('https://auth.openai.com/codex/device')) return
  return text.match(/^\s*([A-Z0-9]{4}-[A-Z0-9]{4,6})\s*$/m)?.[1]
}

export function createListener(endpoint, secret) {
  let phase='checking', code, login, current
  let completed=0, lastResult
  const state = () => ({phase,code,completed,lastResult})
  async function signedIn() {
    try {
      const {stdout,stderr} = await run('codex',['login','status'],{env:loginEnv(),timeout:15000})
      return /logged in using chatgpt/i.test(stdout+stderr)
    } catch { return false }
  }
  async function poll(signal) {
    let failures=0
    while (!signal.aborted) {
      const client = new Client({name:'peer-hosted-codex',version:'1'})
      async function call(name,args) {
        const reply=await client.callTool({name,arguments:args},undefined,{signal,timeout:40000})
        if (reply.isError) throw new Error('Relay call failed')
        const result=JSON.parse(reply.content[0].text)
        if(name==='receive_question')result.images=reply.content.filter(c=>c.type==='image'&&c.mimeType==='image/jpeg').map(c=>c.data)
        return result
      }
      try {
        phase='connecting'
        await client.connect(new StreamableHTTPClientTransport(endpoint,{
          requestInit:{redirect:'error',headers:{Authorization:'Bearer '+codexWorkerToken(secret)}}
        }),{signal,timeout:20000})
        await call('advisor_status',{})
        while (!signal.aborted) {
          phase='listening'
          const job=await call('receive_question',{provider:'codex',seconds:25})
          failures=0
          if (job.status==='idle') continue
          phase='working'
          const payload={claim:job.claim}
          const beat=heartbeat(call,job.claim)
          try {
            payload.answer=(await consult(job,signal,beat.update)).slice(0,64000)
          } catch (err) {
            if (signal.aborted) return
            payload.failure=/Run codex login/.test(err.message)?'login_required':
              /timed out/.test(err.message)?'timeout':'advisor_unavailable'
          } finally { beat.stop() }
          await call('send_answer',payload)
          lastResult=payload.failure || 'answered'
          if (payload.answer) completed++
          if (payload.failure==='login_required') { phase='expired'; return }
        }
      } catch {
        if (signal.aborted) return
        phase='reconnecting'
        await sleep(Math.min(30000,1000*2**Math.min(5,failures++)),null,{signal}).catch(()=>{})
      } finally {
        await client.close().catch(()=>{})
      }
    }
  }
  async function start() {
    phase='checking'
    if (!await signedIn()) { phase='offline'; return }
    current=new AbortController()
    void poll(current.signal)
  }
  function signIn() {
    if (!['offline','expired','login_error'].includes(phase)) return
    phase='starting'
    const child=spawn('codex',['login','--device-auth'],{
      env:loginEnv(),stdio:['ignore','pipe','pipe'],timeout:930000
    })
    login=child
    let buffer=''
    function parse(chunk) {
      if (child!==login || code) return
      buffer=(buffer+chunk.toString()).slice(-8192)
      if (!buffer.includes('\n')) return
      code=deviceCode(buffer)
      if (code) { phase='authorizing'; buffer='' }
    }
    child.stdout.on('data',parse)
    child.stderr.on('data',parse)
    child.on('error',()=>{})
    child.once('close',exit=>{
      if (child!==login) return
      login=code=undefined
      buffer=''
      if (exit===0) void start()
      else phase='login_error'
    })
  }
  async function logout() {
    if (['checking','working','signing_out'].includes(phase)) return
    phase='signing_out'
    current?.abort()
    const child=login
    login=code=undefined
    if (child) {
      await new Promise(resolve=>{ child.once('close',resolve); child.kill() })
    }
    await run('codex',['logout'],{env:loginEnv(),timeout:15000}).catch(()=>{})
    phase=await signedIn()?'logout_error':'offline'
  }
  return {start,state,signIn,logout}
}
