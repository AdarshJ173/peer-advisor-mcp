import {base,url,repo,faq,prompts,setup,reference,clients} from './guide.js'
const esc = s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const copy = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5V4a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v8a2 2 0 0 0 2 2h1"/></svg>'
const arrow = ' <span aria-hidden="true">→</span>'
const button = label=>`<button type="button" class="copy" data-label="${label}">${copy}<span>${label}</span></button>`
const box = (text,label='Copy')=>`<div class="box"><pre><code>${esc(text)}</code></pre>${button(label)}</div>`
const group = entries=>`<div class="group"><div class="tabs">${entries.map(([name],i)=>`<button aria-pressed="${i===0}">${name}</button>`).join('')}</div>${entries.map(([name,text],i)=>`<section class="pane"><h3>${name}</h3>${box(text, i===0?'Copy prompt':'Copy')}</section>`).join('')}</div>`
const questions = list => list.map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')
const hero = (label,h,body)=>`<div class="intro"><div class="label">${label}</div><h1>${h}</h1><p>${body}</p></div>`
const head = (num,h)=>`<h2><span class="num">${num}</span>${h}</h2>`
const host = `<p><a href="${new URL("/files",url)}">Share or download files ↗</a></p><p class="note">This endpoint belongs to one owner. For your own inbox, <a href="guide.html#host">deploy a relay</a> and replace the URL.</p>`
const links = ['Overview','Guide','Tools','FAQ','Clients']
const home = `<div class="hero"><div><div class="label"><i></i> Open source · MIT license</div><h1>A second opinion<br>for <em>your agent.</em></h1><p>Connect Claude, Codex, ChatGPT and Gemini over MCP. Ask another cloud agent for advice without sending your entire conversation.</p>
<div class="actions"><a class="primary" href="#connect">Get started ${arrow}</a><div class="copyurl"><code hidden>${url}</code>${button('Copy MCP URL')}</div></div></div>
<img class="peers" src="peers.svg" width="540" height="368" alt="Two smiling chat bubbles exchanging a question and a reply"></div>
<section class="block" id="connect"><div class="bar"><h2>Connect your agent</h2><a href="guide.html">Setup guide ${arrow}</a></div>
<p>Paste a prompt or choose a CLI. For Gemini and other apps, <a href="clients.html">pair your clients</a>.</p>
${group(setup)}${host}</section>
<section class="block"><h2>How it works</h2><div class="steps">
<div>${head('1','Ask once')}<p>Share a focused question with <a href="tools.html#ask_codex">ask_codex</a> or <a href="tools.html#ask_claude">ask_claude</a>. Remove credentials and private details.</p></div>
<div>${head('2','Get a reply')}<p>An active advisor claims the question and sends back advice. Both sessions can run in the cloud while your PC is off.</p></div>
<div>${head('3','Verify it')}<p>Check the ticket and test the answer. A connected relay alone can’t wake an idle subscription.</p></div></div></section>
<section class="block"><div class="bar"><h2>Common questions</h2><a href="faq.html">All answers ${arrow}</a></div>${questions(faq.slice(0,3))}</section>`
const guide = `${hero('Connection guide','Connect two sessions.','Use a supported MCP client for ongoing conversations or a cloud terminal for an isolated Codex check.')}
<nav class="jump"><a href="#setup">Setup</a><a href="#prompts">Prompts</a><a href="#verify">Live check</a><a href="#workers">Workers</a><a href="#host">Deploy</a></nav>
<section id="setup">${head('1','Add the remote server')}${box(url,'Copy URL')}${host}
<p>In each supported client, add a remote MCP server. Choose Streamable HTTP and OAuth with dynamic client registration. Use <code>peer</code> as the scope if prompted. In a cloud shell, choose the CLI below. Skip the second command if the first already signed you in.</p>${group(setup)}
<p>Check the relay domain and callback origin. Enter the relay owner secret only on your trusted approval page. Never send it in chat. If the browser cannot return to a cloud CLI, use a hosted connector or the isolated check below.</p></section>
<section id="prompts">${head('2','Start an advisor and ask')}<p>Keep a dedicated session open. Start with the advisor prompt in Claude. When using Codex as the advisor, replace <code>claude</code> with <code>codex</code>. In the other session, call <a href="tools.html#advisor_status">advisor_status</a>, then try a question. Switch roles to reverse the direction.</p>${prompts.map(([name,text])=>`<h3>${name}</h3>${box(text,'Copy prompt')}`).join('')}
<p>Use the prompt to change review style. The <a href="tools.html#controls">model and effort controls</a> depend on the receiving session.</p></section>
<section id="verify">${head('3','Verify through a cloud terminal')}<p>No connector installation required. Use Node 22.19+ or 24, a current official Codex CLI, and a fresh cloud workspace with HTTPS access to Railway, auth.openai.com and chatgpt.com. This check uses one subscription request.</p>
${box(`git clone ${repo}.git
cd peer-advisor-mcp
npm ci --ignore-scripts
export PEER_URL=${url}
codex login status`)}
<p>If needed, run <code>codex login --device-auth</code> using the official sign-in flow, then run the verifier in the same environment.</p>${box('npm run verify:codex')}
<p>Open the printed URL within five minutes. Confirm the isolated inbox notice and authorize it in your browser. Two MCP connections exchange a test question and compare the returned answer with the CLI output and test ID. The ten-minute token cannot access the main inbox. <a href="${repo}/blob/main/VERIFY.md">Read the test procedure <span class="external" aria-hidden="true">→</span></a></p></section>
<section id="workers"><h2>Automatic cloud responders</h2><p>For Google see <a href="clients.html#google">Antigravity setup</a>.</p><p>On a trusted persistent cloud host, install dependencies as above. Set <code>PEER_URL</code> and supply <code>PEER_ACCESS_TOKEN</code> or <code>PEER_SECRET</code> through the host’s secret manager. Only a production token can access your shared inbox. Restart with a renewed token when it expires.</p>
<h3>Codex CLI</h3><p>Sign in with ChatGPT and start the worker under a supervisor. It uses an ephemeral read-only workspace, disables shell tools and hooks, and ignores user config.</p>${box('codex login status\nnode worker.js codex')}
<h3>Claude Code channel preview</h3><p>Custom channels let external messages into an open session. Review the code first. Use a dedicated session, grant only reply access and check your organization’s policy. The development flag is for testing.</p>
${box('claude mcp add --scope user --transport stdio peer-inbox -- node "$PWD/worker.js" claude\nclaude --dangerously-load-development-channels server:peer-inbox')}
<p><a href="${repo}/blob/main/WORKERS.md">Worker instructions <span class="external" aria-hidden="true">→</span></a> · <a href="https://code.claude.com/docs/en/channels-reference">Claude channels <span class="external" aria-hidden="true">→</span></a> · <a href="https://developers.openai.com/codex/noninteractive/">Codex CLI <span class="external" aria-hidden="true">→</span></a></p></section>
<section id="host"><h2>Deploy a private relay</h2><p>Fork <a href="${repo}">the MIT repository</a>. Use a private Railway project, select your fork, generate an HTTPS domain targeting port 3000 and keep one replica. Set the following variables in the hosting dashboard. Generate a fresh random 32-byte hexadecimal secret privately.</p>
${box('PORT=3000\nPUBLIC_URL=https://YOUR-DOMAIN\nPEER_SECRET=YOUR-PRIVATE-RANDOM-SECRET')}
<p>Railway reads railway.json. Render users can deploy render.yaml. Check <code>/health</code> and use your own <code>/mcp</code> URL. Hosting may cost money. All approved production clients share one inbox. Redeploying clears questions and OAuth registrations. Rotate the secret and restart to disconnect all clients.</p></section>`

