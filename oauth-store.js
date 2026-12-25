import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'

// One relay replica. Only client registrations and non-terminal grants go to disk.
export function oauthStore(directory, secret, origin) {
  const records = new Map()
  if (!directory) return records
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite')
  const db = new DatabaseSync(join(directory,'peer-oauth.sqlite'))
  const key = createHmac('sha256',secret).update('peer-oauth-v1:'+origin).digest()
  const index = name => createHmac('sha256',key).update(name).digest('hex')
  db.exec('CREATE TABLE IF NOT EXISTS grants (id TEXT PRIMARY KEY, data BLOB NOT NULL)')
  const remove = db.prepare('DELETE FROM grants WHERE id=?')
  const write = db.prepare('INSERT OR REPLACE INTO grants VALUES (?,?)')
  const persistent = new Set()
  for (const {id,data} of db.prepare('SELECT id,data FROM grants').all()) {
    let decoded
    try {
      const cipher = createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
      cipher.setAAD(Buffer.from(id))
      cipher.setAuthTag(data.subarray(12,28))
      decoded = JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]))
    } catch {
      // A rotated owner secret or damaged record must never grant access.
      remove.run(id)
      continue
    }
    const [name,record] = decoded
    if (index(name)!==id || record.expires <= Date.now()/1000) {
      remove.run(id)
      continue
    }
    if (record.value.resource) record.value.resource = new URL(record.value.resource)
    records.set(name,record)
    persistent.add(name)
  }
  return {
    get size() { return records.size },
    [Symbol.iterator]: () => records.entries(),
    get: name => records.get(name),
    set(name,record) {
      if (/^(client|access|refresh):/.test(name) && !record.value.extra?.isolated) {
        const id = index(name)
        const iv = randomBytes(12)
        const cipher = createCipheriv('aes-256-gcm',key,iv)
        cipher.setAAD(Buffer.from(id))
        const data = Buffer.concat([cipher.update(JSON.stringify([name,record])),cipher.final()])
        write.run(id,Buffer.concat([iv,cipher.getAuthTag(),data]))
        persistent.add(name)
      }
      records.set(name,record)
    },
    delete(name) {
      if (persistent.has(name)) remove.run(index(name))
      persistent.delete(name)
      return records.delete(name)
    },
    close: () => db.close()
  }
}
