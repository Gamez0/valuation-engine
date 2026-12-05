import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const inputs = {
  currency: 'USD',
  unit: 'per-share',
  metricPerShare: '10',
  growth: '0.1',
  exitMultiple: '10',
  requiredReturn: '0.1',
  years: 2,
  distributions: ['11', '12.1'],
}
const run = input => spawnSync(process.execPath, ['bin/value.mjs'], { input, encoding: 'utf8' })

test('CLI reads JSON and returns the calculated ceiling and terminal price', () => {
  const result = run(JSON.stringify(inputs))
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), {
    currency: 'USD', unit: 'per-share', terminalPrice: '121', calculatedCeiling: '120',
  })
})

test('CLI returns nonzero and leaves stdout empty for unusable input', () => {
  for (const input of ['{', JSON.stringify({ ...inputs, unit: 'total' }), JSON.stringify({
    ...inputs, requiredReturn: undefined,
  })]) {
    const result = run(input)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.ok(result.stderr)
  }
})
