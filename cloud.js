import { claudeTask } from './claude-task.js'
import { createApp } from './app.js'

const { PUBLIC_URL, RENDER_EXTERNAL_URL, RAILWAY_PUBLIC_DOMAIN, PORT, PEER_SECRET, PEER_IMAGE_DIR, RAILWAY_VOLUME_MOUNT_PATH } = process.env
const address = PUBLIC_URL || RENDER_EXTERNAL_URL || (RAILWAY_PUBLIC_DOMAIN && 'https://' + RAILWAY_PUBLIC_DOMAIN)
if (!address || new URL(address).protocol !== 'https:') throw new Error('Set PUBLIC_URL to the public HTTPS origin.')
createApp(new URL(address).origin, PEER_SECRET, claudeTask(process.env), process.env.PEER_OAUTH_DIR,
  PEER_IMAGE_DIR || (RAILWAY_VOLUME_MOUNT_PATH && RAILWAY_VOLUME_MOUNT_PATH + '/images')).listen(Number(PORT || 3000), '0.0.0.0')
