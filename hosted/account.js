const button=document.querySelector('#upload')
button?.addEventListener('click',async()=>{
  const output=document.querySelector('output')
  const file=document.querySelector('#file').files[0]
  if(!file?.size||file.size>16*1024*1024){
    output.textContent='Choose a nonempty file up to 16 MiB.'
    return
  }
  button.disabled=true
  output.textContent='Uploading…'
  try{
    const response=await fetch('/account/upload',{method:'POST',redirect:'error',body:file,
      headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)}})
    if(!response.ok)throw Error()
    const {id}=await response.json()
    const marker=document.createElement('code')
    marker.textContent='[file:'+id+']'
    const download=document.createElement('a')
    download.href='/account/file/'+id
    download.textContent='Download original'
    output.replaceChildren(marker,download)
  }catch{output.textContent='Upload failed. Check your session, file size and available space.'}
  finally{button.disabled=false}
})

const feedback=document.querySelector('#connection')
for(const copy of document.querySelectorAll('[data-copy]')){
  copy.addEventListener('click',async()=>{
    const source=document.getElementById(copy.dataset.copy)
    try{
      await navigator.clipboard.writeText(source.textContent)
      copy.textContent='Copied'
    }catch{
      window.getSelection().selectAllChildren(source)
      copy.textContent='Selected • use Copy'
    }
  })
}
const check=document.querySelector('#check')
check?.addEventListener('click',async()=>{
  check.disabled=true
  feedback.textContent='Checking your workspace…'
  try{
    const response=await fetch('/account/check',{method:'POST',redirect:'error'})
    if(!response.ok)throw Error()
    const {tools,recent,configured,external}=await response.json()
    const rows=[
      ['Relay',tools+' tools responded to discovery. The status check passed.'],
      ['App',external?'An authorized app called advisor_status at '+new Date(external).toLocaleTimeString()+'.':'No app status call recorded in the last 10 minutes or since restart. Try step 2.'],
      ['Advisors',recent?recent+' inboxes polled in the last 45 seconds.':'No recent polls. A connected app can still send requests.'],
      ['Claude task',configured?'Trigger saved. A reply still needs a successful task run.':'No on-demand trigger saved.']
    ]
    feedback.replaceChildren(...rows.map(([label,detail])=>{
      const row=document.createElement('p')
      const title=document.createElement('strong')
      title.textContent=label
      row.append(title,document.createTextNode(detail))
      return row
    }))
  }catch{feedback.textContent='Check failed. Refresh this page and sign in again if prompted.'}
  finally{check.disabled=false}
})
