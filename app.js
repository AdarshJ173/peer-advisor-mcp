import express from 'express'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { auth } from './auth.js'
import { relay } from './relay.js'

export function createApp(origin, secret) {
  const app = express()
  app.disable('x-powered-by')
  const authorize = auth(app, origin, secret)
  app.get('/health', (_,res) => res.json({ ok: true }))
  app.get('/', (_,res) => res.type('text').send('Peer Advisor MCP\nConnect to ' + origin + '/mcp with OAuth.'))
  app.use('/mcp', (req,res,next) => {
    if (req.headers.origin && req.headers.origin !== origin) return res.sendStatus(403)
    next()
  }, authorize)
  app.post('/mcp', express.json({ limit: '512kb' }), async (req,res) => {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    const server = relay(req.auth.extra?.isolated)
    res.once('close', () => server.close().catch(() => {}))
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  })
  app.all('/mcp', (_,res) => res.set('Allow','POST').sendStatus(405))
  app.use((err,req,res,next) => {
    if (!res.headersSent) res.sendStatus(err.status === 413 ? 413 : 400)
    else res.end()
  })
  return app
}
