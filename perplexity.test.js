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

test('perplexity model list parses modes, models and efforts', async () => {
  const { parseModels } = await import('./perplexity.js')
  const text = 'Modes\n  light                           Light\n      Claude Sonnet 5.5 for everyday tasks.\n  standard                        Standard  (default)\nModels\n  pplx_asi_gpt_6_3_astra          GPT-6.3 Astra  [New]\n  pplx_asi_gemini_neon            Gemini 4 Neon\n      efforts: low, medium (default), high\n'
  const m = parseModels(text)
  assert.deepEqual(m.map(x => x.id), ['light', 'standard', 'pplx_asi_gpt_6_3_astra', 'pplx_asi_gemini_neon'])
  assert.equal(m[1].name, 'Standard'); assert.equal(m[0].kind, 'mode'); assert.equal(m[2].name, 'GPT-6.3 Astra')
  assert.deepEqual(m[3].efforts, ['low', 'medium', 'high'])
  assert.deepEqual(m[2].efforts, m[3].efforts)
  assert.deepEqual(m[0].efforts, [])
})
