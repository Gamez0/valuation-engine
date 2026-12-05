import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { evaluateResearch, validateResearch } from '../dist/index.js'

const asOf = '2026-01-10T12:00:00Z'
const reference = {
  id: 'metric', sourceUrl: 'https://example.com/fixture', publishedAt: asOf, observedAt: asOf,
  retrievedAt: '2026-01-11T12:00:00Z', period: 'FY2025', value: '10',
  unit: 'per-share', currency: 'USD', kind: 'OBSERVED', quality: 'PASS',
}
const research = {
  schemaVersion: 1, instrumentId: { exchange: 'TEST', symbol: 'SYNTH', currency: 'USD' },
  asOf, researchId: 'synthetic', inputVersion: '1', modelId: 'EPS_PER', modelVersion: '1',
  basis: { currency: 'USD', horizonYears: 1, returnType: 'PRICE', taxModelId: 'NONE', costModelId: 'NONE', fxModelId: 'NONE' },
  requiredReturn: '0', roundingStep: '1',
  metricBasis: { unit: 'per-share', period: 'FY2025', shares: '100', splitBasis: 'test fixture' },
  scenarios: ['bull', 'bear', 'base'].map((name, index) => ({
    name, metricPerShare: '10', growth: ['0.2', '-0.1', '0.1'][index], exitMultiple: '10',
    distributions: ['0'], metricEvidenceId: 'metric', evidenceIds: ['metric'],
  })),
  evidence: [reference], alternatives: [],
  thesis: 'Synthetic test', invalidation: ['Synthetic condition'], previousEntry: '91',
}

test('research CLI validates then returns ordered scenario ceilings and preserves the previous entry', () => {
  const run = command => spawnSync(process.execPath, ['bin/valuation.mjs', command], {
    input: JSON.stringify(research), encoding: 'utf8',
  })
  const validation = run('validate')
  assert.equal(validation.status, 0)
  assert.deepEqual(JSON.parse(validation.stdout), { status: 'VALID', evidenceQuality: 'PASS' })
  const evaluation = run('evaluate')
  assert.equal(evaluation.status, 0)
  const result = JSON.parse(evaluation.stdout)
  assert.deepEqual(result.scenarios.map(({ name, roundedCap }) => [name, roundedCap]),
    [['bear', '90'], ['base', '110'], ['bull', '120']])
  assert.equal(result.previousEntry, '91')
})

test('structural validation identifies invalid decimal, future or cyclic evidence and wrong metric units', () => {
  assert.equal(validateResearch({ ...research, requiredReturn: 'Infinity' }).status, 'INVALID')
  const invalid = validateResearch({
    ...research, evidence: [{
      ...reference, unit: 'total', publishedAt: '2026-01-11T00:00:00Z', dependencies: ['metric'],
    }],
  })
  assert.equal(invalid.status, 'INVALID')
  for (const code of ['FUTURE_EVIDENCE', 'CYCLIC_EVIDENCE', 'METRIC_EVIDENCE_MISMATCH']) {
    assert.ok(invalid.issues.some(issue => issue.code === code))
  }
})

test('failed evidence holds the previous entry and tiny rounded ceilings are nullable', () => {
  const failed = evaluateResearch({ ...research, evidence: [{ ...reference, quality: 'FAIL' }] })
  assert.deepEqual(failed, { status: 'HOLD_REVIEW', evidenceQuality: 'FAIL', previousEntry: '91' })
  const result = evaluateResearch({ ...research, roundingStep: '1000', previousEntry: null })
  assert.ok(result.scenarios.every(scenario => scenario.roundedCap === null))
  assert.equal(result.previousEntry, null)
})
