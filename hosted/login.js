import {createHash} from 'node:crypto'
import {nonce} from './accounts.js'

const providers = {
  github: ['https://github.com/login/oauth/authorize','https://github.com/login/oauth/access_token','https://api.github.com/user',''],
  google: ['https://accounts.google.com/o/oauth2/v2/auth','https://oauth2.googleapis.com/token','https://openidconnect.googleapis.com/v1/userinfo','openid']
}
const session='__Host-peer'
const flow='__Host-signin'
const options={secure:true,httpOnly:true,sameSite:'lax',path:'/'}
const cookie=(req,name)=>req.get('cookie')?.split(/; */).find(s=>s.startsWith(name+'='))?.slice(name.length+1)
export function login(app,origin,accounts,env,request=fetch) {
  const pending=new Map()
  const enabled=Object.keys(providers).filter(p=>env[p.toUpperCase()+'_ID'] && env[p.toUpperCase()+'_SECRET'])
  if (!enabled.length && env.PUBLIC_SIGNUP==='yes') throw Error('Configure an identity provider')
  const members=new Set((env.BETA_SUBJECTS||'').split(',').map(s=>s.trim()).filter(Boolean))
  if(!members.size && env.PUBLIC_SIGNUP!=='yes') throw Error('Set BETA_SUBJECTS first')
  for(const p of enabled) {
    const [authorize,token,profile,scope]=providers[p]
    const client_id=env[p.toUpperCase()+'_ID']
    const client_secret=env[p.toUpperCase()+'_SECRET']
    const path='/signin/'+p
    const redirect_uri=origin+path+'/callback'
    app.get(path,(req,res)=>{
      for(const [state,v] of pending) if(v.until<Date.now()) pending.delete(state)
      if(pending.size>=512)return res.sendStatus(429)
      const state=nonce(), verifier=nonce(), browser=nonce()
      const next=typeof req.query.tab==='string' && /^[\w-]{43}$/.test(req.query.tab)?'/connect/'+req.query.tab:'/account'
      pending.set(state,{browser,p,verifier,next,until:Date.now()+300000})
      const params=new URLSearchParams({client_id,redirect_uri,state,response_type:'code',
        code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'})
      if(scope) params.set('scope',scope)
      res.cookie(flow,browser,{...options,maxAge:300000}).redirect(authorize+'?'+params)
    })
    app.get(path+'/callback',async(req,res)=>{
      const {state,code}=req.query
      const s=pending.get(state)
      if(!s || s.p!==p || s.browser!==cookie(req,flow) || s.until<Date.now() || typeof code!=='string') return res.sendStatus(403)
      pending.delete(state)
      res.clearCookie(flow,options)
      const opts=()=>({redirect:'error',signal:AbortSignal.timeout(8000)})
      const r=await request(token,{...opts(),method:'POST',headers:{accept:'application/json'},
        body:new URLSearchParams({client_id,client_secret,code,redirect_uri,code_verifier:s.verifier,grant_type:'authorization_code'})})
      if(!r.ok)return res.sendStatus(403)
      const {access_token}=await r.json()
      if(!access_token)return res.sendStatus(403)
      const info=await request(profile,{...opts(),headers:{authorization:'Bearer '+access_token,accept:'application/json'}})
      if(!info.ok)return res.sendStatus(403)
      const data=await info.json()
      const id=p==='github'?data.id:data.sub
      if(!id || !/^\d{1,64}$/.test(String(id)))return res.sendStatus(403)
      const subject=p+':'+id
      if(env.PUBLIC_SIGNUP!=='yes' && !members.has(subject))
        return res.status(403).type('text').send('Private beta. Ask the operator to allow '+subject)
      const value=await accounts.login(subject)
      res.cookie(session,value,{...options,maxAge:43200000}).redirect(303,s.next)
    })
  }
  const user=req=>accounts.session(cookie(req,session)||'')
  app.post('/account/logout',async(req,res)=>{
    if(req.get('origin')!==origin)return res.sendStatus(403)
    await accounts.logout(cookie(req,session)||'')
    res.clearCookie(session,options).redirect(303,'/account')
  })
  return {user,enabled}
}
