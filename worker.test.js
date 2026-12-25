import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:https'
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { z } from 'zod'
import { createApp } from './app.js'

test('cloud workers over HTTPS with simulated model responses', {timeout:20000}, async t => {
  const dir = mkdtempSync(join(tmpdir(),'peer-tls-'))
  const cert = join(dir,'cert.pem')
  const key = join(dir,'key.pem')
  t.after(() => rmSync(dir,{recursive:true, force:true}))
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'})
  const http = createServer({cert:readFileSync(cert),key:readFileSync(key)}).listen(0,'127.0.0.1')
  await once(http,'listening')
  const origin = 'https://127.0.0.1:' + http.address().port
  const secret = randomBytes(32).toString('hex')
  const app = createApp(origin,secret)
  const results = []
  http.on('request',(req,res) => {
    res.once('finish', () => {
      if (req.body?.params?.name === 'send_answer' && req.body.params.arguments.answer) results.push(req.body.params.arguments.answer)
    })
    app(req,res)
  })
  t.after(() => { http.close(); http.closeAllConnections() })
  const env = { HOME:dir, PATH:dir+':'+process.env.PATH, NODE_EXTRA_CA_CERTS:cert,
    PEER_URL:origin+'/mcp',PEER_SECRET:secret }
  writeFileSync(join(dir,'codex'),`#!/usr/bin/env node
if (process.env.PEER_SECRET) process.exit(1)
if (process.argv[2] === 'login') console.log('Logged in using ChatGPT')
else {
  const args=process.argv
  const file=args[args.indexOf('--image')+1]
  const bytes=require('fs').readFileSync(file)
  if(!args.includes('--image')||bytes[0]!==255||bytes[1]!==216)process.exit(1)
  require('fs').writeFileSync(args[args.indexOf('-o')+1], 'codex advice')
}
`,{mode:0o700})
  writeFileSync(join(dir,'agy'),`#!/usr/bin/env node
const args = process.argv.slice(2)
if (process.env.PEER_SECRET || process.env.GEMINI_API_KEY) process.exit(1)
if (args[0]==='login' && args[1]==='--status') process.exit(0)
const settings = JSON.parse(args[args.indexOf('--settings')+1])
if (settings.useG1Credits !== false || !settings.permissions.deny.includes('mcp(*)')) process.exit(1)
if (args[args.indexOf('--effort')+1] !== 'max' || args[args.indexOf('--model')+1] !== 'example') process.exit(1)
const input = JSON.parse(require('fs').readFileSync(0,'utf8'))
if (input.event !== 'user' || !input.message.content.endsWith('Test?')) process.exit(1)
console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',response:'antigravity advice'}}))
`,{mode:0o700})
  const google = spawn(process.execPath,['worker.js','antigravity'],{env:{...env,GEMINI_API_KEY:'excluded'},stdio:['ignore','ignore','inherit']})
  t.after(() => google.kill())
  const codex = spawn(process.execPath,['worker.js','codex'],{env,stdio:['ignore','ignore','inherit']})
  t.after(() => codex.kill())
  const claude = new Client({name:'claude-test',version:'1'})
  t.after(() => claude.close())
  claude.setNotificationHandler(z.object({ method:z.literal('notifications/claude/channel'),params:z.any() }), async ({params}) => {
    await claude.callTool({name:'reply',arguments:{request_id:params.meta.request_id,answer:'claude advice'}})
  })
  await claude.connect(new StdioClientTransport({command:process.execPath,args:['worker.js','claude'],env}))
  const { relay } = await import('./relay.js')
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
  const [a,b] = InMemoryTransport.createLinkedPair()
  const caller = new Client({name:'caller',version:'1'})
  t.after(() => caller.close())
  await Promise.all([caller.connect(a),relay(app.locals.room).connect(b)])
  await Promise.all(['claude','codex'].map(async name => {
    const attachments=name==='codex'?[{name:'test.png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFElEQVQYlWNgEPyPDzGMSv/HDAMA9gtqQTyt610AAAAASUVORK5CYII='}]:undefined
    const res = await caller.callTool({name:'ask_'+name,arguments:{question:'Test?',attachments,seconds:8}})
    assert.equal(JSON.parse(res.content[0].text).advice,name+' advice')
  }))
  const reply = await caller.callTool({name:'ask_peer',arguments:{provider:'antigravity',question:'Test?',model:'example',effort:'max',seconds:8}})
  assert.equal(JSON.parse(reply.content[0].text).advice,'antigravity advice')
  assert.equal(results.length,3)
})
