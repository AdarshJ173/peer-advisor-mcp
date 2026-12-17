// Only the task can retrieve a question, through its own MCP authorization.
export function claudeTask({ CLAUDE_FIRE_URL: url, CLAUDE_FIRE_TOKEN: token }, post = fetch) {
  if (!url && !token) return
  if (!/^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9_-]+\/fire$/.test(url) ||
      !token || /\s/.test(token)) throw new Error('Check Claude task Fire URL and trigger token.')
  return async () => {
    const response = await post(url, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
      headers:{
        authorization:'Bearer '+token,
        'anthropic-version':'2023-06-01',
        'anthropic-beta':'experimental-cc-routine-2026-04-01',
        'content-type':'application/json'
      }, body:'{}'
    })
    await response.body?.cancel()
    return response.ok ? 'accepted' : response.status===429 ? 'rate_limited' : 'rejected'
  }
}
