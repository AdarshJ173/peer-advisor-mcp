import { createServer, createConnection } from 'node:net'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, lstatSync, readdirSync } from 'node:fs'
import { once } from 'node:events'

function directory() {
  const dir = join(homedir(), '.peer-advisor')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stat = lstatSync(dir)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077))
    throw new Error('Expected a private ~/.peer-advisor directory (0700).')
  return dir
}

// One bounded newline-delimited JSON frame in each direction.
function receive(socket, callback) {
  let data = ''
  socket.setEncoding('utf8')
  socket.on('error', () => socket.destroy())
  socket.on('data', function frame(chunk) {
    data += chunk
    if (data.length > 512000) return socket.destroy()
    if (!data.includes('\n')) return
    socket.off('data', frame)
    try { callback(JSON.parse(data)) } catch { socket.destroy() }
  })
}

export function listener(notify) {
  let pending, server, expiry
  function stop() {
    clearTimeout(expiry)
    server?.close()
    server = undefined
    pending?.socket.destroy()
    pending = undefined
  }
  async function start() {
    if (server) throw new Error('Already listening.')
    const path = join(directory(), process.pid + '.sock')
    if (Buffer.byteLength(path) > 100) throw new Error('Socket path too long.')
    server = createServer(socket => {
      socket.setTimeout(5000, () => socket.destroy())
      receive(socket, ({ question }) => {
        if (pending || typeof question !== 'string' || !question.trim() || question.length > 32000)
          return socket.end('{"error":"Busy or invalid question"}\n')
        socket.setTimeout(150000)
        const id = randomUUID()
        pending = { id, socket }
        socket.once('close', () => { if (pending?.id === id) pending = undefined })
        notify({ method: 'notifications/claude/channel',
          params: { content: question, meta: { request_id: id } }
        }).catch(() => socket.destroy())
      })
    })
    server.maxConnections = 4
    try {
      server.listen(path)
      await once(server, 'listening')
      expiry = setTimeout(stop, 3600000)
      return 'Receiving local questions for one hour. Use stop_listening to end early.'
    } catch (err) { stop(); throw err }
  }
  function reply({ request_id, answer }) {
    if (pending?.id !== request_id) throw new Error('Unknown or expired request.')
    pending.socket.end(JSON.stringify({ answer }) + '\n')
    pending = undefined
    return 'Reply sent.'
  }
  return { start, stop, reply, busy: () => !!pending }
}

export async function askClaude({ question }, signal) {
  const dir = directory()
  const names = readdirSync(dir).filter(name => {
    if (!/^\d+\.sock$/.test(name)) return false
    try { process.kill(Number(name.split('.')[0]), 0); return true } catch { return false }
  })
  if (names.length !== 1) throw new Error('Enable listen in exactly one local Claude Code channel.')
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const socket = createConnection({ path: join(dir, names[0]), signal })
    socket.setTimeout(150000, () => socket.destroy())
    socket.once('connect', () => socket.write(JSON.stringify({ question }) + '\n'))
    socket.once('close', () => reject(new Error('Claude disconnected or timed out. Check channel flag and reply permissions.')))
    receive(socket, ({ answer }) => {
      if (typeof answer === 'string' && answer.trim()) resolve(answer)
      else reject(new Error('Claude busy or invalid reply.'))
      socket.destroy()
    })
  })
}
