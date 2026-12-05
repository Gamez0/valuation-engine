import assert from 'node:assert/strict'
import test from 'node:test'
import { checkCollectionSnapshot, planQuoteRefresh } from '../dist/index.js'

const instrumentId = { exchange: 'TEST', symbol: 'A', currency: 'USD' }
const day = '2026-11-27'
const completedAt = day + 'T18:00:00Z'
const sourceUrl = 'https://example.com/synthetic'
const quote = { instrumentId, sourceUrl, sessionDate: day, retrievedAt: day + 'T18:01:00Z', close: '100',
  regularSession: true, adjusted: false, quality: 'PASS' }
const row = { id: 'row', instrumentId, previousQuote: null, entries: { first: '90', active: '80', concentrated: null } }
const snapshot = { asOf: '2026-11-28T15:00:00Z', rows: [row], calendars: [{
  exchange: 'TEST', timeZone: 'America/New_York', sourceUrl, firstDate: day, coveredThrough: '2026-11-28',
  sessions: [{ date: day, completedAt }],
}] }

test('quote plan uses an explicitly covered holiday and early-close session', () => {
  const result = planQuoteRefresh(snapshot, [quote, { ...quote, adjusted: true }])
  assert.equal(result.rejectedQuotes, 1)
  assert.deepEqual(result.rows[0].changes.gapPct, { first: '-10', active: '-20', concentrated: null })
  assert.deepEqual(Object.keys(result.rows[0].changes).sort(), ['close', 'gapPct', 'retrievedAt', 'sessionDate', 'sourceUrl'])
  assert.equal(row.previousQuote, null)
  const beforeClose = planQuoteRefresh({ ...snapshot, asOf: day + 'T17:00:00Z' }, [quote])
  assert.equal(beforeClose.rows[0].reason, 'CALENDAR_COVERAGE_MISSING')
})

test('same-day repeats do not patch and conflicting closes preserve the previous row', () => {
  const replay = { ...snapshot, rows: [{ ...row, previousQuote: quote }] }
  assert.equal(planQuoteRefresh(replay, [{ ...quote, close: '100.0' }]).rows[0].status, 'NOOP')
  assert.equal(planQuoteRefresh(replay, [{ ...quote, close: '99' }]).rows[0].reason, 'CONFLICT')
  assert.equal(planQuoteRefresh(snapshot, [quote, { ...quote, close: '99' }]).rows[0].reason, 'CONFLICT')
  assert.equal(planQuoteRefresh({ ...snapshot, asOf: '2026-11-29T18:00:00Z' }, [quote]).rows[0].reason, 'CALENDAR_COVERAGE_MISSING')
})

test('DGS10 snapshot checks commit, matching metadata, official observation date and unit conversion', () => {
  const retrieved_at = '2026-11-27T21:00:00.123456Z'
  const input = { asOf: snapshot.asOf, latestPublishedObservation: day, latestPublishedValue: '4.25',
    latestCommit: 'a'.repeat(40), statusCommit: 'a'.repeat(40),
    latest: { schema_version: 1, series_id: 'DGS10', unit: 'percent_per_annum', value: 4.25,
      observation_date: day, retrieved_at, source_url: sourceUrl },
    status: { status: 'success', observation_date: day, retrieved_at },
  }
  assert.equal(checkCollectionSnapshot(input).rate, '0.0425')
  assert.equal(checkCollectionSnapshot({ ...input, status: { ...input.status, retrieved_at: '2026-11-27T21:00:00.123457Z' } }).reason, 'SNAPSHOT_MISMATCH')
  assert.equal(checkCollectionSnapshot({ ...input, latestPublishedObservation: '2026-11-28' }).reason, 'FRED_OBSERVATION_MISMATCH')
  assert.equal(checkCollectionSnapshot({ ...input, latestPublishedValue: '4.24' }).reason, 'FRED_VALUE_MISMATCH')
  assert.equal(checkCollectionSnapshot({ ...input, statusCommit: 'b'.repeat(40) }).reason, 'COMMIT_MISMATCH')
  assert.equal(checkCollectionSnapshot({ ...input, status: { ...input.status, status: 'failed' } }).reason, 'COLLECTION_FAILED')
})
