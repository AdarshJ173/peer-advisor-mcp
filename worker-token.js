import {createHmac} from 'node:crypto'

// A worker credential cannot be used as the owner secret or approve OAuth clients.
export function codexWorkerToken(secret) {
  return createHmac('sha256',secret).update('peer-advisor/codex-worker/v1').digest('base64url')
}
