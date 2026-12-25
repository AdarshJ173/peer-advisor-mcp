import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const run = promisify(execFile)
const allowed = ['HOME','USER','PATH','LANG','TMPDIR','CODEX_HOME','XDG_RUNTIME_DIR',
  'HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE','NODE_EXTRA_CA_CERTS']

export async function consult({ question, model, effort, images=[] }, signal, report) {
  const cwd = await mkdtemp(join(tmpdir(), 'peer-'))
  const env = Object.fromEntries(allowed.filter(k => process.env[k]).map(k => [k, process.env[k]]))
  const opts = { cwd, env, signal, timeout: 5000, maxBuffer: 1024 * 1024 }
  try {
    const login = await run('codex', ['login', 'status'], opts)
    if (!/logged in using chatgpt/i.test(login.stdout + login.stderr))
      throw new Error('auth')
    const file = join(cwd, 'answer')
    const args = ['exec', '--json', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check',
      '--sandbox', 'read-only', '--disable', 'shell_tool', '--disable', 'hooks',
      '-c', 'web_search="disabled"', '-c', 'forced_login_method="chatgpt"',
      '-c', 'approval_policy="never"', '--disable', 'apps', '--disable', 'plugins', '--disable', 'remote_plugin', '-o', file]
    for(const [i,image] of images.entries()){
      const path=join(cwd,'attachment-'+i+'.jpg')
      await writeFile(path,Buffer.from(image,'base64'),{mode:0o600})
      args.push('--image',path)
    }
    if (model) args.push('--model', model)
    if (effort) args.push('-c', 'model_reasoning_effort="' + effort + '"')
    const pending = run('codex', [...args, '-'], { ...opts, timeout: 150000 })
    if (report) {
      report('cli_running')
      let fragment=''
      pending.child.stdout.on('data',chunk=>{
        const lines=(fragment+chunk).split('\n')
        fragment=lines.pop()
        for (const line of lines) {
          let event
          try { event=JSON.parse(line) } catch { continue }
          if (event.type==='turn.started') report('turn_started')
        }
      })
    }
    pending.child.stdin.on('error', () => {})
    pending.child.stdin.end('Give independent advice from the question alone. Do not use tools or delegate.\n\n' + question)
    await pending
    const text = (await readFile(file, 'utf8')).trim()
    if (!text) throw new Error('empty')
    return text
  } catch (err) {
    signal?.throwIfAborted()
    console.error('codex consult failed:', err.code ?? '', err.killed ? 'killed' : '', String(err.stderr || '').slice(-1000), String(err.stdout || err.message).slice(-2000))
    if (err.code === 'ENOENT' && err.path === 'codex') throw new Error('Install the Codex CLI and check PATH.')
    if (err.message === 'auth' || /401 Unauthorized|sign in again|not logged in/i.test(err.stderr))
      throw new Error('Run codex login with ChatGPT in a terminal and retry.')
    if (/unexpected argument|unknown feature/i.test(err.stderr)) throw new Error('Update the Codex CLI to support isolated execution.')
    if (/Read-only file system/i.test(err.stderr)) throw new Error('Codex needs a writable local home directory.')
    if (err.killed) throw new Error('Codex timed out.')
    throw new Error('Check codex login (ChatGPT), CLI version, model, effort and quota. No API fallback.')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
}
