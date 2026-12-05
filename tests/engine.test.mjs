import assert from 'node:assert/strict'
import test from 'node:test'
import { gapAgainstClose, refreshQuote, refreshValuation } from '../dist/index.js'
import { compareForDryRun } from '../dist/dry-run.js'

// Synthetic fixtures for software invariants. They are not research inputs.
const price = (amount, currency = 'USD') => ({ amount, currency, unit: 'per-share' })
const source = (version, asOf = '2026-12-03') => ({ reference: 'fixture', version, asOf })
const close = (amount, asOf = '2026-12-04') => ({
  instrumentId: 'fixture:one', session: 'regular', price: price(amount), source: source('close-1', asOf),
})
const initial = {
  instrumentId: 'fixture:one',
  adoptedPrice: { price: price(90), source: source('adoption-1') },
  calculatedCeiling: { price: price(120), research: source('research-1'), methodVersion: 'fixture-1' },
}

test('gap uses the close as denominator and preserves the sign', () => {
  assert.equal(gapAgainstClose(price(120), price(100)), 0.2)
  assert.equal(gapAgainstClose(price(90), price(100)), -0.1)
  assert.equal(gapAgainstClose(price(100), price(100)), 0)
})

test('quote refresh updates only the close and gaps, with separate references', () => {
  const updated = refreshQuote(initial, close(100), '2026-12-04')
  assert.deepEqual(updated.gaps, { calculated: 0.2, adopted: -0.1 })
  assert.equal(updated.calculatedCeiling, initial.calculatedCeiling)
  assert.equal(updated.adoptedPrice, initial.adoptedPrice)
  assert.deepEqual(compareForDryRun(initial, updated).changes.map(change => change.field),
    ['close', 'calculatedGap', 'adoptedGap'])
  assert.equal(initial.close, undefined)
})

test('valuation refresh preserves the close and adopted price and records research lineage', () => {
  const state = refreshQuote(initial, close(100), '2026-12-04')
  const input = { instrumentId: state.instrumentId, research: source('research-2') }
  const updated = refreshValuation(state, input, research => {
    assert.equal(research, input)
    return { price: price(110), methodVersion: 'fixture-2' }
  })
  assert.equal(updated.close, state.close)
  assert.equal(updated.adoptedPrice, state.adoptedPrice)
  assert.deepEqual(updated.calculatedCeiling, {
    price: price(110), methodVersion: 'fixture-2', research: input.research,
  })
  assert.deepEqual(updated.gaps, { calculated: 0.1, adopted: -0.1 })
  assert.deepEqual(compareForDryRun(state, updated).changes.map(change => change.field),
    ['calculatedCeiling', 'calculatedGap'])
})

test('quote without valuation or adoption has no invented gap', () => {
  const updated = refreshQuote({ instrumentId: initial.instrumentId }, close(100), '2026-12-04')
  assert.deepEqual(updated.gaps, {})
})

test('invalid amounts, currency, unit and overflow fail closed', () => {
  for (const value of [0, -1, Infinity, NaN, undefined]) {
    assert.throws(() => gapAgainstClose(price(value), price(1)), /finite positive/)
  }
  assert.throws(() => gapAgainstClose(price(5, 'usd'), price(1)), /currency code/)
  assert.throws(() => gapAgainstClose(price(5, 'KRW'), price(1)), /Currency mismatch/)
  assert.throws(() => gapAgainstClose({ ...price(5), unit: 'total' }, price(1)), /per-share/)
  assert.throws(() => gapAgainstClose(price(Number.MAX_VALUE), price(Number.MIN_VALUE)), /Non-finite/)
})

test('quote rejects the wrong instrument, session, date, or a stale update', () => {
  const latest = '2026-12-04'
  assert.throws(() => refreshQuote(initial, { ...close(100), instrumentId: 'other' }, latest), /Instrument mismatch/)
  assert.throws(() => refreshQuote(initial, { ...close(100), session: 'extended' }, latest), /regular-session/)
  assert.throws(() => refreshQuote(initial, close(100, '2026-02-30'), latest), /Invalid calendar date/)
  assert.throws(() => refreshQuote(initial, close(100, '2026-12-03'), latest), /latest completed/)
  assert.throws(() => refreshQuote(initial, close(100, '2026-12-05'), latest), /latest completed/)
  const updated = refreshQuote(initial, close(100), latest)
  assert.throws(() => refreshQuote(updated, close(99, '2026-12-03'), '2026-12-03'), /Stale close/)
})

test('valuation rejects bad research lineage before calling the model', () => {
  const wrong = () => assert.fail('calculator must not be called')
  assert.throws(() => refreshValuation(initial, { instrumentId: 'other', research: source('r') }, wrong), /Instrument mismatch/)
  assert.throws(() => refreshValuation(initial, { instrumentId: initial.instrumentId, research: source('') }, wrong), /source version/)
  assert.throws(() => refreshValuation(initial, {
    instrumentId: initial.instrumentId, research: source('r', '2026-12-02'),
  }, wrong), /Stale research/)
})

test('invalid calculated values, missing outputs, and failures do not replace state', () => {
  const input = { instrumentId: initial.instrumentId, research: source('next') }
  assert.throws(() => refreshValuation(initial, input, () => undefined), /Missing calculation/)
  assert.throws(() => refreshValuation(initial, input, () => ({ price: price(NaN), methodVersion: 'v' })), /finite positive/)
  assert.throws(() => refreshValuation(initial, input, () => ({ price: price(2), methodVersion: '' })), /method version/)
  assert.throws(() => refreshValuation(initial, input, () => { throw new Error('fixture failure') }), /fixture failure/)
  assert.equal(initial.calculatedCeiling.price.amount, 120)
})

test('dry-run ignores object key order and rejects unrelated instruments', () => {
  const original = refreshQuote(initial, close(100), '2026-12-04')
  const reordered = {
    ...original,
    adoptedPrice: { ...initial.adoptedPrice, price: { unit: 'per-share', currency: 'USD', amount: 90 } },
  }
  assert.deepEqual(compareForDryRun(original, reordered), {
    mode: 'dry-run', instrumentId: initial.instrumentId, changes: [],
  })
  assert.throws(() => compareForDryRun(original, { instrumentId: 'other' }), /Instrument mismatch/)
})

test('adopted price and calculated ceiling must share a currency even without a close', () => {
  const input = { instrumentId: initial.instrumentId, research: source('next') }
  assert.throws(() => refreshValuation(initial, input, () => ({
    price: price(120, 'KRW'), methodVersion: 'fixture-2',
  })), /Currency mismatch/)
})

test('dry-run rejects a non-finite gap instead of silently serializing it as null', () => {
  assert.throws(() => compareForDryRun(initial, { ...initial, gaps: { adopted: NaN } }), /Non-finite/)
})
