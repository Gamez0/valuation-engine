import type { ValuationState } from './index.js'

type Field = 'close' | 'calculatedCeiling' | 'adoptedPrice' | 'calculatedGap' | 'adoptedGap'
type Value = ValuationState['close' | 'calculatedCeiling' | 'adoptedPrice'] | number
type Snapshot = Record<Field, Value>

function snapshot(state: ValuationState): Snapshot {
  const { close, calculatedCeiling, adoptedPrice, gaps } = state
  for (const gap of [gaps?.calculated, gaps?.adopted]) {
    if (gap !== undefined && !Number.isFinite(gap)) throw new Error('Non-finite price gap')
  }
  return {
    close: close && {
      instrumentId: close.instrumentId, session: close.session,
      price: canonicalPrice(close.price), source: canonicalSource(close.source),
    },
    calculatedCeiling: calculatedCeiling && {
      price: canonicalPrice(calculatedCeiling.price), methodVersion: calculatedCeiling.methodVersion,
      research: canonicalSource(calculatedCeiling.research),
    },
    adoptedPrice: adoptedPrice && {
      price: canonicalPrice(adoptedPrice.price), source: canonicalSource(adoptedPrice.source),
    },
    calculatedGap: gaps?.calculated,
    adoptedGap: gaps?.adopted,
  }
}

function canonicalPrice({ amount, currency, unit }: NonNullable<ValuationState['close']>['price']) {
  return { amount, currency, unit }
}

function canonicalSource({ reference, version, asOf }: NonNullable<ValuationState['close']>['source']) {
  return { reference, version, asOf }
}

export function compareForDryRun(before: ValuationState, after: ValuationState) {
  if (before.instrumentId !== after.instrumentId) throw new Error('Instrument mismatch')
  const previous = snapshot(before)
  const next = snapshot(after)
  const changes = (Object.keys(previous) as Field[])
    .filter(field => JSON.stringify(previous[field]) !== JSON.stringify(next[field]))
    .map(field => ({ field, before: previous[field] ?? null, after: next[field] ?? null }))
  return { mode: 'dry-run' as const, instrumentId: before.instrumentId, changes }
}
