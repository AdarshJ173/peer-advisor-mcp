import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createApp } from './app.js'
import { consultPerplexity, relayFiles } from './perplexity.js'

const read = r => { assert.ok(!r.isError, r.content[0].text); return JSON.parse(r.content[0].text) }

test('a generated image travels byte exact from the CLI to a public link and the chat widget', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'images-'))
  const secret = randomBytes(32).toString('hex')
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  let app = createApp(origin, secret, undefined, undefined, join(dir, 'store'))
  server.on('request', (req, res) => app(req, res))
  const client = new Client({ name: 'images', version: '1' })
  t.after(async () => {
    await client.close(); server.close(); server.closeAllConnections(); app.locals.closeAuth()
    delete process.env.PPLX_BIN; rmSync(dir, { recursive: true, force: true })
  })
  await client.connect(new StreamableHTTPClientTransport(new URL(origin + '/mcp'), { requestInit: { headers: { Authorization: 'Bearer ' + secret } } }))
  const call = (name, args) => client.callTool({ name, arguments: args })

  // Noise makes the file large enough to expose truncation.
  const original = await sharp(randomBytes(900 * 700 * 3), { raw: { width: 900, height: 700, channels: 3 } }).png().toBuffer()
  const reference = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'red' } }).png().toBuffer()
  writeFileSync(join(dir, 'original.png'), original)
  writeFileSync(join(dir, 'cli'), `#!${process.execPath}
const fs=require('fs'),a=process.argv
const assets=a.find(x=>x.startsWith('--save-assets=')).slice(14)
if(a[a.indexOf('--timeout')+1]!=='9m'||!fs.readFileSync(0,'utf8').includes('A red fox'))process.exit(1)
if(fs.readFileSync(a[a.indexOf('--attach')+1]).length!==${reference.length})process.exit(1)
fs.mkdirSync(assets+'/sub',{recursive:true})
fs.copyFileSync(${JSON.stringify(join(dir, 'original.png'))},assets+'/sub/red fox.png')
fs.writeFileSync(a[a.indexOf('--output-last-message')+1],'Here is the fox.')
`)
  chmodSync(join(dir, 'cli'), 0o755)
  process.env.PPLX_BIN = join(dir, 'cli')

  const { ticket } = read(await call('generate_image', { prompt: 'A red fox', seconds: 0, attachments: [{ name: 'ref.png', base64: reference.toString('base64') }] }))
  const job = read(await call('receive_question', { provider: 'perplexity', seconds: 0 }))
  assert.equal(job.output, 'image')
  const { text, attachments } = await consultPerplexity(job, undefined, undefined, relayFiles(origin, secret))
  read(await call('send_answer', { claim: job.claim, answer: text, attachments }))
  const answer = read(await call('check_answer', { ticket, seconds: 0 }))
  assert.match(answer.advice, /Here is the fox/)
  const [{ url, name }] = answer.attachments
  assert.equal(name, 'red fox.png')
  assert.match(answer.next, /show_image/)

  const res = await fetch(url)
  assert.equal(res.headers.get('content-type'), 'image/png')
  assert.equal(res.headers.get('cross-origin-resource-policy'), 'cross-origin')
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(original))
  assert.match((await fetch(url + '?download')).headers.get('content-disposition'), /^attachment/)
  assert.equal((await fetch(url.replace(/[a-f0-9]{4}\.png/, '0000.png'))).status, 404)

  const shown = await call('show_image', { urls: [url] })
  assert.equal(shown.structuredContent.images[0].size, original.length)
  assert.equal(shown.content[1].type, 'image')
  assert.ok((await call('show_image', { urls: [origin + '/images/' + '0'.repeat(64) + '.png'] })).isError)
  const tool = (await client.listTools()).tools.find(x => x.name === 'show_image')
  const [resource] = (await client.readResource({ uri: tool._meta.ui.resourceUri })).contents
  assert.equal(resource.mimeType, 'text/html;profile=mcp-app')
  assert.deepEqual(resource._meta.ui.csp.resourceDomains, [origin])

  // Links survive a relay restart.
  app.locals.closeAuth()
  app = createApp(origin, secret, undefined, undefined, join(dir, 'store'))
  assert.ok(Buffer.from(await (await fetch(url)).arrayBuffer()).equals(original))
})
