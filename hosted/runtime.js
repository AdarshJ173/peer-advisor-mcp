import {journal} from './journal.js'
import {persistJobs} from '../relay.js'
import {persistFiles} from '../attachments.js'
import { createApp } from '../app.js'
import { accounts } from './accounts.js'
import { dashboard } from './dashboard.js'

export async function hostedApp(db,origin,key,directory,env,request) {
  const store=await accounts(db,key,origin)
  const windows=new Map()
  const disk=journal(directory,key,origin)
  persistJobs(disk)
  persistFiles(disk)
  const server=createApp(origin,key,undefined,directory,app=>{
    app.set('trust proxy',1)
    app.use((req,res,next)=>{
      res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'Referrer-Policy':'strict-origin','Content-Security-Policy':"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"})
      const now=Date.now()
      const path=req.path.toLowerCase()
      const limit=path.startsWith('/register')?10:path.startsWith('/mcp')?240:80
      const bucket=limit+':'+req.ip
      if(windows.size>=4096)for(const [k,v] of windows)if(v.end<=now)windows.delete(k)
      let slot=windows.get(bucket)
      if(!slot||slot.end<=now){
        if(windows.size>=4096)return res.sendStatus(429)
        slot={count:0,end:now+60000}
        windows.set(bucket,slot)
      }
      if(++slot.count>limit)return res.set('Retry-After','60').sendStatus(429)
      next()
    })
    let uploads=0
    app.use('/account/upload',(req,res,next)=>{
      if(uploads>=2)return res.sendStatus(429)
      uploads++
      res.once('close',()=>uploads--)
      next()
    })
    app.get('/',(_,res)=>res.redirect('/account'))
    app.get('/ready',async(_,res)=>{
      try{await db.query('SELECT 1');res.sendStatus(200)}catch{res.sendStatus(503)}
    })
    return dashboard(app,origin,store,env,request)
  })
  const close=server.locals.closeAuth
  server.locals.closeAuth=()=>{disk.close();close()}
  return server
}
