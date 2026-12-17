// Report worker contact separately from actual CLI events. Never forward CLI output.
export function heartbeat(call,claim,initial='starting') {
  let phase=initial, busy=false, stopped=false
  const send=async()=>{
    if (busy || stopped) return
    busy=true
    try { await call('send_answer',{claim,progress:phase}) }
    catch { /* A missed heartbeat must not repeat or cancel a consultation. */ }
    finally { busy=false }
  }
  const timer=setInterval(send,10000)
  void send()
  return {
    update(value) { phase=value; void send() },
    stop() { stopped=true; clearInterval(timer) }
  }
}

export function activity(job,lastPollAt,now=Date.now()) {
  const secondsSinceHeartbeat=job.beat===undefined?null:Math.floor((now-job.beat)/1000)
  const stage=!job.claim ?
    (lastPollAt!==undefined && now-lastPollAt<45000?'queued':'no_recent_listener') :
    secondsSinceHeartbeat===null?'claimed':secondsSinceHeartbeat>=35?'contact_lost':job.stage
  return {
    status:'pending',stage,claimed:!!job.claim,secondsSinceHeartbeat,
    lastStageAt:job.stageAt===undefined?null:new Date(job.stageAt).toISOString(),
    expiresAt:new Date(job.until).toISOString(),
    next:stage==='no_recent_listener'?'Start an advisor. Do not resubmit.':
      stage==='contact_lost'?'Check worker connectivity. The claim remains reserved.':
      'Use check_answer with this ticket. Stop at expiry.'
  }
}
