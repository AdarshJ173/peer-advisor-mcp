import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const server = fileURLToPath(new URL('./index.js', import.meta.url))
const launch = [process.execPath, server]
const targets = {
  claude: ['mcp', 'add', '--scope', 'user', '--transport', 'stdio', 'peer', '--', ...launch, 'claude'],
  codex: ['mcp', 'add', 'peer', '--', ...launch, 'codex']
}

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) console.error(result.error.message)
  if (result.status !== 0) process.exit(1)
}

if (!process.getuid) throw new Error('Use Linux, macOS or WSL.')
for (const name of Object.keys(targets)) {
  run(name, ['--version'])
  const existing = spawnSync(name, ['mcp', 'get', 'peer'], { stdio: 'ignore' })
  if (existing.status === 0) throw new Error(name + ' already has a peer server. Check its configuration first.')
}
for (const [name, args] of Object.entries(targets)) run(name, args)
console.log('Restart Codex. For two-way local testing run: claude --dangerously-load-development-channels server:peer')
console.log('In that Claude Code session ask: Call peer listen to receive local questions.')
