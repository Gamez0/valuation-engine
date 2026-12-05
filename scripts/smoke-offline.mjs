import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const directory = resolve(process.argv[2] ?? '.')
const tmp = mkdtempSync(join(tmpdir(), 'valuation-offline-'))
assert.equal(process.version, 'v22.16.0')
assert.ok(!existsSync(join(directory, 'node_modules')) && !existsSync(join(directory, '.git')))
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const put = (file, value) => {
  const path = join(tmp, file)
  writeFileSync(path, JSON.stringify(value))
  return path
}
const cli = join(directory, 'valuation.mjs')
const manifest = read(join(directory, 'manifest.json'))
assert.equal(createHash('sha256').update(readFileSync(cli)).digest('hex'), manifest.sha256)
function execute(command, args = [], input, exit = 0) {
  const run = spawnSync(process.execPath, [cli, command, ...args], { cwd: tmp, encoding: 'utf8', input })
  assert.equal(run.status, exit, run.error?.message ?? run.stderr ?? run.stdout)
  return run.stdout ? JSON.parse(run.stdout) : undefined
}
const example = join(directory, 'synthetic-research.json')
const result = join(tmp, 'result.json')
const expected = read(join(directory, 'synthetic-expected.json'))
assert.deepEqual(execute('validate', [], readFileSync(example, 'utf8')), { status: 'VALID', evidenceQuality: 'PASS' })
execute('evaluate', ['--input', example, '--output', result])
assert.deepEqual(read(result), expected)
assert.equal(expected.codeCommit, manifest.codeCommit)
assert.deepEqual(execute('verify', ['--input', example, '--result', result]),
  read(join(directory, 'synthetic-verify-expected.json')))
const altered = put('altered.json', { ...expected, previousEntry: '1' })
assert.equal(execute('verify', ['--input', example, '--result', altered], undefined, 1).issues[0].code, 'HASH_MISMATCH')
const batch = put('batch.json', [read(example), {}])
assert.deepEqual(execute('batch', ['--input', batch], undefined, 1).counts, { calculated: 1, held: 0, invalid: 1 })

const sourceUrl = 'https://example.com/synthetic'
const instrumentId = { exchange: 'TEST', symbol: 'SYNTH', currency: 'USD' }
const sessionDate = '2026-01-09'
const completedAt = '2026-01-09T21:00:00Z'
const asOf = '2026-01-10T22:00:00Z'
const retrievedAt = '2026-01-09T21:30:00Z'
const watchlist = put('watchlist.json', { asOf, rows: [{ id: 'synthetic-row', instrumentId, previousQuote: null,
  entries: { first: '9', active: null, concentrated: null } }], calendars: [{
  exchange: 'TEST', timeZone: 'America/New_York', sourceUrl, firstDate: sessionDate,
  coveredThrough: '2026-01-10', sessions: [{ date: sessionDate, completedAt }],
}] })
const quotes = put('quotes.json', [{ instrumentId, sourceUrl, sessionDate, retrievedAt, close: '10', quality: 'PASS',
  adjusted: false, regularSession: true }])
assert.equal(execute('quote-refresh', ['--input', watchlist, '--quotes', quotes, '--dry-run']).rows[0].changes.gapPct.first, '-10')
const collection = put('collection.json', { asOf, latestPublishedObservation: sessionDate, latestPublishedValue: '4',
  latestCommit: 'a'.repeat(40), statusCommit: 'a'.repeat(40),
  latest: { schema_version: 1, series_id: 'DGS10', unit: 'percent_per_annum',
    value: 4, observation_date: sessionDate, retrieved_at: retrievedAt, source_url: sourceUrl },
  status: { status: 'success', observation_date: sessionDate, retrieved_at: retrievedAt },
})
assert.equal(execute('collection-check', ['--input', collection]).rate, '0.04')
console.log('Node v22.16.0: six offline commands passed; verify rejected a modified result.')
