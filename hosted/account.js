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
