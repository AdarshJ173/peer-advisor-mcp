import { randomBytes, createHmac, createCipheriv, createDecipheriv } from 'node:crypto'
import { claudeTask } from '../claude-task.js'

export const nonce = () => randomBytes(32).toString('base64url')
export async function accounts(db, secret, origin) {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw Error('Use a fresh 32-byte hex key')
  const derive = s => createHmac('sha256',Buffer.from(secret,'hex')).update(origin+'|'+s).digest()
  const index = s => derive('index|'+s).toString('hex')
  function seal(id,value) {
    const iv=randomBytes(12)
    const c=createCipheriv('aes-256-gcm',derive('tasks'),iv)
    c.setAAD(Buffer.from(id))
    return Buffer.concat([iv,c.update(JSON.stringify(value)),c.final(),c.getAuthTag()])
  }
  function open(id,b) {
    const c=createDecipheriv('aes-256-gcm',derive('tasks'),b.subarray(0,12))
    c.setAAD(Buffer.from(id))
    c.setAuthTag(b.subarray(-16))
    return JSON.parse(Buffer.concat([c.update(b.subarray(12,-16)),c.final()]))
  }
  await db.query(`
    CREATE TABLE IF NOT EXISTS peers(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), identity text UNIQUE NOT NULL,
      generation uuid NOT NULL DEFAULT gen_random_uuid(), task bytea);
    CREATE TABLE IF NOT EXISTS peer_preferences(
      owner uuid REFERENCES peers ON DELETE CASCADE NOT NULL, inbox text NOT NULL,
      model text, effort text, PRIMARY KEY(owner,inbox));
    CREATE TABLE IF NOT EXISTS peer_sessions(
      digest text PRIMARY KEY, owner uuid REFERENCES peers ON DELETE CASCADE NOT NULL,
      expiry timestamptz NOT NULL);
    CREATE TABLE IF NOT EXISTS peer_workers(
      owner uuid REFERENCES peers ON DELETE CASCADE NOT NULL, inbox text NOT NULL,
      digest text UNIQUE NOT NULL, expiry timestamptz NOT NULL, PRIMARY KEY(owner,inbox));
    CREATE INDEX IF NOT EXISTS sessions_owner ON peer_sessions(owner);
  `)
  const one=async(sql,...params)=>(await db.query(sql,params)).rows[0]
  return {
    async login(subject) {
      const token=nonce()
      await db.query('DELETE FROM peer_sessions WHERE expiry <= now()')
      await one(`WITH p AS (INSERT INTO peers(identity) VALUES($1)
        ON CONFLICT(identity) DO UPDATE SET identity=excluded.identity RETURNING id)
        INSERT INTO peer_sessions SELECT $2,id,now()+interval '12 hours' FROM p`,index(subject),index(token))
      return token
    },
    session: token=>one(`SELECT id,generation,task IS NOT NULL AS configured FROM peers
      JOIN peer_sessions ON owner=id WHERE digest=$1 AND expiry>now()`,index(token)),
    logout: token=>one('DELETE FROM peer_sessions WHERE digest=$1',index(token)),
    active: (id,generation)=>one('SELECT id FROM peers WHERE id=$1 AND generation=$2',id,generation),
    revoke: id=>one(`WITH s AS (DELETE FROM peer_sessions WHERE owner=$1),
      w AS (DELETE FROM peer_workers WHERE owner=$1)
      UPDATE peers SET generation=gen_random_uuid(),task=NULL WHERE id=$1`,id),
    remove: id=>one('DELETE FROM peers WHERE id=$1',id),
    async setTask(id,value) {
      if(value && !claudeTask(value)) throw Error('Missing task')
      await one('UPDATE peers SET task=$2 WHERE id=$1',id,value?seal(id,value):null)
    },
    async wake(id) {
      const p=await one('SELECT task FROM peers WHERE id=$1',id)
      return p?.task ? claudeTask(open(id,p.task))() : {trigger:'unconfigured'}
    },
    preferences: async id=>(await db.query('SELECT inbox,model,effort FROM peer_preferences WHERE owner=$1 ORDER BY inbox',[id])).rows,
    preference: (id,inbox)=>one('SELECT model,effort FROM peer_preferences WHERE owner=$1 AND inbox=$2',id,inbox),
    async prefer(id,inbox,model,effort) {
      if (![inbox,model,effort].every(s=>typeof s==='string') ||
        !/^[a-z][a-z0-9-]{0,47}$/.test(inbox) ||
        (model && !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model)) ||
        !['','none','minimal','low','medium','high','xhigh'].includes(effort)) throw Error('Invalid preference')
      if (!model && !effort)return one('DELETE FROM peer_preferences WHERE owner=$1 AND inbox=$2',id,inbox)
      await one(`INSERT INTO peer_preferences VALUES($1,$2,$3,$4)
        ON CONFLICT(owner,inbox) DO UPDATE SET model=excluded.model,effort=excluded.effort`,id,inbox,model||null,effort||null)
    },
    async issue(id,inbox) {
      if(!/^[a-z][a-z0-9-]{0,47}$/.test(inbox)) throw Error('Invalid inbox')
      const token='pw_'+nonce()
      await one(`INSERT INTO peer_workers VALUES($1,$2,$3,now()+interval '30 days')
        ON CONFLICT(owner,inbox) DO UPDATE SET digest=excluded.digest, expiry=excluded.expiry`,id,inbox,index(token))
      return token
    },
    worker: token=>one(`SELECT owner AS id,inbox AS worker FROM peer_workers
      WHERE digest=$1 AND expiry>now()`,index(token)),
    disable: (id,inbox)=>one('DELETE FROM peer_workers WHERE owner=$1 AND inbox=$2',id,inbox),
    list: async id=>(await db.query('SELECT inbox,expiry FROM peer_workers WHERE owner=$1 ORDER BY inbox',[id])).rows
  }
}
