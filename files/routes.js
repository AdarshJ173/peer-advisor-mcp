import express from 'express'
import {storeFile,fileInfo,lookupFile} from '../attachments.js'

export function fileRoutes(app,origin,authorize){
  app.use('/files',(req,res,next)=>{
    res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
      'X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; connect-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
    if(req.headers.origin && req.headers.origin!==origin)return res.sendStatus(403)
    next()
  })
  for(const [route,file] of [['','index.html'],['/client.js','client.js'],['/style.css','style.css']])
    app.get('/files'+route,(_,res)=>res.sendFile(file,{root:import.meta.dirname}))
  app.use('/files',authorize,(req,res,next)=>{
    if(req.auth.extra?.worker)return res.sendStatus(403)
    req.room=req.auth.extra?.isolated??app.locals.room
    next()
  })
  let uploads=0
  app.post('/files',(req,res,next)=>{
    if(uploads>=2)return res.sendStatus(429)
    if(!req.is('application/octet-stream'))return res.sendStatus(415)
    uploads++
    res.once('close',()=>uploads--)
    next()
  },express.raw({type:'application/octet-stream',limit:'16mb',inflate:false}),async(req,res)=>{
    try{
      const f=await storeFile(req.room,decodeURIComponent(req.get('X-File-Name')||''),req.body)
      res.status(201).json(fileInfo(f))
    }catch{res.status(400).send('Check file size, name and available space.')}
  })
  app.get('/files/:id',(req,res)=>{
    try{
      const {meta,data}=lookupFile(req.room,req.params.id)
      res.set('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(meta.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)))
      res.type('application/octet-stream').send(data)
    }catch{res.sendStatus(404)}
  })
}
