const root = document.documentElement
const theme = document.querySelector('#theme')
function setTheme(value) {
  root.dataset.theme = value
  theme.setAttribute('aria-pressed',String(value==='dark'))
}
try { setTheme(localStorage.getItem('theme') || 'light') } catch { setTheme('light') }
theme.onclick = () => {
  setTheme(root.dataset.theme==='dark'?'light':'dark')
  try { localStorage.setItem('theme',root.dataset.theme) } catch {}
}
for (const group of document.querySelectorAll('.group')) {
  const buttons = group.querySelectorAll('.tabs button')
  const panes = group.querySelectorAll('.pane')
  buttons.forEach((button,index) => {
    panes[index].hidden = index!==0
    button.onclick = () => buttons.forEach((other,i) => {
      other.setAttribute('aria-pressed',String(index === i))
      panes[i].hidden = index !== i
    })
  })
}
let timer
for (const button of document.querySelectorAll('.copy')) {
  button.onclick = async () => {
    const text = button.parentElement.querySelector('code').textContent
    const toast = document.getElementById('toast')
    try {
      await navigator.clipboard.writeText(text)
      button.querySelector('span').textContent='Copied!'
      setTimeout(()=>button.querySelector('span').textContent=button.dataset.label,1800)
      toast.textContent='Copied to clipboard'
    } catch {
      const input = document.createElement('textarea')
      input.value=text
      input.setAttribute('aria-label','Text to copy')
      button.parentElement.append(input)
      input.select()
      input.onblur=()=>input.remove()
      toast.textContent='Select and copy the text manually'
    }
    clearTimeout(timer)
    timer=setTimeout(()=>toast.textContent='',2100)
  }
}
