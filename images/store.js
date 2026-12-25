// Byte-exact originals behind unguessable, expiring links, so chat clients can
// display and download an image without holding relay credentials.
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ttl = 7 * 86400000
const capacity = 100 * 1024 * 1024

export function imageType(data) {
  const hex = data.subarray(0, 12).toString('hex')
  if (hex.startsWith('89504e470d0a1a0a')) return 'image/png'
  if (hex.startsWith('ffd8ff')) return 'image/jpeg'
  if (hex.startsWith('47494638')) return 'image/gif'
  if (/^52494646.{8}57454250/.test(hex)) return 'image/webp'
  if (/^.{8}6674797061766966/.test(hex)) return 'image/avif'
}

export function imageStore(origin, directory) {
  const memory = new Map()
  if (directory) mkdirSync(directory, { recursive: true, mode: 0o700 })
  // Only a hash of the link token is kept, so a leaked listing reveals no links.
  const key = token => createHash('sha256').update(token).digest('hex')
  const entries = () => directory ?
    readdirSync(directory).filter(n => n.endsWith('.img')).flatMap(n => {
      try { const s = statSync(join(directory, n)); return [{ id: n.slice(0, -4), time: s.mtimeMs, size: s.size }] } catch { return [] }
    }) : [...memory].map(([id, f]) => ({ id, time: f.time, size: f.data.length }))
  const remove = id => {
    memory.delete(id)
    if (directory) for (const ext of ['.img', '.json']) rmSync(join(directory, id + ext), { force: true })
  }
  function sweep(incoming = 0) {
    const list = entries().sort((a, b) => a.time - b.time)
    let total = incoming + list.reduce((n, f) => n + f.size, 0)
    for (const f of list) {
      if (f.time + ttl > Date.now() && total <= capacity) continue
      remove(f.id)
      total -= f.size
    }
  }
  return {
    // Returns undefined for anything that is not a displayable raster image.
    publish(data, name) {
      const type = imageType(data)
      if (!type) return
      sweep(data.length)
      const token = randomBytes(32).toString('hex')
      const id = key(token)
      const meta = { name, type, sha256: createHash('sha256').update(data).digest('hex') }
      if (directory) {
        writeFileSync(join(directory, id + '.json'), JSON.stringify(meta), { mode: 0o600 })
        writeFileSync(join(directory, id + '.tmp'), data, { mode: 0o600 })
        renameSync(join(directory, id + '.tmp'), join(directory, id + '.img'))
      } else memory.set(id, { data, meta, time: Date.now() })
      return { url: origin + '/images/' + token + '.' + type.slice(6), linkExpiresAt: new Date(Date.now() + ttl).toISOString() }
    },
    read(url) {
      const token = String(url).match(/^(?:.*\/images\/)?([a-f0-9]{64})(?:\.[a-z]+)?(?:\?.*)?$/)?.[1]
      if (!token) return
      const id = key(token)
      const found = entries().find(f => f.id === id)
      if (!found || found.time + ttl <= Date.now()) return
      if (!directory) { const { data, meta } = memory.get(id); return { data, ...meta } }
      try {
        return { data: readFileSync(join(directory, id + '.img')), ...JSON.parse(readFileSync(join(directory, id + '.json'), 'utf8')) }
      } catch { /* Evicted while reading. */ }
    }
  }
}

export function imageRoutes(app, store) {
  app.get('/images/:file', (req, res) => {
    const image = /^[a-f0-9]{64}\.[a-z]{3,4}$/.test(req.params.file) && store.read(req.params.file)
    if (!image) return res.sendStatus(404)
    res.set({
      'Content-Type': image.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Referrer-Policy': 'no-referrer',
      // Chat clients render from a sandboxed origin of their own.
      'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Content-Disposition': ('download' in req.query ? 'attachment' : 'inline') + "; filename*=UTF-8''" +
        encodeURIComponent(image.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))
    })
    res.end(image.data)
  })
}
