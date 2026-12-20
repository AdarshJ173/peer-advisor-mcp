import {fileRoutes} from './files/routes.js'
import { randomUUID } from 'node:crypto'
import { discovery } from './discovery.js'
import express from 'express'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { auth } from './auth.js'
import { relay } from './relay.js'

export function createApp(origin, secret, wakeClaude, directory, install) {
  const app = express()
  app.locals.room = randomUUID()
  app.disable('x-powered-by')
  const hosted = install?.(app)
  const authorize = auth(app, origin, secret, directory, hosted)
  app.get('/health', (_,res) => res.json({ ok: true }))
  discovery(app, origin)
  fileRoutes(app,origin,authorize)
  app.use('/mcp', (req,res,next) => {
    if (req.headers.origin && req.headers.origin !== origin) return res.sendStatus(403)
    next()
  }, authorize)
  app.post('/mcp', express.json({ limit: '512kb' }), async (req,res) => {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    const room=req.auth.extra?.isolated
    if (hosted && !room) return res.sendStatus(403)
    const server = relay(room ?? app.locals.room, req.auth.extra?.worker,
      hosted ? () => hosted.accounts.wake(room) : room ? undefined : wakeClaude,
      hosted ? target=>hosted.accounts.preference(room,target) : undefined,
      req.auth.extra?.worker ? undefined : hosted?.recordCheck)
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
