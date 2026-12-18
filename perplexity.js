import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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

export function buildArgs({ model, effort }, file, env = process.env) {
  const args = ['computer', 'exec', '--json', '--on-interaction', 'deny', '--incognito', '--no-project',
    '--no-save-assets', '--timeout', env.PPLX_TIMEOUT || '4m', '--output-last-message', file]
  args.push('--device', env.PPLX_DEVICE || 'cloud')
  const m = model || env.PPLX_DEFAULT_MODEL
  const e = effort || env.PPLX_DEFAULT_EFFORT
  if (m) args.push('--model', m)
  if (e) args.push('--effort', e)
  return [...args, '-']
}

export async function consultPerplexity(job, signal, report) {
  const cwd = await mkdtemp(join(tmpdir(), 'pplx-'))
  const file = join(cwd, 'answer.md')
  try {
    const pending = run(bin(), buildArgs(job, file), { cwd, env: pplxEnv(), signal, timeout: 300000, maxBuffer: 8 * 1024 * 1024 })
    report?.('cli_running')
    let fragment = ''
    pending.child.stdout.on('data', chunk => {
      const lines = (fragment + chunk).split('\n')
      fragment = lines.pop()
      for (const line of lines) {
        try { if (JSON.parse(line).type === 'turn.started') report?.('turn_started') } catch {}
      }
    })
    pending.child.stdin.on('error', () => {})
    pending.child.stdin.end('Answer directly from the question alone. Do not run commands, browse files or ask follow-up questions.\n\n' + job.question)
    await pending
    const text = (await readFile(file, 'utf8')).trim()
    if (!text) throw Object.assign(new Error('empty answer'), { code: 1 })
    return text
  } catch (err) {
    signal?.throwIfAborted()
    console.error('perplexity consult failed:', err.code ?? '', err.killed ? 'killed' : '',
      String(err.stderr || '').slice(-1500), String(err.stdout || err.message).slice(-1500))
    throw Object.assign(new Error('perplexity failed'), { failure: err.killed ? 'timeout' : classify(err.code) })
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}

// Parse `perplexity computer models --efforts` output into catalog entries.
export function parseModels(text) {
  const out = []
  let kind = 'model'
  for (const line of text.split('\n')) {
    if (/^Modes\s*$/.test(line)) { kind = 'mode'; continue }
    if (/^Models\s*$/.test(line)) { kind = 'model'; continue }
    const effort = line.match(/^\s+efforts:\s*(.+)$/)
    if (effort && out.length) {
      out.at(-1).efforts = effort[1].split(',').map(e => e.replace(/\(.*\)/, '').trim()).filter(e => /^[a-z]{1,16}$/.test(e)).slice(0, 8)
      continue
    }
    const m = line.match(/^  ([a-z0-9][a-z0-9._-]{0,99})\s{2,}(.+?)\s*$/)
    if (m) out.push({ id: m[1], name: m[2].replace(/\s*\[.*?\]|\s*\(default\)/g, '').trim().slice(0, 100), kind, efforts: [] })
  }
  return out
}
