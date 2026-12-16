import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { z } from 'zod'

async function setup(t) {
  const home = await mkdtemp(join(tmpdir(), 'advisor-'))
  const clients = []
  t.after(async () => {
    await Promise.all(clients.map(c => c.close()))
    await rm(home, { force: true, recursive: true })
  })
  async function connect(role) {
    const client = new Client({ name: 'test', version: '1' })
    const transport = new StdioClientTransport({ command: process.execPath,
      args: ['legacy/index.js', role], env: { HOME: home, PATH: home + ':' + process.env.PATH,
        OPENAI_API_KEY: 'must-not-pass', PEER_GITHUB_TOKEN: 'must-not-pass' } })
    await client.connect(transport)
    clients.push(client)
    return client
  }
  const [claude, codex] = await Promise.all(['claude','codex'].map(connect))
  return { home, claude, codex }
}
const call = (client, name, args = {}) => client.callTool({ name, arguments: args })
const text = r => r.content[0].text

test('channel round trip and role boundaries', { timeout: 12000 }, async t => {
  const { claude, codex } = await setup(t)
  assert.deepEqual((await codex.listTools()).tools.map(x => x.name), ['ask_claude'])
  assert.ok(claude.getServerCapabilities().experimental['claude/channel'])
  const args = { question: 'How to test?\n🧪' }
  assert.equal((await call(codex, 'ask_claude', args)).isError, true)
  const event = new Promise(resolve => claude.setNotificationHandler(z.object({
    method: z.literal('notifications/claude/channel'), params: z.any()
  }), resolve))
  assert.match(text(await call(claude, 'listen')), /Receiving/)
  const response = call(codex, 'ask_claude', args)
  const { params } = await event
  assert.equal(params.content, args.question)
  assert.equal((await call(claude, 'ask_codex', args)).isError, true)
  assert.equal((await call(claude, 'reply', {request_id: crypto.randomUUID(), answer:'oops'})).isError, true)
  const reply = { request_id: params.meta.request_id, answer: 'Use a fixture.' }
  assert.match(text(await call(claude, 'reply', reply)), /sent/)
  assert.match(text(await response), /Use a fixture/)
  assert.equal((await call(claude, 'reply', reply)).isError, true)
  await call(claude, 'stop_listening')
  assert.equal((await call(codex, 'ask_claude', args)).isError, true)
})

test('CLI invocation, isolated credentials, model validation and login guard', async t => {
  const { home, claude } = await setup(t)
  const file = join(home,'codex')
  await writeFile(file, `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
if (process.env.OPENAI_API_KEY || process.env.PEER_GITHUB_TOKEN) process.exit(1)
if (args[0] === 'login') console.error('Logged in using ChatGPT')
else fs.writeFileSync(args[args.indexOf('-o')+1], JSON.stringify(args)+fs.readFileSync(0,'utf8'))
`, { mode: 0o700 })
  const args = { question: '--flag $(test)', model: 'example', effort: 'high' }
  const output = text(await call(claude, 'ask_codex', args))
  assert.match(output, /example/)
  assert.match(output, /high/)
  assert.match(output, /read-only/)
  assert.ok(output.endsWith(args.question))
  assert.equal((await call(claude, 'ask_codex', {...args, model:'--help'})).isError, true)
  await writeFile(file, '#!/bin/sh\necho "Logged in with an API key"\n')
  assert.equal((await call(claude, 'ask_codex', args)).isError, true)
})

test('cancelling a caller releases the channel and rejects late replies', { timeout: 12000 }, async t => {
  const { claude, codex } = await setup(t)
  const event = new Promise(resolve => claude.setNotificationHandler(z.object({
    method: z.literal('notifications/claude/channel'), params: z.any()
  }), resolve))
  await call(claude, 'listen')
  const abort = new AbortController()
  const pending = codex.callTool({ name: 'ask_claude', arguments: { question: 'cancel me' } },
    undefined, { signal: abort.signal })
  const { params } = await event
  abort.abort()
  await assert.rejects(pending)
  await new Promise(resolve => setTimeout(resolve, 200))
  const late = await call(claude, 'reply', { request_id: params.meta.request_id, answer: 'late' })
  assert.equal(late.isError, true)
})

test('reject a shared directory before listening', async t => {
  const { home, claude } = await setup(t)
  const { mkdir, chmod } = await import('node:fs/promises')
  const dir = join(home, '.peer-advisor')
  await mkdir(dir)
  await chmod(dir, 0o755)
  assert.equal((await call(claude, 'listen')).isError, true)
})