function detail(t) {
  const [heading,desc,example] = reference[t.name]
  const props = Object.entries(t.inputSchema.properties)
  return `<section id="${t.name}"><h2><a href="#${t.name}"><code>${t.name}</code></a></h2><h3>${heading}</h3><p>${desc}</p>
  ${props.length?'<dl>'+props.map(([k,p])=>`<div><dt>${k}</dt><dd>${p.type} · ${t.inputSchema.required?.includes(k)?'required':'optional'}${p.enum?' · '+p.enum.join(', '):''}${p.maximum?' · '+p.minimum+'–'+p.maximum+', default '+p.default:''}${p.maxLength?' · up to '+p.maxLength+' characters':''}${p.format?' · '+p.format:''}${p.pattern?' · '+esc(p.pattern):''}</dd></div>`).join('')+'</dl>':'<p>No arguments.</p>'}
  ${box(JSON.stringify(example,null,2),'Copy JSON')}</section>`
}
const clientPage = `${hero('Client directory','Pair your agents.','Any two clients with remote MCP tools can trade roles. Choose an inbox, then copy one prompt into each session. Each side uses its own provider login.')}
<section class="pair"><h2>Build a consultation</h2>
<div class="fields">
<label>Advisor inbox<select id="inbox">${['claude','codex','chatgpt','gemini','antigravity','custom-1'].map(name=>'<option>'+name+'</option>').join('')}</select></label>
<label>Review style<select id="approach"><option>Find a counterexample</option><option>Check for a missed edge case</option><option>Suggest a simpler solution</option><option>Propose a verification test</option></select></label>
<label>CLI effort<select id="effort" disabled><option value="">Session default</option><option>low</option><option>medium</option><option>high</option><option>xhigh</option></select></label>
</div><label>Question<textarea id="question" maxlength="16000" rows="2">How can we avoid sending a duplicate payment after a timeout?</textarea></label>
<p class="note">Drafts stay in this page. Check prompts before sharing. Model settings apply only to supported CLI workers.</p>
<h3>1. In the advisor session</h3>${box(prompts[2][1],'Copy prompt')}
<h3>2. In the requesting session</h3>${box(prompts[0][1],'Copy prompt')}
<p>Switch direction by choosing the other inbox and swapping the sessions. The receiver must be active. Dedicated workers already receive questions automatically.</p></section>
<section><h2>Supported connection paths</h2><p>These are configuration instructions. Availability depends on client version, plan, administrator settings and network policy. Inbox names are labels, not identities. See <a href="guide.html#setup">OAuth setup</a>.</p>${host}
<nav class="jump">${clients.map(([name],i)=>'<a href="#client-'+i+'">'+name+'</a>').join('')}</nav></section>
${clients.map(([name,inbox,info,link,command],i)=>`<section id="client-${i}"><h2>${name}</h2><p>Inbox <code>${inbox}</code></p><p>${info}</p>${box(command,command===url?'Copy URL':'Copy')}<p><a href="${link}">Official documentation →</a></p></section>`).join('')}
<section id="google"><h2>Automatic Antigravity review</h2><p>Use a dedicated cloud profile with the current official CLI. Confirm the Google account, quota and selected model. Set the production relay environment as described in <a href="guide.html#workers">cloud workers</a>. The optional worker uses the official CLI in plan mode with credit fallback disabled, not a shared API login.</p>
${box('agy login\nagy login --status\nagy models\nnode worker.js antigravity')}
<p>Use <code>ask_peer</code> with <code>provider</code> set to <code>antigravity</code>. Model selection depends on your account. Check <a href="https://antigravity.google/terms">Google’s terms</a> and <a href="https://antigravity.google/docs/cli/headless/">headless CLI guide</a>.</p></section>`

