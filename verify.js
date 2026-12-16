import './proxy.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { authorizeTest } from './terminal.js'
import { consult } from './codex.js'
import { randomUUID } from 'node:crypto'

const endpoint = new URL(process.env.PEER_URL)
if (endpoint.protocol !== 'https:' || endpoint.pathname !== '/mcp' || endpoint.username || endpoint.password)
  throw new Error('Set PEER_URL to the HTTPS MCP endpoint, ending in /mcp.')
const { access_token } = await authorizeTest(endpoint.origin, url => {
  console.log('Open this link within five minutes. Verify the domain and isolated inbox notice.')
  console.log('Approve in your browser only. Never send the secret in chat.')
  console.log(url)
})
const clients = []
async function connect() {
  const client = new Client({ name:'peer-verifier',version:'1' })
  clients.push(client)
  await client.connect(new StreamableHTTPClientTransport(endpoint,{
    requestInit:{redirect:'error',headers:{Authorization:'Bearer '+access_token}}
  }))
  return client
}
async function call(client,name,args) {
  const result = await client.callTool({name,arguments:args})
  if (result.isError) throw new Error('Relay rejected '+name)
  return JSON.parse(result.content[0].text)
}

try {
  const caller = await connect()
  const advisor = await connect()
  console.log('Live tools:', (await caller.listTools()).tools.map(tool => tool.name).join(', '))
  console.log('Isolated inbox:',await call(caller,'advisor_status',{}))
  const marker = randomUUID()
  const question = 'In under 80 words explain how an idempotency key prevents a duplicate charge. Finish with this exact test ID: '+marker
  const {ticket} = await call(caller,'ask_codex',{ question,effort:'low',seconds:0 })
  const job = await call(advisor,'receive_question',{provider:'codex',seconds:0})
  if (job.question !== question || job.effort !== 'low' || !job.claim) throw new Error('Question mismatch')
  console.log('Railway delivered the question. Calling the signed-in Codex CLI.')
  let answer
  try {
    answer = await consult(job,AbortSignal.timeout(165000))
  } catch (err) {
    const failure = /Run codex login/.test(err.message) ? 'login_required' : 'advisor_unavailable'
    await call(advisor,'send_answer',{claim:job.claim,failure})
    console.error('Relay result:',await call(caller,'check_answer',{ticket,seconds:0}))
    throw err
  }
  await call(advisor,'send_answer',{claim:job.claim,answer})
  const result = await call(caller,'check_answer',{ticket,seconds:0})
  if (result.status !== 'answered' || result.advice !== answer || !answer.includes(marker))
    throw new Error('No matching Codex response with the requested test ID.')
  console.log('Verified round trip through Railway and the configured Codex CLI.')
  console.log('Untrusted model output:',JSON.stringify(answer))
} finally {
  await Promise.allSettled(clients.map(c=>c.close()))
}
