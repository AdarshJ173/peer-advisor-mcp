import {randomBytes} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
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
let key=HOSTED_KEY
if(!key && process.env.HOSTED_VOLUME_KEY==='yes'){
  const path=join(HOSTED_DIR,'workspace.key')
  if(!existsSync(path)){
    if(existsSync(join(HOSTED_DIR,'peer-oauth.sqlite')) || existsSync(join(HOSTED_DIR,'work.sqlite')))
      throw Error('Restore the existing volume key')
    writeFileSync(path,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600,flush:true})
  }
  key=readFileSync(path,'utf8')
}
const app=await hostedApp(db,PUBLIC_URL,key,HOSTED_DIR,process.env)
const server=app.listen(Number(PORT||3000),'0.0.0.0')
process.once('SIGTERM',()=>{
  server.close(async()=>{
    app.locals.closeAuth()
    await db.end()
  })
})
