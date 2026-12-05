import { Decimal } from 'decimal.js'

const D = Decimal.clone({ precision: 300, rounding: Decimal.ROUND_HALF_EVEN })
const Down = D.clone({ rounding: Decimal.ROUND_FLOOR })
const Up = D.clone({ rounding: Decimal.ROUND_CEIL })

function decimal(value: string, label: string): Decimal {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(value) || value.length > 256) {
    throw new RangeError(`Invalid decimal: ${label}`)
  }
  return new D(value)
}

function positive(value: string, label: string): Decimal {
  const result = decimal(value, label)
  if (!result.gt(0)) throw new RangeError(`Expected positive ${label}`)
  return result
}

function growthFactor(value: string, label: string): Decimal {
  const factor = decimal(value, label).plus(1)
  if (!factor.gt(0)) throw new RangeError(`Expected ${label} greater than -1`)
  return factor
}

function nonnegative(value: string, label: string): Decimal {
  const result = decimal(value, label)
  if (result.lt(0)) throw new RangeError(`Expected nonnegative ${label}`)
  return result
}

function taxRate(value: string, label: string): Decimal {
  const result = nonnegative(value, label)
  if (!result.lt(1)) throw new RangeError(`Expected ${label} below 1`)
  return result
}

function horizon(years: number): number {
  if (!Number.isSafeInteger(years) || years < 1) throw new RangeError('Invalid years')
  return years
}

function output(value: Decimal): string {
  if (!value.isFinite()) throw new RangeError('Non-finite calculation')
  if (Math.abs(value.e) > 200) throw new RangeError('Calculation exceeds decimal output range')
  return value.toFixed()
}

function positiveOutput(value: Decimal): string {
  if (!value.gt(0)) throw new RangeError('Calculation underflow')
  return output(value.toSignificantDigits(40, Decimal.ROUND_DOWN))
}

function terminal(metric: string, growth: string, multiple: string, years: number): Decimal {
  return new Down(positive(metric, 'metric per share'))
    .mul(new Down(growthFactor(growth, 'growth')).pow(horizon(years)))
    .mul(positive(multiple, 'exit multiple'))
}

function entryValue(end: Decimal, distributions: readonly string[], rate: string, years: number): Decimal {
  if (distributions.length !== horizon(years)) throw new RangeError('Expected one distribution per year')
  const discount = new Up(growthFactor(rate, 'required return'))
  let value = new Down(end).div(discount.pow(years))
  for (let year = 1; year <= years; year++) {
    const distribution = distributions[year - 1]
    if (distribution === undefined) throw new RangeError('Missing distribution')
    value = value.plus(new Down(nonnegative(distribution, 'distribution')).div(discount.pow(year)))
  }
  return value
}

export function terminalPrice(metric: string, growth: string, multiple: string, years: number): string {
  return positiveOutput(terminal(metric, growth, multiple, years))
}

export function entryPV(end: string, distributions: readonly string[], rate: string, years: number): string {
  return positiveOutput(entryValue(positive(end, 'terminal price'), distributions, rate, years))
}

export function priceCAGR(price: string, end: string, years: number): string {
  return output(positive(end, 'terminal price').div(positive(price, 'price'))
    .pow(new D(1).div(horizon(years))).minus(1))
}

/** Price-only inverse. Distributions and tax are outside this equation. */
export function impliedGrowth(price: string, metric: string, multiple: string, rate: string, years: number): string {
  const n = horizon(years)
  const impliedEnd = positive(price, 'price').mul(growthFactor(rate, 'required return').pow(n))
  const base = positive(metric, 'metric per share').mul(positive(multiple, 'exit multiple'))
  return output(impliedEnd.div(base).pow(new D(1).div(n)).minus(1))
}

export interface LegacyTerms {
  readonly terminalPrice: string
  readonly distribution: string
  readonly gainTax: string
  readonly distributionTax: string
  readonly cost: string
}

function legacyTerms(terms: LegacyTerms) {
  return {
    end: positive(terms.terminalPrice, 'terminal price'),
    distribution: nonnegative(terms.distribution, 'distribution')
      .mul(new D(1).minus(taxRate(terms.distributionTax, 'distribution tax'))),
    gainTax: taxRate(terms.gainTax, 'gain tax'),
    cost: nonnegative(terms.cost, 'cost'),
  }
}

