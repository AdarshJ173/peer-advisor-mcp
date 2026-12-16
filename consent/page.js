const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon = path => `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`
const lock = icon('M6 10h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z M7 10V7a5 5 0 0 1 10 0v3 M12 15v2')
const out = icon('M14 3h7v7 M21 3L10 14 M10 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5')
const copy = icon('M9 9h12v12H9z M15 5V3H3v12h2')

function page(res,title,body) {
  return res.set({
    'Content-Security-Policy':"default-src 'none'; img-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy':'strict-origin',
    'Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff',
    'X-Robots-Tag':'noindex, nofollow, noarchive'
  }).send(`<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Peer Advisor</title>
<link rel="icon" href="/docs/mark.svg"><link rel="stylesheet" href="/consent/style.css">
<script defer src="/consent/form.js"></script></head>
<body><main><header><img src="/docs/mark.svg" width="37" height="37" alt="">Peer Advisor <span>MCP</span></header>
<h1>${title}</h1>${body}</main></body></html>`)
}

export function message(res,status,title,text) {
  return page(res.status(status),title,`<p role="${status===200?'status':'alert'}">${text}</p>`)
}

export function approval(res,grant,wrong=false) {
  const site = escape(new URL(grant.redirectUri).origin)
  const link = '/connect/'+grant.tab
  const notice = grant.terminal
    ? 'Allow this terminal to test an isolated inbox for ten minutes. It cannot access your main inbox.'
    : 'This client can read questions and send replies in your private relay. Approve only if you started this connection.'
  return page(res,'Connect Peer Advisor',`
<div class="site">${lock}<span>${grant.terminal?'Cloud terminal':site}</span></div>
<p>${notice}</p>
<form method="post" action="/approve">
<input type="hidden" name="key" value="${grant.key}">
<label for="secret">Relay secret</label>
<div class="field">
<input type="password" id="secret" name="secret" placeholder="Paste your relay secret" autocomplete="off" autocapitalize="none" spellcheck="false" required aria-describedby="hint${wrong?' error':''}" ${wrong?'aria-invalid="true"':''}>
<button id="show" type="button" aria-controls="secret" hidden>Show</button>
</div>
${wrong?'<p role="alert" id="error">That secret didn’t match. Copy the value of PEER_SECRET, without the variable name or quotes.</p>':''}
<details id="hint"><summary>Where do I find my secret?</summary><p>In Railway, open the Peer Advisor service, then Variables. Copy the value of <strong>PEER_SECRET</strong>. For another host, use the secret set by the relay owner. Keep it out of chat.</p></details>
<button class="primary" type="submit">Approve ${icon('M4 12h16m-6-6 6 6-6 6')}</button>
</form>
<section aria-label="Browser options"><div class="links">
<a id="tab" href="${link}" target="_blank" rel="noopener noreferrer">${out}New tab</a>
<button hidden id="copy" type="button">${copy}Copy link</button>
</div>
<p id="feedback" role="status"></p>
<p>To use your usual browser, choose <strong>Open in browser</strong> from the ⋮ menu or paste the link there. The link expires in five minutes. Keep it private.</p></section>`)
}
