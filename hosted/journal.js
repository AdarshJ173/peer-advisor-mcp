import {DatabaseSync} from 'node:sqlite'
import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto'
import {serialize,deserialize} from 'node:v8'
import {join} from 'node:path'

// Single hosted replica. Commit before acknowledging a claim, never auto-replay it.
export function journal(directory,key,origin){
  const db=new DatabaseSync(join(directory,'work.sqlite'))
  const secret=createHmac('sha256',key).update('journal-v1|'+origin).digest()
  db.exec(`PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS work(name TEXT PRIMARY KEY, expiry INTEGER NOT NULL, data BLOB NOT NULL);`)
  const prune=db.prepare('DELETE FROM work WHERE expiry<=?')
  prune.run(Date.now())
  const save=db.prepare('INSERT OR REPLACE INTO work VALUES(?,?,?)')
  const remove=db.prepare('DELETE FROM work WHERE name=?')
  const timer=setInterval(()=>prune.run(Date.now()),30000).unref()
  return {
    close(){clearInterval(timer);db.close()},
    bind(prefix,map){
      for(const {name,data} of db.prepare('SELECT name,data FROM work WHERE name LIKE ?').all(prefix+':%')){
        const d=createDecipheriv('aes-256-gcm',secret,data.subarray(0,12))
        d.setAAD(Buffer.from(name))
        d.setAuthTag(data.subarray(-16))
        const item=deserialize(Buffer.concat([d.update(data.subarray(12,-16)),d.final()]))
        if(item.until>Date.now())map.set(name.slice(prefix.length+1),item)
      }
      return {
        set(id,item){
          const name=prefix+':'+id
          const iv=randomBytes(12)
          const c=createCipheriv('aes-256-gcm',secret,iv)
          c.setAAD(Buffer.from(name))
          save.run(name,item.until,Buffer.concat([iv,c.update(serialize(item)),c.final(),c.getAuthTag()]))
        },
        delete(id){remove.run(prefix+':'+id)}
      }
    }
  }
}
