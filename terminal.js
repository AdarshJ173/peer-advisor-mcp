import { randomBytes, createHash } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'

export async function authorizeTest(origin, present, interval = 3000) {
  const redirect_uri = origin + '/terminal'
  const resource = origin + '/mcp'
  async function post(path, fields, json = false) {
    const res = await fetch(origin+path, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(15000),
      headers:json ? {'Content-Type':'application/json'} : {},
      body:json ? JSON.stringify(fields) : new URLSearchParams(fields)
    })
    if (!res.ok) throw new Error(path + ' returned HTTP ' + res.status)
    if (res.status !== 204) return res.json()
  }
  const { client_id } = await post('/register',{
    client_name:'Peer Advisor isolated cloud test',redirect_uris:[redirect_uri],
    token_endpoint_auth_method:'none',grant_types:['authorization_code']
  },true)
  const code_verifier = randomBytes(48).toString('base64url')
  const code_challenge = createHash('sha256').update(code_verifier).digest('base64url')
  const params = { client_id, resource, redirect_uri }
  await present(origin+'/authorize?'+new URLSearchParams({
    ...params,response_type:'code',code_challenge_method:'S256',code_challenge,scope:'peer'
  }))
  const end = Date.now()+300000
  while (Date.now() < end) {
    const result = await post('/terminal',{ client_id,code_verifier })
    if (result) return post('/token',{
      ...params,grant_type:'authorization_code',code:result.code,code_verifier
    })
    await pause(interval)
  }
  throw new Error('No browser approval received in five minutes.')
}