export function legacyReturn(price: string, terms: LegacyTerms): string {
  const entry = positive(price, 'price')
  const { end, distribution, gainTax, cost } = legacyTerms(terms)
  const gain = end.minus(entry)
  const taxedGain = gain.gt(0) ? gain.mul(gainTax) : new D(0)
  return output(gain.minus(taxedGain).plus(distribution).div(entry).minus(cost))
}

export function legacyCapPositiveGain(terms: LegacyTerms, rate: string): string {
  const { end, gainTax, cost } = legacyTerms(terms)
  const requiredReturn = decimal(rate, 'required return')
  const exact = D.clone({ precision: 1200 })
  const exactAfterTax = new exact(1).minus(gainTax)
  const exactDistribution = new exact(terms.distribution).mul(new exact(1).minus(terms.distributionTax))
  const exactNumerator = exactAfterTax.mul(end).plus(exactDistribution)
  const exactDenominator = exactAfterTax.plus(requiredReturn).plus(cost)
  if (!exactDenominator.gt(0)) throw new RangeError('NO_SOLUTION: invalid legacy denominator')
  const cap = new Down(exactNumerator).div(exactDenominator)
  if (exactNumerator.gt(exactDenominator.mul(end))) throw new RangeError('NO_SOLUTION: legacy cap outside nonnegative gain interval')
  return positiveOutput(cap)
}

export function gapPct(entry: string | null, close: string): string | null {
  const market = positive(close, 'regular close')
  return entry === null ? null : output(positive(entry, 'entry').div(market).minus(1).mul(100))
}

export function roundEntryDown(cap: string, step: string): string {
  const increment = positive(step, 'rounding step')
  const value = positive(cap, 'entry cap')
  const exact = D.clone({ precision: 600 })
  return output(new exact(value).divToInt(increment).mul(increment))
}

export interface PerShareScenario {
  readonly metricPerShare: string
  readonly growth: string
  readonly exitMultiple: string
  readonly distributions: readonly string[]
}

export function priceScenario(scenario: PerShareScenario, rate: string, years: number) {
  const end = terminal(scenario.metricPerShare, scenario.growth, scenario.exitMultiple, years)
  return { terminalPrice: positiveOutput(end), cap: positiveOutput(entryValue(end, scenario.distributions, rate, years)) }
}

export function sensitivityGrid(
  scenario: PerShareScenario,
  growthRates: readonly string[],
  exitMultiples: readonly string[],
  rate: string,
  years: number,
) {
  return growthRates.flatMap(growth => exitMultiples.map(exitMultiple => ({
    growth, exitMultiple, ...priceScenario({ ...scenario, growth, exitMultiple }, rate, years),
  })))
}

/** IRR for one initial outflow and annual nonnegative inflows. */
export function totalReturnIRR(
  entry: string,
  end: string,
  distributions: readonly string[],
  years: number,
): string {
  horizon(years)
  if (years > 100 || distributions.length !== years) throw new RangeError('Invalid annual cash-flow schedule')
  const price = positive(entry, 'entry price')
  const terminal = positive(end, 'terminal price')
  const payments = Array.from(distributions, amount => nonnegative(amount, 'distribution'))

  // For a positive discount factor, this has the sign of price less PV.
  function residual(factor: Decimal): Decimal {
    let remainder = price
    for (const payment of payments) remainder = remainder.mul(factor).minus(payment)
    return remainder.minus(terminal)
  }

  let low = new D(0)
  let high = new D(1)
  let bound = residual(high)
  for (let attempt = 0; bound.lt(0) && attempt < 800; attempt++) {
    high = high.times(2)
    bound = residual(high)
  }
  if (bound.isZero()) return output(high.minus(1))
  if (bound.lt(0)) throw new RangeError('NO_SOLUTION: IRR outside supported range')
  for (let attempt = 0; attempt < 1500; attempt++) {
    const mid = low.plus(high).div(2)
    const difference = residual(mid)
    if (difference.isZero() || high.minus(low).lte(mid.times('1e-48'))) {
      return output(mid.minus(1).toSignificantDigits(40))
    }
    if (difference.lt(0)) low = mid
    else high = mid
  }
  throw new RangeError('NO_SOLUTION: IRR did not converge')
}

export function impliedMultiple(price: string, metric: string, growth: string, rate: string, years: number): string {
  const n = horizon(years)
  const projected = positive(metric, 'metric per share').mul(growthFactor(growth, 'growth').pow(n))
  const target = positive(price, 'price').mul(growthFactor(rate, 'required return').pow(n))
  return positiveOutput(target.div(projected))
}
