import { base } from './guide.js'
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto'
import { mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js'
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js'
import { InvalidGrantError, InvalidTokenError, InvalidClientMetadataError } from '@modelcontextprotocol/sdk/server/auth/errors.js'
import express from 'express'

const nonce = () => randomBytes(32).toString('base64url')
const hash = s => createHash('sha256').update(s).digest()
const now = () => Math.floor(Date.now()/1000)

export function auth(app, origin, secret) {
  if (!secret || secret.length < 32) throw new Error('Set a random PEER_SECRET of 32+ characters.')
  const resource = new URL('/mcp', origin)
  const records = new Map()
  function save(key, value, seconds) {
    if (records.size >= 4096) {
      for (const [k, v] of records) if (v.expires <= now()) records.delete(k)
      if (records.size >= 4096) throw new Error('Capacity reached')
    }
    records.set(key, { value, expires: now() + seconds })
    return key
  }
  function get(key) {
    const record = records.get(key)
    if (record?.expires > now()) return record.value
  }
  function verify(client, key, target) {
    const grant = get(key)
    if (!grant || grant.clientId !== client.client_id || (target && target.href !== resource.href))
      throw new InvalidGrantError('Invalid grant or resource')
    return grant
  }
  const terminalUri = origin + '/terminal'
  function issue(clientId, terminal = false) {
    const grant = { clientId, scopes: ['peer'], resource }
    const token = nonce()
    if (terminal) {
      save('access:'+token, { ...grant, token, expiresAt: now()+600, extra:{ isolated:nonce() } },600)
      return { token_type:'Bearer',access_token:token,expires_in:600,scope:'peer' }
    }
    save('access:'+token, { ...grant, token, expiresAt: now()+3600 }, 3600)
    const refresh = nonce()
    save('refresh:'+refresh, grant, 604800)
    return { token_type: 'Bearer', access_token: token, refresh_token: refresh, expires_in: 3600, scope: 'peer' }
  }
  const matches = key => typeof key === 'string' && timingSafeEqual(hash(key),hash(secret))
  const provider = {
    clientsStore: {
      getClient: async id => get('client:'+id),
      async registerClient(client) {
        for (const uri of client.redirect_uris) {
          const url = new URL(uri)
          const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
          if (url.hash || url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:')))
            throw new InvalidClientMetadataError('Use HTTPS or HTTP loopback')
        }
        save('client:'+client.client_id, client, 2592000)
        return client
      }
    },
    async authorize(client, params, res) {
      if ((params.resource && params.resource.href !== resource.href) ||
          params.scopes?.some(scope => scope !== 'peer')) return res.sendStatus(400)
      const key = nonce()
      save('approval:'+key, { ...params, clientId: client.client_id }, 300)
      const destination = new URL(params.redirectUri).origin
      const notice = params.redirectUri === terminalUri
        ? 'Allow one cloud terminal to test an isolated inbox for ten minutes. It cannot access your main inbox.'
        : 'The client at <strong>' + destination + '</strong> can read and answer questions in your private relay.'
      res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        .set('Referrer-Policy','strict-origin').set('Cache-Control','no-store')
        .send(`<meta name="viewport" content="width=device-width"><title>Peer Advisor</title>
        <h1>Connect Peer Advisor</h1><p>Approve only if you initiated this connection.
        ${notice}</p>
        <form method="post" action="/approve"><input type="hidden" name="key" value="${key}">
        <label>Relay secret <input type="password" name="secret" required></label>
        <button>Approve</button></form>`)
    },
    async challengeForAuthorizationCode(client, code) {
      return verify(client, 'code:'+code).codeChallenge
    },
    async exchangeAuthorizationCode(client, code, verifier, redirect, target) {
      const grant = verify(client, 'code:'+code, target)
      if (redirect !== grant.redirectUri) throw new InvalidGrantError('Redirect mismatch')
      records.delete('code:'+code)
      return issue(grant.clientId, redirect === terminalUri)
    },
    async exchangeRefreshToken(client, token, scopes, target) {
      const grant = verify(client, 'refresh:'+token, target)
      if (scopes?.some(scope => scope !== 'peer')) throw new InvalidGrantError('Invalid scope')
      records.delete('refresh:'+token)
      return issue(grant.clientId)
    },
    async verifyAccessToken(token) {
      if (matches(token)) return { token, clientId:'owner', expiresAt:now()+3600, scopes:['peer'], resource }
      const info = get('access:'+token)
      if (!info) throw new InvalidTokenError('Sign in again')
      return info
    },
    async revokeToken(client, {token}) {
      for (const prefix of ['access:', 'refresh:'])
        if (get(prefix+token)?.clientId === client.client_id) records.delete(prefix+token)
    }
  }
  app.post('/approve', express.urlencoded({extended:false,limit:'4kb'}), (req,res) => {
    const key = 'approval:'+req.body.key
    const grant = get(key)
    if (req.headers.origin !== origin || !grant || !matches(req.body.secret)) return res.sendStatus(403)
    records.delete(key)
    const url = new URL(grant.redirectUri)
    const code = nonce()
    save('code:'+code, grant, 90)
    if (grant.redirectUri === terminalUri) {
      save('terminal:'+grant.clientId+':'+grant.codeChallenge,code,90)
      return res.set('Cache-Control','no-store').type('text').send('Cloud test approved. Return to the terminal.')
    }
    url.searchParams.set('code',code)
    if (grant.state) url.searchParams.set('state',grant.state)
    res.set('Cache-Control','no-store').redirect(303,url.href)
  })
  // A cloud terminal cannot receive a browser redirect to localhost.
  // Release the one-time code only to the process holding its PKCE verifier.
  app.post('/terminal', express.urlencoded({extended:false,limit:'4kb'}), (req,res) => {
    res.set('Cache-Control','no-store')
    const {client_id,code_verifier} = req.body
    if (typeof client_id !== 'string' || typeof code_verifier !== 'string') return res.sendStatus(400)
    const key = 'terminal:'+client_id+':'+hash(code_verifier).toString('base64url')
    const code = get(key)
    if (!code) return res.sendStatus(204)
    records.delete(key)
    res.json({code})
  })
  app.use(mcpAuthRouter({ provider, serviceDocumentationUrl:new URL(base), resourceName:'Peer Advisor MCP', issuerUrl: new URL(origin), resourceServerUrl: resource, scopesSupported:['peer'] }))
  return requireBearerAuth({ verifier: provider, requiredScopes:['peer'], expectedResource: resource,
    resourceMetadataUrl: origin+'/.well-known/oauth-protected-resource/mcp' })
}
