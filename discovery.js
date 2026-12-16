import express from 'express'
import { fileURLToPath } from 'node:url'
import { base, repo } from './guide.js'

export function discovery(app, origin) {
  const folder = fileURLToPath(new URL('./docs/',import.meta.url))
  const endpoint = origin + '/mcp'
  app.get('/', (_,res) => res.redirect(302,base))
  app.get('/robots.txt', (_,res) => res.type('text').send('User-agent: *\nAllow: /\nDisallow: /authorize\nDisallow: /approve\nDisallow: /token\nSitemap: '+base+'sitemap.xml\n'))
  app.use('/docs', express.static(folder,{setHeaders: (res,path) => {
    res.set('Link','<'+base+path.slice(folder.length).replace(/^index\.html$/,'')+'>; rel="canonical"')
  }}))
  for (const name of ['llms.txt','llms-full.txt','llm.txt','tools.json','sitemap.xml','sitemaps.xml']) {
    app.get('/'+name,(_,res)=>res.sendFile(name,{root:folder}))
  }
  app.get('/.well-known/peer-advisor.json', (_,res) => res.json({
    name:'Peer Advisor MCP',endpoint,transport:'streamable-http',documentation:base,
    llms:base+'llms.txt',schemas:base+'tools.json',repository:repo,
    oauth:origin+'/.well-known/oauth-protected-resource/mcp'
  }))
  app.use('/mcp',(req,res,next) => {
    res.vary('Accept').vary('Authorization').vary('MCP-Protocol-Version')
    res.set('Link','<'+base+'>; rel="service-doc", <'+base+'llms.txt>; rel="describedby"; type="text/plain", <'+base+'tools.json>; rel="service-desc"; type="application/json"')
    // Leave OAuth challenges and the optional MCP event stream negotiation intact.
    const accept = req.get('accept') || ''
    if (!['GET','HEAD'].includes(req.method) || req.headers.authorization || req.get('mcp-protocol-version') || accept.includes('text/event-stream')) return next()
    if (accept.includes('text/html')) return res.redirect(302,base)
    if (!accept || accept === '*/*' || accept.includes('text/plain')) return res.sendFile('llms.txt',{root:folder})
    if (accept.includes('application/json')) return res.json({name:'Peer Advisor MCP',endpoint,documentation:base,guide:base+'llms.txt',tools:base+'tools.json'})
    next()
  })
}
