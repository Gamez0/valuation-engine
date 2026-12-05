import assert from 'node:assert/strict'
import test from 'node:test'
import {
  entryPV, gapPct, impliedGrowth, legacyCapPositiveGain, legacyReturn, priceCAGR,
  priceScenario, roundEntryDown, sensitivityGrid, terminalPrice,
} from '../dist/index.js'

test('cash flow discounting, inverse, price-only return and floor stay distinct', () => {
  assert.equal(terminalPrice('10', '0.1', '10', 2), '121')
  assert.equal(entryPV('121', ['11', '12.1'], '0.1', 2), '120')
  assert.equal(priceCAGR('100', '121', 2), '0.1')
  assert.equal(impliedGrowth('100', '10', '10', '0.1', 2), '0.1')
  assert.equal(gapPct('90', '100'), '-10')
  assert.equal(roundEntryDown('0.3', '0.1'), '0.3')
  assert.equal(roundEntryDown('0.29999999999999999999999999999999999999999999999', '0.1'), '0.2')
  assert.equal(roundEntryDown('123.456', '5'), '120')
})

test('sensitivity is deterministic and higher required return lowers a positive cap', () => {
  const scenario = { metricPerShare: '10', growth: '0.1', exitMultiple: '10', distributions: ['0'] }
  assert.deepEqual(sensitivityGrid(scenario, ['0', '0.1'], ['10', '11'], '0', 1)
    .map(row => row.cap), ['100', '110', '110', '121'])
  assert.ok(Number(priceScenario(scenario, '0.2', 1).cap) < Number(priceScenario(scenario, '0.1', 1).cap))
})

test('price inputs and the legacy gain interval reject invalid values', () => {
  assert.throws(() => terminalPrice('NaN', '0', '10', 1), /Invalid decimal/)
  assert.throws(() => terminalPrice('0', '0', '10', 1), /positive metric/)
  assert.throws(() => terminalPrice('1', '-1', '10', 1), /growth/)
  assert.throws(() => terminalPrice('1', '0', '10', 1.5), /years/)
  assert.throws(() => entryPV('10', [], '0', 1), /distribution/)
  assert.throws(() => gapPct('10', '0'), /regular close/)
  assert.throws(() => roundEntryDown('100', '0'), /rounding step/)
  const terms = { terminalPrice: '50', distribution: '10', gainTax: '0.22', distributionTax: '0', cost: '0' }
  assert.equal(legacyReturn('100', terms), '-0.4')
  assert.throws(() => legacyCapPositiveGain(terms, '0'), /NO_SOLUTION/)
})

test('computed cap stays below a rounding boundary and rejects zero underflow', () => {
  const belowStep = '0.29999999999999999999999999999999999999999999999'
  assert.equal(roundEntryDown(entryPV(belowStep, ['0'], '0', 1), '0.1'), '0.2')
  assert.throws(() => terminalPrice('1', '-0.99', '1', Number.MAX_SAFE_INTEGER), /underflow/)
})

test('a withheld entry has no gap', () => {
  assert.equal(gapPct(null, '100'), null)
})

test('total-return IRR distinguishes distribution cash flows and permits negative returns', async () => {
  const { totalReturnIRR, impliedMultiple } = await import('../dist/index.js')
  assert.equal(totalReturnIRR('120', '121', ['11', '12.1'], 2), '0.1')
  assert.equal(totalReturnIRR('100', '80', ['0'], 1), '-0.2')
  assert.equal(totalReturnIRR('100', '90', ['10'], 1), '0')
  assert.equal(impliedMultiple('100', '10', '0.1', '0.1', 2), '10')
})
