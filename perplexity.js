import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, rm, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const run = promisify(execFile)
const allowed = ['HOME','USER','PATH','LANG','TMPDIR','PPLX_HOME','XDG_DATA_HOME','XDG_CONFIG_HOME',
  'HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE','NODE_EXTRA_CA_CERTS']
export const pplxEnv = () => Object.fromEntries(allowed.filter(k => process.env[k]).map(k => [k, process.env[k]]))
export const bin = () => process.env.PPLX_BIN || 'perplexity'

// Exit codes from Perplexity's headless-exec docs.
export function classify(code) {
  if (code === 3 || code === 4) return 'login_required'
  if (code === 124) return 'timeout'
  return 'advisor_unavailable'
}

export function buildArgs({ model, effort, output, files = [] }, file, env = process.env, assets = file + '.assets') {
  const args = ['computer', 'exec', '--json', '--on-interaction', 'deny', '--incognito', '--no-project',
    '--save-assets=' + assets, '--timeout', output === 'image' ? env.PPLX_IMAGE_TIMEOUT || '9m' : env.PPLX_TIMEOUT || '4m',
    '--output-last-message', file]
  for (const path of files) args.push('--attach', path)
  args.push('--device', env.PPLX_DEVICE || 'cloud')
  const m = model || env.PPLX_DEFAULT_MODEL
  const e = effort || env.PPLX_DEFAULT_EFFORT
  if (m) args.push('--model', m)
  if (e) args.push('--effort', e)
  return [...args, '-']
}

const prompts = {
  text: 'Answer directly from the question alone. Do not run commands, browse files or ask follow-up questions. If the question asks for an image or file, create it and share it as an output file of this session.',
  image: 'Create the image described below with your image generation tool. Use the best quality and the highest resolution available unless the request says otherwise. Share the original, unmodified image file as an output of this session. Do not resize, recompress, convert or watermark it, and share no other files. Do not ask follow-up questions. Reply with one short sentence.'
}

// Files the run saved, largest limit the relay accepts per file and per answer.
export async function collect(folder, limit = 16 * 1024 * 1024) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => [])
  const files = [], skipped = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const data = await readFile(join(entry.parentPath, entry.name))
    if (!data.length) continue
    if (data.length > limit || files.length === 4) skipped.push(entry.name + ' (' + data.length + ' bytes)')
    else files.push({ name: entry.name, data })
  }
  return { files, skipped }
}

// `transfer` moves files to and from the relay: { download(id), upload(name, data) }.
export async function consultPerplexity(job, signal, report, transfer) {
  const cwd = await mkdtemp(join(tmpdir(), 'pplx-'))
  const file = join(cwd, 'answer.md'), assets = join(cwd, 'assets')
  const image = job.output === 'image'
  try {
    await mkdir(assets) // The CLI does not create it.
    const inputs = []
    for (const [i, meta] of (transfer && job.attachments || []).entries()) {
      const path = join(cwd, 'input-' + i + '-' + basename(meta.name))
      await writeFile(path, await transfer.download(meta.id))
      inputs.push(path)
    }
    const pending = run(bin(), buildArgs({ ...job, files: inputs }, file, process.env, assets),
      { cwd, env: pplxEnv(), signal, timeout: image ? 580000 : 300000, maxBuffer: 32 * 1024 * 1024 })
    report?.('cli_running')
    let fragment = ''
    pending.child.stdout.on('data', chunk => {
      const lines = (fragment + chunk).split('\n')
      fragment = lines.pop()
      for (const line of lines) {
        let event
        try { event = JSON.parse(line) } catch { continue }
        if (event.type === 'turn.started') report?.('turn_started')
        if (event.type === 'assets.saved') console.log('assets saved:', JSON.stringify(event.files?.map(f => ({ saved: f.saved, bytes: f.bytes, error: f.error }))))
      }
    })
    pending.child.stdin.on('error', () => {})
    pending.child.stdin.end(prompts[image ? 'image' : 'text'] + '\n\n' + job.question)
    await pending
    let text = (await readFile(file, 'utf8').catch(() => '')).trim()
    const { files, skipped } = transfer ? await collect(assets) : { files: [], skipped: [] }
    const attachments = []
    for (const f of files) {
      try { attachments.push({ id: (await transfer.upload(f.name, f.data)).id }) }
      catch (err) { console.error('upload:', err.message); skipped.push(f.name + ' (upload failed)') }
    }
    if (skipped.length) text += '\n\nNot delivered: ' + skipped.join(', ')
    if (image && !attachments.length) text += '\n\nNo image file was returned.'
    text = text.trim() || (attachments.length ? 'Done. See the attached files.' : '')
    if (!text) throw Object.assign(new Error('empty answer'), { code: 1 })
    return { text, attachments }
  } catch (err) {
    signal?.throwIfAborted()
    console.error('perplexity consult failed:', err.code ?? '', err.killed ? 'killed' : '',
      String(err.stderr || '').slice(-1500), String(err.stdout || err.message).slice(-1500))
    throw Object.assign(new Error('perplexity failed'), { failure: err.killed ? 'timeout' : classify(err.code) })
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

export function relayFiles(origin, secret, post = fetch) {
  const headers = { Authorization: 'Bearer ' + secret }
  return {
    async download(id) {
      const res = await post(origin + '/files/' + id, { headers, redirect: 'error', signal: AbortSignal.timeout(60000) })
      if (!res.ok) throw new Error('download ' + res.status)
      return Buffer.from(await res.arrayBuffer())
    },
    async upload(name, data) {
      for (let attempt = 0; ; attempt++) {
        const res = await post(origin + '/files', { method: 'POST', redirect: 'error', body: data, signal: AbortSignal.timeout(60000),
          headers: { ...headers, 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(name.slice(-160)) } })
        if (res.ok) return res.json()
        // The relay limits parallel uploads and previews.
        if (attempt === 4 || ![400, 429].includes(res.status)) throw new Error('upload ' + res.status)
        await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)))
      }
    }
  }
}

// Parse `perplexity computer models --efforts` output into catalog entries.
export function parseModels(text) {
  const out = []
  let kind = 'model', group = 0
  for (const line of text.split('\n')) {
    if (/^Modes\s*$/.test(line)) { kind = 'mode'; group = out.length; continue }
    if (/^Models\s*$/.test(line)) { kind = 'model'; group = out.length; continue }
    const effort = line.match(/^\s+efforts:\s*(.+)$/)
    if (effort && out.length) {
      // One line covers every model listed since the previous efforts line.
      const efforts = effort[1].split(',').map(e => e.replace(/\(.*\)/, '').trim()).filter(e => /^[a-z]{1,16}$/.test(e)).slice(0, 8)
      for (const entry of out.slice(group)) entry.efforts = efforts
      group = out.length
      continue
    }
    const m = line.match(/^  ([a-z0-9][a-z0-9._-]{0,99})\s{2,}(.+?)\s*$/)
    if (m) out.push({ id: m[1], name: m[2].replace(/\s*\[.*?\]|\s*\(default\)/g, '').trim().slice(0, 100), kind, efforts: [] })
  }
  return out
}
