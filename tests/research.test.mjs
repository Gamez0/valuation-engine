import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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

test('version 2 ties each scenario parameter and required return to matching evidence', () => {
  const assumption = (id, value, unit) => ({
    ...reference, id, value, unit, currency: undefined, kind: 'ASSUMPTION',
    rationale: 'Synthetic basis', range: [value, value], invalidation: 'Synthetic trigger',
  })
  const input = {
    ...research, schemaVersion: 2, requiredReturnEvidenceId: 'rate',
    scenarios: research.scenarios.map(item => ({
      ...item, growthEvidenceId: item.name, exitMultipleEvidenceId: 'multiple',
      evidenceIds: ['metric', item.name, 'multiple'],
    })),
    evidence: [reference, assumption('rate', '0', 'ratio'), assumption('multiple', '10', 'multiple'),
      ...research.scenarios.map(item => assumption(item.name, item.growth, 'ratio'))],
  }
  assert.equal(evaluateResearch(input).assumptionEvidenceComplete, true)
  const decision = {
    action: 'RAISE', previousEntry: '91', proposedEntry: '100', researchId: input.researchId,
    rationale: 'Synthetic rationale', approvedAt: asOf, approvedBy: 'test reviewer',
  }
  assert.deepEqual(evaluateResearch({ ...input, decision }).decision, {
    status: 'CHECKED', action: 'RAISE', entry: '100',
  })
  assert.deepEqual(evaluateResearch({ ...input, decision: { ...decision, proposedEntry: '111' } }).decision, {
    status: 'REJECTED', entry: '91', reason: 'ABOVE_CAP',
  })
  assert.equal(validateResearch({ ...input, requiredReturn: '0.1' }).issues[0].code, 'ASSUMPTION_EVIDENCE_MISMATCH')
  assert.ok(validateResearch({ ...research, schemaVersion: 2 }).issues.some(item => item.code === 'MISSING_ASSUMPTION_EVIDENCE'))
  assert.equal(validateResearch({ ...research, asOf: '2026-01-10T12:00:00.0001Z' }).status, 'INVALID')
})

test('alternatives compare only on the same basis and explicitly show percentage point spread to the hurdle', () => {
  const alternative = { id: 'same', asOf, basis: research.basis, expectedReturn: '0.08', evidenceIds: ['metric'] }
  const result = evaluateResearch({
    ...research, alternatives: [alternative, { ...alternative, id: 'different', basis: { ...research.basis, horizonYears: 2 } }],
  })
  assert.deepEqual(result.alternatives.map(item => [item.id, item.status]), [['different', 'INCOMPARABLE'], ['same', 'COMPARABLE']])
  assert.deepEqual(result.alternatives[0].reasons, ['horizonYears'])
  assert.equal(result.alternatives[1].differenceToRequiredReturnPctPoints, '8')
})

test('one-year legacy evaluation uses the supplied tax terms and holds when the base has no solution', () => {
  const basis = { ...research.basis, returnType: 'TOTAL', taxModelId: 'LEGACY_1Y', costModelId: 'LEGACY_1Y' }
  const legacy = { gainTax: '0.2', distributionTax: '0.1', cost: '0.005' }
  const comparable = { id: 'same', asOf, basis, legacy, expectedReturn: '0.04', evidenceIds: ['metric'] }
  const input = {
    ...research, basis, legacy, requiredReturn: '0.08',
    alternatives: [comparable, { ...comparable, id: 'diff', legacy: { ...legacy, cost: '0.01' } }],
    scenarios: research.scenarios.map(item => ({ ...item, distributions: ['2'] })),
  }
  const result = evaluateResearch(input)
  assert.equal(result.status, 'CALCULATED')
  assert.ok(result.scenarios[1].returnAtRoundedCap)
  assert.deepEqual(result.alternatives[0].reasons, ['legacy.cost'])
  assert.equal(result.alternatives[1].status, 'COMPARABLE')
  const hold = evaluateResearch({ ...input, requiredReturn: '-0.1' })
  assert.equal(hold.status, 'HOLD_REVIEW')
  assert.equal(hold.scenarios[1].status, 'NO_SOLUTION')
  assert.equal(hold.previousEntry, '91')
})

test('CLI canonical hashes ignore safe input representations and batch exposes partial status', () => {
  const run = (command, value) => spawnSync(process.execPath, ['bin/valuation.mjs', command], {
    input: JSON.stringify(value), encoding: 'utf8',
  })
  const result = JSON.parse(run('evaluate', research).stdout)
  const equivalent = JSON.parse(run('evaluate', {
    ...research, asOf: '2026-01-10T21:00:00+09:00', requiredReturn: '0.000',
    scenarios: [...research.scenarios].reverse(),
  }).stdout)
  assert.deepEqual(equivalent, result)
  assert.match(result.resultHash, /^[a-f0-9]{64}$/)
  const batch = run('batch', [research, { ...research, requiredReturn: null }])
  assert.equal(batch.status, 1)
  assert.deepEqual(JSON.parse(batch.stdout).counts, { calculated: 1, held: 0, invalid: 1 })
})

test('verify command checks a stored result and rejects tampering', () => {
  const directory = mkdtempSync(join(tmpdir(), 'valuation-verify-'))
  try {
    const resultFile = join(directory, 'result.json')
    const run = (command, options) => spawnSync(process.execPath, ['bin/valuation.mjs', command, ...options], {
      input: JSON.stringify(research), encoding: 'utf8',
    })
    assert.equal(run('evaluate', ['--output', resultFile]).status, 0)
    const result = JSON.parse(readFileSync(resultFile, 'utf8'))
    assert.match(result.codeHash, /^[a-f0-9]{64}$/)
    assert.equal(JSON.parse(run('verify', ['--result', resultFile]).stdout).status, 'VERIFIED')
    result.previousEntry = '91.0'
    writeFileSync(resultFile, JSON.stringify(result))
    const verification = run('verify', ['--result', resultFile])
    assert.equal(verification.status, 1)
    assert.equal(JSON.parse(verification.stdout).issues[0].code, 'HASH_MISMATCH')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('research keeps total-return IRR, price-only inverse, downside and sensitivity separate', () => {
  const input = { ...research, referencePrice: '100', sensitivity: { growthRates: ['0', '0.1'], exitMultiples: ['10'] } }
  const result = evaluateResearch(input)
  assert.equal(result.scenarios[1].inverse.basis, 'PRICE_ONLY')
  assert.equal(result.scenarios[1].inverse.growth, '0')
  assert.equal(result.bearDownside.basis, 'PRICE_ONLY')
  assert.deepEqual(result.sensitivity.map(item => item.rawCap), ['100', '110'])
  const total = evaluateResearch({ ...input, basis: { ...input.basis, returnType: 'TOTAL' } })
  assert.equal(total.scenarios[1].returnBasis, 'TOTAL_RETURN_IRR')
  assert.equal(total.scenarios[1].inverse, null)
})
