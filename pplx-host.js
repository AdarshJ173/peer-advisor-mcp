// Perplexity worker: installs the official CLI on the volume, signs in with
// device auth (link printed to the service logs), then answers the "perplexity" inbox.
import './proxy.js'
import express from 'express'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, existsSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { heartbeat } from './progress.js'
import { consultPerplexity, pplxEnv, bin, parseModels, relayFiles } from './perplexity.js'

const run = promisify(execFile)
const { PEER_URL, PEER_SECRET: secret, PORT } = process.env
const provider = process.env.PPLX_INBOX || 'perplexity'
const root = process.env.PPLX_ROOT || '/data'
const endpoint = new URL(PEER_URL)
if (!secret || secret.length < 32 || endpoint.protocol !== 'https:' || endpoint.pathname !== '/mcp')
  throw new Error('Set PEER_URL (https …/mcp) and PEER_SECRET')
process.umask(0o077)
for (const [k, v] of Object.entries({ PPLX_HOME: root + '/pplx', XDG_DATA_HOME: root + '/share', PPLX_BIN: root + '/bin/perplexity' }))
  process.env[k] ||= v
mkdirSync(process.env.PPLX_HOME, { recursive: true })

let phase = 'installing', completed = 0, lastResult = '', catalog = [], signedOut = false
const transfer = relayFiles(endpoint.origin, secret)
const app = express()
app.get('/health', (_, res) => res.json({ ok: true }))
app.get('/status', (_, res) => res.json({ phase, completed, lastResult }))
app.listen(Number(PORT || 3000), '0.0.0.0')

async function install() {
  if (existsSync(bin()) && !process.env.PPLX_REINSTALL) return
  const script = await (await fetch('https://releases.perplexity.ai/install.sh')).text()
  await new Promise((resolve, reject) => {
    const child = spawn('sh', ['-s', '--', '--no-modify-path'], {
      env: { ...pplxEnv(), PERPLEXITY_BIN_DIR: root + '/bin', PERPLEXITY_NO_MODIFY_PATH: '1' }, stdio: ['pipe', 'inherit', 'inherit'] })
    child.on('error', reject)
    child.on('close', code => code === 0 ? resolve() : reject(new Error('install exit ' + code)))
    child.stdin.end(script)
  })
}
const signedIn = () => run(bin(), ['computer', 'status'], { env: pplxEnv(), timeout: 30000 }).then(() => true, () => false)
function login() {
  phase = 'awaiting_sign_in'
  console.log('Perplexity sign-in: open the link below on your phone and approve it. Do not share the code.')
  return new Promise(resolve => {
    const child = spawn(bin(), ['login', '--device-auth'], { env: pplxEnv(), stdio: ['ignore', 'inherit', 'inherit'] })
    child.on('close', resolve)
    child.on('error', () => resolve(1))
  })
}

async function poll() {
  for (let failures = 0; ;) {
    const client = new Client({ name: 'peer-perplexity', version: '1' })
    const call = async (name, args) => {
      const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 40000 })
      if (r.isError) throw new Error('Relay call failed: ' + r.content?.[0]?.text)
      return JSON.parse(r.content[0].text)
    }
    try {
      await client.connect(new StreamableHTTPClientTransport(endpoint, {
        requestInit: { redirect: 'error', headers: { Authorization: 'Bearer ' + secret } } }))
      if (catalog.length) await call('publish_models', { provider, models: catalog }).catch(err => console.error('publish:', err.message))
      while (!signedOut) {
        phase = 'listening'
        const job = await call('receive_question', { provider, seconds: 25 })
        failures = 0
        if (job.status === 'idle') continue
        phase = 'working'
        const beat = heartbeat(call, job.claim)
        const payload = { claim: job.claim }
        try {
          const { text, attachments } = await consultPerplexity(job, undefined, beat.update, transfer)
          payload.answer = text.slice(0, 64000)
          if (attachments.length) payload.attachments = attachments
        }
        catch (err) { payload.failure = err.failure || 'advisor_unavailable' }
        finally { beat.stop() }
        await call('send_answer', payload)
        lastResult = payload.failure || 'answered'
        if (payload.answer) completed++
        if (payload.failure === 'login_required') signedOut = true
      }
      return
    } catch (err) {
      phase = 'reconnecting'
      console.error('relay:', err.message)
      await sleep(Math.min(30000, 1000 * 2 ** Math.min(5, failures++)))
    } finally { await client.close().catch(() => {}) }
  }
}

for (;;) {
  try { await install() } catch (err) { phase = 'install_error'; console.error(err.message); await sleep(60000); continue }
  if (!await signedIn()) { const code = await login(); if (code !== 0 || !await signedIn()) { await sleep(15000); continue } }
  try {
    const { stdout } = await run(bin(), ['computer', 'models', '--efforts'], { env: pplxEnv(), timeout: 30000 })
    console.log('Available models:\n' + stdout)
    catalog = parseModels(stdout)
    console.log('Parsed ' + catalog.length + ' models and modes for list_models')
  } catch (err) { console.error('models:', String(err.stderr || err.message).slice(-500)) }
  signedOut = false
  // Several receivers, so a slow image does not hold up other questions.
  await Promise.all(Array.from({ length: Number(process.env.PPLX_PARALLEL || 3) }, poll))
}
