import pg from 'pg'
import {mkdirSync} from 'node:fs'
import {hostedApp} from './runtime.js'

const {PUBLIC_URL,HOSTED_KEY,DATABASE_URL,HOSTED_DIR,PORT}=process.env
if(!PUBLIC_URL?.startsWith('https://') || new URL(PUBLIC_URL).origin!==PUBLIC_URL ||
  !DATABASE_URL || !HOSTED_DIR || process.env.PEER_SECRET) throw Error('Check hosted deployment isolation and settings')
process.umask(0o077)
mkdirSync(HOSTED_DIR,{recursive:true,mode:0o700})
const db=new pg.Pool({connectionString:DATABASE_URL,max:8,connectionTimeoutMillis:5000,statement_timeout:5000})
db.on('error',()=>console.error('Database connection lost'))
const app=await hostedApp(db,PUBLIC_URL,HOSTED_KEY,HOSTED_DIR,process.env)
const server=app.listen(Number(PORT||3000),'0.0.0.0')
process.once('SIGTERM',()=>{
  server.close(async()=>{
    app.locals.closeAuth()
    await db.end()
  })
})
