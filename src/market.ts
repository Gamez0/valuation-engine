import { Decimal } from 'decimal.js'
import { z } from 'zod'
import { gapPct } from './core/valuation.js'

const date = z.iso.date()
const instant = z.iso.datetime({ offset: true }).regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/)
const label = z.string().trim().min(1)
const sha = z.string().regex(/^[a-f0-9]{40}$/)
const price = z.string().max(128).regex(/^\d+(?:\.\d+)?$/)
  .pipe(z.string().refine(value => new Decimal(value).gt(0)))
const currency = z.string().regex(/^[A-Z]{3}$/)
const sourceUrl = z.url({ protocol: /^https$/ })
const instrument = z.strictObject({ exchange: label, symbol: label, currency })
const quote = z.strictObject({
  instrumentId: instrument, sourceUrl, sessionDate: date, close: price, retrievedAt: instant,
  regularSession: z.literal(true), adjusted: z.literal(false), quality: z.literal('PASS'),
})
const calendar = z.strictObject({
  exchange: label, timeZone: label, sourceUrl, firstDate: date, coveredThrough: date,
  sessions: z.array(z.strictObject({ date, completedAt: instant })).min(1).max(370),
})
const watchlist = z.strictObject({
  asOf: instant,
  calendars: z.array(calendar).min(1).max(30),
  rows: z.array(z.strictObject({
    id: label, instrumentId: instrument, previousQuote: quote.nullable(),
    entries: z.strictObject({ first: price.nullable(), active: price.nullable(), concentrated: price.nullable() }),
  })).min(1).max(500),
})
const quoteIdentity = ({ exchange, symbol }: z.infer<typeof instrument>) => JSON.stringify([exchange, symbol])

function localDate(when: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(when))
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key)?.value).join('-')
}

export function planQuoteRefresh(input: unknown, quotes: unknown) {
  const snapshot = watchlist.parse(input)
  const incoming = z.array(z.unknown()).max(1000).parse(quotes)
  const runTime = Date.parse(snapshot.asOf)
  const exchanges = new Map<string, { date: string; completedAt: string } | undefined>()
  for (const item of snapshot.calendars) {
    if (exchanges.has(item.exchange)) throw new RangeError('Duplicate exchange calendar')
    const sessionDates = new Set<string>()
    for (const session of item.sessions) {
      if (sessionDates.has(session.date) || session.date < item.firstDate ||
        session.date > item.coveredThrough || localDate(session.completedAt, item.timeZone) !== session.date) {
        throw new RangeError('Invalid or duplicate calendar session')
      }
      sessionDates.add(session.date)
    }
    const today = localDate(snapshot.asOf, item.timeZone)
    const latest = item.firstDate <= today && item.coveredThrough >= today
      ? item.sessions.filter(session => Date.parse(session.completedAt) <= runTime)
        .sort((a, b) => b.date.localeCompare(a.date))[0]
      : undefined
    exchanges.set(item.exchange, latest)
  }
  const quotesByInstrument = new Map<string, z.infer<typeof quote>[]>()
  let rejectedQuotes = 0
  for (const raw of incoming) {
    const parsed = quote.safeParse(raw)
    if (!parsed.success) {
      rejectedQuotes++
      continue
    }
    const candidate = parsed.data
    const key = quoteIdentity(candidate.instrumentId)
    const entries = quotesByInstrument.get(key) ?? []
    entries.push(candidate)
    quotesByInstrument.set(key, entries)
  }
  const seenRows = new Set<string>()
  const seenInstruments = new Set<string>()
  const rows = snapshot.rows.map(row => {
    const key = quoteIdentity(row.instrumentId)
    if (seenRows.has(row.id) || seenInstruments.has(key)) throw new RangeError('Duplicate watchlist row')
    seenRows.add(row.id)
    seenInstruments.add(key)
    const previous = row.previousQuote
    if (previous && (quoteIdentity(previous.instrumentId) !== key ||
      previous.instrumentId.currency !== row.instrumentId.currency)) throw new RangeError('Previous quote identity mismatch')
    const completed = exchanges.get(row.instrumentId.exchange)
    const fail = (reason: string) => ({ id: row.id, status: 'HOLD' as const, reason })
    if (!completed) return fail('CALENDAR_COVERAGE_MISSING')
    const candidates = quotesByInstrument.get(key) ?? []
    const eligible = candidates.filter(candidate => candidate.sessionDate === completed.date &&
      candidate.instrumentId.currency === row.instrumentId.currency &&
      Date.parse(candidate.retrievedAt) >= Date.parse(completed.completedAt) &&
      Date.parse(candidate.retrievedAt) <= runTime)
    const next = eligible.sort((a, b) => Date.parse(b.retrievedAt) - Date.parse(a.retrievedAt) ||
      a.sourceUrl.localeCompare(b.sourceUrl))[0]
    if (!next) return fail(candidates.length ? 'QUOTE_NOT_ELIGIBLE' : 'QUOTE_MISSING')
    if (eligible.some(candidate => !new Decimal(candidate.close).eq(next.close))) return fail('CONFLICT')
    if (previous?.sessionDate === next.sessionDate) {
      return new Decimal(previous.close).eq(next.close) ? { id: row.id, status: 'NOOP' as const } : fail('CONFLICT')
    }
    if (previous && previous.sessionDate > next.sessionDate) return fail('STALE')
    const gaps = {
      first: gapPct(row.entries.first, next.close),
      active: gapPct(row.entries.active, next.close),
      concentrated: gapPct(row.entries.concentrated, next.close),
    }
    return { id: row.id, status: 'PLANNED' as const, changes: { close: next.close,
      sessionDate: next.sessionDate, sourceUrl: next.sourceUrl, retrievedAt: next.retrievedAt, gapPct: gaps } }
  })
  return { mode: 'DRY_RUN' as const, asOf: snapshot.asOf, rejectedQuotes, rows }
}

