const show=document.querySelector('#show')
if (show) {
  show.hidden=false
  const secret=document.querySelector('#secret')
  show.onclick=()=>{
    secret.type=secret.type==='password'?'text':'password'
    show.textContent=secret.type==='password'?'Show':'Hide'
  }
  window.addEventListener('pagehide',()=>{secret.value=''})
}
const copy=document.querySelector('#copy')
if (copy) {
  copy.hidden=false
  copy.onclick=async()=>{
    const code=document.querySelector('#code')
    try {
      await navigator.clipboard.writeText(code.textContent)
      copy.textContent='Copied'
    } catch {
      const range=document.createRange()
      range.selectNodeContents(code)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    }
  }
}
const view=document.querySelector('#state')
async function update() {
  try {
    const res=await fetch('/status',{cache:'no-store'})
    if (res.status===401) return location.replace('/')
    const state=await res.json()
    if (state.phase!==view.dataset.phase || String(state.completed)!==view.dataset.count ||
        (state.lastResult||'')!==view.dataset.result) return location.replace('/')
  } catch {}
  setTimeout(update,view.dataset.phase==='listening'?10000:3000)
}
if(view) setTimeout(update,2000)
