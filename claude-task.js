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
    if (!response.ok) {
      await response.body?.cancel()
      return {trigger:response.status===429 ? 'rate_limited' : 'rejected'}
    }
    // Return only the provider's canonical, authenticated run link.
    const data = await response.json().catch(()=>null)
    const id = data?.claude_code_session_id
    if (data?.type==='routine_fire' && typeof id==='string' && /^session_[A-Za-z0-9_-]{1,128}$/.test(id)) {
      const claudeRunUrl = 'https://claude.ai/code/'+id
      if (data.claude_code_session_url===claudeRunUrl) return {trigger:'accepted',claudeRunUrl}
    }
    return {trigger:'accepted'}
  }
}