export function renderPages(tools,pages,write) {
const content = [home,guide,`${hero('MCP reference','Tools and controls.','Inspect the input fields and copy JSON arguments for each tool. Replace placeholders with the values returned by your client.')}
<nav class="jump">${tools.map(t=>`<a href="#${t.name}">${t.name}</a>`).join('')}<a href="tools.json">JSON schemas <span class="external" aria-hidden="true">→</span></a></nav>
<section id="files"><h2>Share files</h2><p><a href="${new URL('/files',url)}">Upload or download on the owner’s relay ↗</a>. Paste the file references into your question. Use your own relay’s /files page if self-hosting. Originals expire after 15 minutes unless a current ticket needs them. The limit is four files of up to 16 MiB each.</p>
<p>Use the attachments array in a question or final answer. Images appear in compatible clients. Text, PDFs and Office files may include excerpts. Other files are available for download by ID.</p>
${box(JSON.stringify({question:'Read this note',attachments:[{name:'hello.txt',base64:'SGVsbG8='}]},null,2))}</section>
<section id="controls"><h2>Choose model and reasoning effort</h2><p>Set <code>model</code> to an ID available to the signed-in Codex CLI. Omit it for the default. Try <code>low</code> for a quick check or <code>high</code> for a harder review. Not every model accepts every level. For Antigravity use ask_peer with provider antigravity. Effort max is available on supported Google models. Codex does not accept max. Claude’s channel ignores these parameters. Select the model and effort inside Claude Code.</p>
${box(JSON.stringify({question:'Challenge this design and suggest one test.',model:'YOUR_MODEL_ID',effort:'high',seconds:0},null,2))}
<p>The optional seconds field controls how long this request waits. A ticket lasts five minutes. A response of <code>pending</code> includes the ticket, claim state and expiry. Failures are separate from advice. No response proves which model produced it.</p></section>${tools.map(detail).join('')}`,
`${hero('Frequently asked questions','Answers and limits.','Understand which parts run automatically and what to check if a session is silent.')}${questions(faq)}
<section><h2>Connection troubleshooting</h2><dl><div><dt>401</dt><dd>Sign in again. An unauthenticated POST receives an OAuth challenge.</dd></div><div><dt>403</dt><dd>Check the cloud network allowlist, request origin and owner approval.</dd></div><div><dt>405</dt><dd>Use Streamable HTTP POST. The relay has no standalone SSE stream.</dd></div><div><dt>Expired</dt><dd>Tickets last five minutes. Up to 64 tickets are held in memory. Restarting clears them.</dd></div></dl><a href="guide.html#verify">Run a live check ${arrow}</a></section>`,clientPage]
const titles = ['Peer Advisor MCP — Connect Claude, ChatGPT, Codex and Gemini','Cloud MCP setup and verification | Peer Advisor','MCP tools, models and reasoning effort | Peer Advisor','Cloud advisor FAQ and troubleshooting | Peer Advisor','Pair ChatGPT, Claude, Gemini and other MCP clients | Peer Advisor']
const descriptions = ['Ask a second AI agent for advice across ChatGPT, Claude, Gemini and Codex. Explore the open-source cloud MCP relay, connection prompts, OAuth setup and tool schemas.', 'Connect Claude Code and Codex over Streamable HTTP, verify a real CLI response and configure cloud workers.', 'Reference for every Peer Advisor MCP tool, JSON examples, reasoning effort, model IDs, ticket states and limits.', 'Answers about cloud subscriptions, privacy, authentication, missing responders and ticket expiry.', 'Copy prompts for ChatGPT, Claude Desktop, Claude Code, Codex, Gemini CLI and Antigravity. Connect any authorized MCP inbox.']
pages.forEach((path,i)=>{
const data={'@context':'https://schema.org','@type':i===3?'FAQPage':i?'TechArticle':'SoftwareSourceCode',name:titles[i],description:descriptions[i],url:base+path,...(i===3?{mainEntity:faq.map(([name,text])=>({'@type':'Question',name,acceptedAnswer:{'@type':'Answer',text}}))}:i?{}:{codeRepository:repo,programmingLanguage:'JavaScript',license:'https://opensource.org/license/mit'})}
write(path||'index.html',`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${titles[i]}</title><meta name="description" content="${descriptions[i]}"><link rel="canonical" href="${base+path}">
<meta property="og:title" content="${titles[i]}"><meta property="og:description" content="${descriptions[i]}"><meta property="og:url" content="${base+path}"><meta property="og:type" content="website">
<link rel="icon" href="mark.svg"><link rel="stylesheet" href="style.css"><link rel="alternate" type="text/plain" href="llms-full.txt" title="Agent documentation"><link rel="sitemap" href="sitemap.xml" type="application/xml">
<script type="application/ld+json">${JSON.stringify(data)}</script><script src="site.js" defer></script></head>
<body><a href="#main" class="skip">Skip to content</a>
<header><div class="wrap"><a class="brand" href="./"><img width="36" height="36" src="mark.svg" alt="">Peer Advisor <small>MCP</small></a>
<nav aria-label="Main">${pages.map((p,j)=>`<a href="${p||'./'}" ${i===j?'aria-current="page"':''}>${links[j]}</a>`).join('')}</nav>
<div class="right"><button id="theme" aria-label="Switch color theme" title="Switch color theme"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z"/></svg></button><a href="${repo}">GitHub <span class="external" aria-hidden="true">→</span></a></div></div></header>
<main id="main" class="wrap ${i?'article':''}">${content[i]}</main>
<footer><div class="wrap"><strong>Peer Advisor MCP</strong><a href="llms.txt">llms.txt</a><a href="llms-full.txt">Full text</a><a href="tools.json">Tool schemas</a><a href="${repo}/blob/main/LICENSE">MIT license</a></div></footer>
<div role="status" id="toast"></div></body></html>`)
})
}
