import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const run = promisify(execFile)
const deny = ['read_file','write_file','read_url','execute_url','command','unsandboxed','mcp'].map(action=>action+'(*)')

// Use the official CLI as an advisor. Never read its OAuth tokens or forward API credentials.
export async function consultGoogle({question,model,effort},signal) {
  const cwd = await mkdtemp(join(tmpdir(),'peer-google-'))
  const allowed = ['HOME','USER','PATH','LANG','TMPDIR','XDG_RUNTIME_DIR','DBUS_SESSION_BUS_ADDRESS',
    'HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE']
  const env = Object.fromEntries(allowed.filter(key=>process.env[key]).map(key=>[key,process.env[key]]))
  const options = {env,cwd,signal,timeout:15000,maxBuffer:4*1024*1024}
  try {
    await run('agy',['login','--status'],options).catch(()=>{ throw new Error('Run agy login before starting the advisor.') })
    if (effort && !['none','low','medium','high','xhigh','max'].includes(effort)) throw new Error('Unsupported Antigravity effort')
    const args = ['--mode','plan','--disable-slash-commands','--sandbox',
      '--settings',JSON.stringify({useG1Credits:false,permissions:{deny}}),
      '--input-format','stream-json','--output-format','stream-json','--print-timeout','135s']
    if (model) args.push('--model',model)
    if (effort) args.push('--effort',effort)
    const pending = run('agy',args,{...options,timeout:150000})
    pending.child.stdin.on('error',()=>{})
    const content = 'Act as an independent reviewer. Give advice and one concrete check. Use only the text below. Do not access files, invoke tools or delegate.\n\n'+question
    pending.child.stdin.end(JSON.stringify({event:'user',message:{content}})+'\n')
    const {stdout} = await pending
    const results = stdout.trim().split('\n').map(line=>JSON.parse(line)).filter(row=>row.event==='result')
    const result = results[0]?.result
    if (results.length!==1 || result?.status!=='SUCCESS' || typeof result.response!=='string' || !result.response.trim())
      throw new Error('No successful advisor response')
    return result.response.trim()
  } finally {
    await rm(cwd,{recursive:true,force:true})
  }
}
