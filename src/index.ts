export interface Source {
  readonly reference: string
  readonly version: string
  readonly asOf: string
}

export interface PerSharePrice {
  readonly amount: number
  readonly currency: string
  readonly unit: 'per-share'
}

export interface SourcedPrice {
  readonly price: PerSharePrice
  readonly source: Source
}

export interface RegularClose extends SourcedPrice {
  readonly instrumentId: string
  readonly session: 'regular'
}

export interface ValuationInputs {
  readonly instrumentId: string
  readonly research: Source
}

export interface CeilingCalculation {
  readonly price: PerSharePrice
  readonly methodVersion: string
}

export interface CalculatedCeiling extends CeilingCalculation {
  readonly research: Source
}

export interface ValuationState {
  readonly instrumentId: string
  readonly calculatedCeiling?: CalculatedCeiling
  readonly adoptedPrice?: SourcedPrice
  readonly close?: RegularClose
  readonly gaps?: {
    readonly calculated?: number
    readonly adopted?: number
  }
}

function validateLabel(value: string, field: string): void {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing ${field}`)
}

function validateDate(value: string): void {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Expected a calendar date in YYYY-MM-DD format')
  }
  const date = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error('Invalid calendar date')
  }
}

function validateSource(source: Source): void {
  if (!source) throw new Error('Missing source')
  validateLabel(source.reference, 'source reference')
  validateLabel(source.version, 'source version')
  validateDate(source.asOf)
}

function validatePrice(price: PerSharePrice): void {
  if (!price || !Number.isFinite(price.amount) || price.amount <= 0) {
    throw new Error('Expected a finite positive price')
  }
  if (typeof price.currency !== 'string' || !/^[A-Z]{3}$/.test(price.currency)) {
    throw new Error('Expected a three-letter currency code')
  }
  if (price.unit !== 'per-share') throw new Error('Expected a per-share price')
}

/** Positive when the reference price exceeds the close. Returned as a ratio. */
export function gapAgainstClose(reference: PerSharePrice, close: PerSharePrice): number {
  validatePrice(reference)
  validatePrice(close)
  if (reference.currency !== close.currency) throw new Error('Currency mismatch')
  const gap = (reference.amount - close.amount) / close.amount
  if (!Number.isFinite(gap)) throw new Error('Non-finite price gap')
  return gap
}

function withGaps(state: ValuationState): ValuationState {
  const { gaps: _previousGaps, ...base } = state
  const ceiling = state.calculatedCeiling?.price
  const adoptedPrice = state.adoptedPrice?.price
  if (ceiling) validatePrice(ceiling)
  if (adoptedPrice) validatePrice(adoptedPrice)
  if (ceiling && adoptedPrice && ceiling.currency !== adoptedPrice.currency) {
    throw new Error('Currency mismatch')
  }
  if (!state.close) return base
  const calculated = state.calculatedCeiling &&
    gapAgainstClose(state.calculatedCeiling.price, state.close.price)
  const adopted = state.adoptedPrice &&
    gapAgainstClose(state.adoptedPrice.price, state.close.price)
  return {
    ...base,
    gaps: {
      ...(calculated === undefined ? {} : { calculated }),
      ...(adopted === undefined ? {} : { adopted }),
    },
  }
}

/** The caller obtains the latest close from an exchange-calendar-aware source. */
export function refreshQuote(
  state: ValuationState,
  close: RegularClose,
  latestCompletedSession: string,
): ValuationState {
  validateLabel(state.instrumentId, 'instrument ID')
  validatePrice(close.price)
  validateSource(close.source)
  if (close.instrumentId !== state.instrumentId) throw new Error('Instrument mismatch')
  if (close.session !== 'regular') throw new Error('Expected a regular-session close')
  validateDate(latestCompletedSession)
  if (close.source.asOf !== latestCompletedSession) {
    throw new Error('Close does not match the latest completed session')
  }
  if (state.close && close.source.asOf < state.close.source.asOf) {
    throw new Error('Stale close')
  }
  return withGaps({ ...state, close })
}

/** Calculation is injected so an unapproved methodology cannot become a default. */
export function refreshValuation<T extends ValuationInputs>(
  state: ValuationState,
  input: T,
  calculate: (input: T) => CeilingCalculation,
): ValuationState {
  validateLabel(state.instrumentId, 'instrument ID')
  if (input.instrumentId !== state.instrumentId) throw new Error('Instrument mismatch')
  validateSource(input.research)
  if (state.calculatedCeiling && input.research.asOf < state.calculatedCeiling.research.asOf) {
    throw new Error('Stale research')
  }
  const result = calculate(input)
  if (!result) throw new Error('Missing calculation result')
  validatePrice(result.price)
  validateLabel(result.methodVersion, 'method version')
  return withGaps({
    ...state,
    calculatedCeiling: { ...result, research: input.research },
  })
}

export {
  entryPV, gapPct, impliedGrowth, impliedMultiple, legacyCapPositiveGain, legacyReturn, priceCAGR,
  priceScenario, roundEntryDown, sensitivityGrid, terminalPrice, totalReturnIRR,
} from './core/valuation.js'
export type { LegacyTerms, PerShareScenario } from './core/valuation.js'

export { evaluateResearch, validateResearch } from './research.js'
export { checkCollectionSnapshot, planQuoteRefresh } from './market.js'
