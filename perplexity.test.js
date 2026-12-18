import test from 'node:test'
import assert from 'node:assert/strict'
import { buildArgs, classify } from './perplexity.js'

test('perplexity args forward model and effort and stay non-interactive', () => {
  const a = buildArgs({ model: 'gemini-4-neon', effort: 'high' }, '/tmp/x', {})
  assert.deepEqual(a.slice(0, 6), ['computer', 'exec', '--json', '--on-interaction', 'deny', '--incognito'])
  assert.ok(a.includes('--model') && a[a.indexOf('--model') + 1] === 'gemini-4-neon')
  assert.ok(a[a.indexOf('--effort') + 1] === 'high')
  assert.equal(a.at(-1), '-')
  const d = buildArgs({}, '/tmp/x', { PPLX_DEFAULT_MODEL: 'm', PPLX_DEVICE: 'cloud' })
  assert.ok(d.includes('m') && d[d.indexOf('--device') + 1] === 'cloud')
})
test('perplexity exit codes map to relay failures', () => {
  assert.equal(classify(4), 'login_required')
  assert.equal(classify(124), 'timeout')
  assert.equal(classify(9), 'advisor_unavailable')
})
