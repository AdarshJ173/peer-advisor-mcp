const el=id=>document.getElementById(id)
const statusText=text=>el('status').textContent=text
window.addEventListener('pagehide',()=>{el('secret').value=''})
async function run(action){
  const secret=el('secret').value.trim()
  if(!secret){el('secret').focus();return statusText('Enter your relay secret first.')}
  el('secret').value=''
  el('upload').disabled=el('download').disabled=true
  try{
    await action(async (url,options={})=>{
      const res=await fetch(url,{...options,redirect:'error',headers:{...options.headers,Authorization:'Bearer '+secret}})
      if(!res.ok)throw new Error(({401:'Check the relay secret.',403:'Access denied.',404:'Unknown or expired file.',413:'File too large.',429:'Busy. Try again shortly.'})[res.status]||'Request failed. Check file name, size and relay capacity.')
      return res
    })
  }catch(error){statusText(error.message)}
  finally{el('upload').disabled=el('download').disabled=false}
}
el('upload').onclick=()=>{
  const files=[...el('pick').files]
  if(!files.length||files.length>4||files.some(f=>!f.size||f.size>16777216))return statusText('Choose 1–4 nonempty files up to 16 MiB each.')
  run(async request=>{
    el('result').hidden=true
    el('refs').value=''
    el('list').replaceChildren()
    for(const file of files){
      statusText('Uploading '+file.name+'…')
      const res=await request('/files',{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)}})
      const info=await res.json()
      el('refs').value+='[file:'+info.id+']\n'
      const row=document.createElement('li')
      row.textContent=info.name+' · '+info.preview+(info.truncated?' (excerpt)':'')+' · expires '+new Date(info.expiresAt).toLocaleTimeString()
      el('list').append(row)
      el('result').hidden=false
    }
    statusText('Uploaded. Copy the references above.')
  })
}
el('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(el('refs').value);statusText('Copied.')}
  catch{el('refs').select();statusText('Copy the selected references.')}
}
el('download').onclick=()=>run(async request=>{
  const id=el('id').value.trim().replace(/^\[file:(.+)\]$/,'$1')
  if(!/^[0-9a-f-]{36}$/.test(id))throw new Error('Enter one file ID.')
  const res=await request('/files/'+id)
  const a=document.createElement('a')
  a.href=URL.createObjectURL(await res.blob())
  a.download=decodeURIComponent(res.headers.get('Content-Disposition').split("''")[1])
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
  statusText('Download requested.')
})
