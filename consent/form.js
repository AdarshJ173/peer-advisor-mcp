const input = document.getElementById('secret')
if (input) {
  const show = document.getElementById('show')
  const copy = document.getElementById('copy')
  const status = document.getElementById('feedback')
  show.hidden = copy.hidden = false
  show.onclick = () => {
    input.type = input.type === 'password' ? 'text' : 'password'
    show.textContent = input.type === 'text' ? 'Hide' : 'Show'
  }
  copy.onclick = async () => {
    const url = document.getElementById('tab').href
    try {
      await navigator.clipboard.writeText(url)
      status.textContent = 'Link copied. Open it in your browser and paste your secret there.'
    } catch {
      const field = document.createElement('input')
      field.readOnly = true
      field.setAttribute('aria-label','Private approval link')
      field.value = url
      status.replaceChildren('Select and copy this link.',field)
      field.select()
    }
  }
  window.addEventListener('pagehide', () => { input.value = '' })
}