const collectionInstant = z.iso.datetime({ offset: true }).regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})$/)

function timestampNanoseconds(value: string): bigint {
  const fraction = /\.(\d+)(?=Z|[+-])/.exec(value)
  const wholeSeconds = value.replace(/\.\d+(?=Z|[+-])/, '')
  return BigInt(Date.parse(wholeSeconds)) * 1_000_000n + BigInt((fraction?.[1] ?? '').padEnd(9, '0'))
}

const collectionSnapshot = z.strictObject({
  asOf: instant, latestPublishedObservation: date, latestPublishedValue: z.string().max(128).regex(/^-?\d+(?:\.\d+)?$/),
  latestCommit: sha, statusCommit: sha,
  latest: z.object({
    schema_version: z.literal(1), series_id: z.literal('DGS10'), unit: z.literal('percent_per_annum'),
    value: z.number(), observation_date: date, retrieved_at: collectionInstant, source_url: sourceUrl,
  }),
  status: z.object({
    status: label, observation_date: date.optional(), retrieved_at: collectionInstant,
  }),
})

export function checkCollectionSnapshot(input: unknown) {
  const snapshot = collectionSnapshot.parse(input)
  const { latest, status } = snapshot
  const fail = (reason: string) => ({ status: 'HOLD' as const, reason })
  if (snapshot.latestCommit !== snapshot.statusCommit) return fail('COMMIT_MISMATCH')
  if (status.status !== 'success') return fail('COLLECTION_FAILED')
  if (status.observation_date !== latest.observation_date ||
    timestampNanoseconds(status.retrieved_at) !== timestampNanoseconds(latest.retrieved_at)) return fail('SNAPSHOT_MISMATCH')
  if (timestampNanoseconds(latest.retrieved_at) > timestampNanoseconds(snapshot.asOf) ||
    latest.observation_date > localDate(snapshot.asOf, 'America/New_York')) return fail('FUTURE_OBSERVATION')
  if (latest.observation_date !== snapshot.latestPublishedObservation) return fail('FRED_OBSERVATION_MISMATCH')
  if (!new Decimal(latest.value).eq(snapshot.latestPublishedValue)) return fail('FRED_VALUE_MISMATCH')
  return { status: 'VERIFIED' as const, commit: snapshot.latestCommit,
    observationDate: latest.observation_date, retrievedAt: latest.retrieved_at, sourceUrl: latest.source_url,
    rate: new Decimal(latest.value).div(100).toFixed(), unit: 'annual-ratio' as const }
}
