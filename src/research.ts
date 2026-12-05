import { Decimal } from 'decimal.js'
import { z } from 'zod'
import { checkDecision, decisionSchema } from './decision.js'
import { impliedGrowth, impliedMultiple, legacyCapPositiveGain, legacyReturn, priceCAGR, priceScenario, roundEntryDown, terminalPrice, totalReturnIRR } from './core/valuation.js'

const label = z.string().trim().min(1)
const currency = z.string().regex(/^[A-Z]{3}$/)
const timestamp = z.iso.datetime({ offset: true }).regex(/T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:?\d{2})$/)
const decimal = z.string().max(128).regex(/^-?\d+(?:\.\d+)?$/)
const positive = decimal.pipe(z.string().refine(value => new Decimal(value).gt(0), 'Expected a positive decimal'))
const nonnegative = decimal.pipe(z.string().refine(value => new Decimal(value).gte(0), 'Expected a nonnegative decimal'))
const rate = decimal.pipe(z.string().refine(value => new Decimal(value).gt(-1), 'Expected a rate greater than -1'))
const evidence = z.strictObject({
  id: label,
  sourceUrl: z.url({ protocol: /^https?$/ }),
  publishedAt: timestamp, observedAt: timestamp, retrievedAt: timestamp,
  period: label,
  value: decimal,
  unit: z.enum(['per-share', 'total', 'ratio', 'percent', 'shares', 'multiple']),
  currency: currency.optional(),
  kind: z.enum(['OBSERVED', 'DERIVED', 'ASSUMPTION']),
  quality: z.enum(['PASS', 'PARTIAL', 'FAIL']),
  formula: label.optional(),
  dependencies: z.array(label).max(100).default([]),
  rationale: label.optional(),
  range: z.tuple([decimal, decimal]).optional(),
  invalidation: label.optional(),
})
const scenarioNames = ['bear', 'base', 'bull'] as const
const scenario = z.strictObject({
  name: z.enum(scenarioNames),
  metricPerShare: positive, growth: rate, exitMultiple: positive,
  distributions: z.array(nonnegative).max(100),
  metricEvidenceId: label, growthEvidenceId: label.optional(), exitMultipleEvidenceId: label.optional(),
  evidenceIds: z.array(label).min(1).max(100),
})
const basis = z.strictObject({
  currency, horizonYears: z.int().min(1).max(100),
  returnType: z.enum(['PRICE', 'TOTAL']),
  taxModelId: label, costModelId: label, fxModelId: label,
})
const legacyTerms = z.strictObject({ gainTax: nonnegative, distributionTax: nonnegative, cost: nonnegative })
const inputSchema = z.strictObject({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  instrumentId: z.strictObject({ exchange: label, symbol: label, currency }),
  asOf: timestamp, researchId: label, inputVersion: label,
  modelId: z.enum(['EPS_PER', 'FCF_PER_SHARE', 'BPS_PB', 'ETF_PROXY']),
  modelVersion: z.literal('1'),
  basis,
  requiredReturn: rate, requiredReturnEvidenceId: label.optional(),
  legacy: legacyTerms.optional(),
  roundingStep: positive,
  referencePrice: positive.optional(),
  sensitivity: z.strictObject({ growthRates: z.array(rate).min(1).max(15), exitMultiples: z.array(positive).min(1).max(15) }).optional(),
  metricBasis: z.strictObject({ unit: z.literal('per-share'), period: label, shares: positive, splitBasis: label }),
  scenarios: z.array(scenario).length(3),
  evidence: z.array(evidence).min(1).max(500),
  alternatives: z.array(z.strictObject({
    id: label, asOf: timestamp, basis, legacy: legacyTerms.optional(),
    expectedReturn: decimal, evidenceIds: z.array(label).min(1).max(100),
  })).max(100),
  thesis: label, invalidation: z.array(label).min(1).max(100),
  previousEntry: positive.nullable(),
  decision: decisionSchema.optional(),
})

export interface ResearchIssue {
  code: string
  fieldPath: readonly PropertyKey[]
  message: string
}

type Input = z.infer<typeof inputSchema>

export function validateResearch(value: unknown) {
  const parsed = inputSchema.safeParse(value)
  if (!parsed.success) {
    return {
      status: 'INVALID' as const,
      issues: parsed.error.issues.map(({ path, message }): ResearchIssue => ({
        code: path[0] === 'modelId' || path[0] === 'modelVersion' ? 'UNSUPPORTED_MODEL'
          : path[0] === 'schemaVersion' ? 'UNSUPPORTED_SCHEMA' : 'INVALID_FIELD',
        fieldPath: path,
        message,
      })),
    }
  }
  const input = parsed.data
  const issues: ResearchIssue[] = []
  const issue = (code: string, fieldPath: PropertyKey[], message: string) => issues.push({ code, fieldPath, message })
  if (input.instrumentId.currency !== input.basis.currency) {
    issue('CURRENCY_MISMATCH', ['basis', 'currency'], 'Basis must match the instrument currency')
  }
  const evidenceIndex = new Map<string, number>()
  const asOf = Date.parse(input.asOf)
  for (const [index, record] of input.evidence.entries()) {
    const path = ['evidence', index]
    if (evidenceIndex.has(record.id)) issue('DUPLICATE_EVIDENCE', [...path, 'id'], 'Evidence ID is duplicated')
    evidenceIndex.set(record.id, index)
    for (const key of ['publishedAt', 'observedAt'] as const) {
      if (Date.parse(record[key]) > asOf) issue('FUTURE_EVIDENCE', [...path, key], 'Evidence is later than asOf')
      if (Date.parse(record[key]) > Date.parse(record.retrievedAt)) {
        issue('INVALID_CHRONOLOGY', [...path, 'retrievedAt'], 'Retrieved time precedes evidence')
      }
    }
    if (record.kind === 'DERIVED' && (!record.formula || record.dependencies.length === 0)) {
      issue('MISSING_DERIVATION', path, 'Derived evidence requires a formula and dependencies')
    }
    if (record.kind === 'ASSUMPTION' && (!record.rationale || !record.range || !record.invalidation)) {
      issue('MISSING_ASSUMPTION_BASIS', path, 'Assumptions require rationale, range and invalidation')
    }
    if (record.range && new Decimal(record.range[0]).gt(record.range[1])) {
      issue('INVALID_RANGE', [...path, 'range'], 'Range start exceeds the end')
    }
  }
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const checkLinks = (ids: readonly string[], path: PropertyKey[]) => {
    for (const [index, id] of ids.entries()) {
      if (!evidenceIndex.has(id)) issue('UNKNOWN_EVIDENCE', [...path, index], 'Evidence ID does not exist')
    }
  }
  function visit(id: string): void {
    const index = evidenceIndex.get(id)
    if (index === undefined || visited.has(id)) return
    if (visiting.has(id)) {
      issue('CYCLIC_EVIDENCE', ['evidence', index, 'dependencies'], 'Evidence dependency cycle')
      return
    }
    visiting.add(id)
    input.evidence[index]?.dependencies.forEach(visit)
    visiting.delete(id)
    visited.add(id)
  }
  for (const [index, record] of input.evidence.entries()) {
    checkLinks(record.dependencies, ['evidence', index, 'dependencies'])
    visit(record.id)
  }
  function checkAssumption(id: string | undefined, value: string, unit: 'ratio' | 'multiple', path: PropertyKey[]) {
    if (id === undefined) {
      if (input.schemaVersion === 2) issue('MISSING_ASSUMPTION_EVIDENCE', path, 'This assumption requires a linked record')
      return
    }
    const index = evidenceIndex.get(id)
    const record = index === undefined ? undefined : input.evidence[index]
    if (!record || record.kind !== 'ASSUMPTION' || record.unit !== unit || record.currency !== undefined ||
      !new Decimal(record.value).eq(value) || !record.range ||
      new Decimal(value).lt(record.range[0]) || new Decimal(value).gt(record.range[1])) {
      issue('ASSUMPTION_EVIDENCE_MISMATCH', path, 'Expected linked assumption with matching value, unit and range')
    }
  }
  checkAssumption(input.requiredReturnEvidenceId, input.requiredReturn, 'ratio', ['requiredReturnEvidenceId'])
  const names = new Set<string>()
  for (const [index, item] of input.scenarios.entries()) {
    const path = ['scenarios', index]
    if (names.has(item.name)) issue('DUPLICATE_SCENARIO', [...path, 'name'], 'Expected one bear, base and bull scenario')
    names.add(item.name)
    if (item.distributions.length !== input.basis.horizonYears) {
      issue('DISTRIBUTION_COUNT', [...path, 'distributions'], 'Expected one distribution per year')
    }
    if (input.basis.returnType === 'PRICE' && item.distributions.some(value => new Decimal(value).gt(0))) {
      issue('BASIS_MISMATCH', [...path, 'distributions'], 'Price basis excludes distributions')
    }
    checkLinks(item.evidenceIds, [...path, 'evidenceIds'])
    for (const [key, field, unit] of [
      ['growthEvidenceId', 'growth', 'ratio'], ['exitMultipleEvidenceId', 'exitMultiple', 'multiple'],
    ] as const) {
      checkAssumption(item[key], item[field], unit, [...path, key])
      if (item[key] && !item.evidenceIds.includes(item[key])) {
        issue('UNKNOWN_SCENARIO_EVIDENCE', [...path, key], 'Assumption must be listed in scenario evidence')
      }
    }
    const metricIndex = evidenceIndex.get(item.metricEvidenceId)
    const metric = metricIndex === undefined ? undefined : input.evidence[metricIndex]
    if (!metric || !item.evidenceIds.includes(item.metricEvidenceId) ||
      metric.unit !== 'per-share' || metric.currency !== input.instrumentId.currency ||
      metric.period !== input.metricBasis.period || !new Decimal(metric.value).eq(item.metricPerShare)) {
      issue('METRIC_EVIDENCE_MISMATCH', [...path, 'metricEvidenceId'], 'Metric needs matching per-share evidence, period and currency')
    }
  }
  const alternatives = new Set<string>()
  for (const [index, alternative] of input.alternatives.entries()) {
    checkLinks(alternative.evidenceIds, ['alternatives', index, 'evidenceIds'])
    if (alternatives.has(alternative.id)) issue('DUPLICATE_ALTERNATIVE', ['alternatives', index, 'id'], 'Alternative ID is duplicated')
    alternatives.add(alternative.id)
  }

  if (issues.length) return { status: 'INVALID' as const, issues }
  const quality = input.evidence.some(record => record.quality === 'FAIL') ? 'FAIL'
    : input.evidence.some(record => record.quality === 'PARTIAL') ? 'PARTIAL' : 'PASS'
  return { status: 'VALID' as const, quality, input }
}

export function evaluateResearch(value: unknown) {
  const validation = validateResearch(value)
  if (validation.status === 'INVALID') return validation
  const { input, quality } = validation
  if (quality === 'FAIL') return { status: 'HOLD_REVIEW' as const, evidenceQuality: quality, previousEntry: input.previousEntry }
  const { taxModelId, costModelId, fxModelId, returnType, horizonYears } = input.basis
  const unadjusted = !input.legacy && [taxModelId, costModelId, fxModelId].every(model => model === 'NONE')
  const legacy = input.legacy && new Decimal(input.legacy.gainTax).lt(1) &&
    new Decimal(input.legacy.distributionTax).lt(1) && horizonYears === 1 && returnType === 'TOTAL' &&
    taxModelId === 'LEGACY_1Y' && costModelId === 'LEGACY_1Y' && fxModelId === 'NONE'
  if (!unadjusted && !legacy) {
    const issues: ResearchIssue[] = [{ code: 'UNSUPPORTED_MODEL', fieldPath: ['basis'], message: 'Expected unadjusted cash flows or the one-year legacy total-return basis' }]
    return { status: 'INVALID' as const, issues }
  }
  const scenarios = [...input.scenarios]
    .sort((a, b) => scenarioNames.indexOf(a.name) - scenarioNames.indexOf(b.name))
    .map(item => evaluateScenario(item, input))
  const base = scenarios.find(item => item.name === 'base')
  const assumptionEvidenceComplete = Boolean(input.requiredReturnEvidenceId) &&
    input.scenarios.every(item => item.growthEvidenceId && item.exitMultipleEvidenceId)
  const bear = scenarios.find(item => item.name === 'bear')
  const bearDownside = bear && base?.roundedCap != null ? {
    basis: 'PRICE_ONLY' as const,
    cumulativeReturn: new (Decimal.clone({ precision: 40 }))(bear.terminalPrice).div(base.roundedCap).minus(1).toFixed(),
  } : null
  const baseInput = input.scenarios.find(item => item.name === 'base')!
  const sensitivity = input.sensitivity && input.sensitivity.growthRates.flatMap(growth =>
    input.sensitivity!.exitMultiples.map(exitMultiple => {
      const result = evaluateScenario({ ...baseInput, growth, exitMultiple }, input, false)
      return { growth, exitMultiple, status: result.status, rawCap: result.rawCap, roundedCap: result.roundedCap }
    }))
  const decision = input.decision && checkDecision(input.decision, {
    previousEntry: input.previousEntry, researchId: input.researchId, asOf: input.asOf,
    roundedCap: base?.roundedCap ?? null, usable: quality === 'PASS' && assumptionEvidenceComplete && base?.roundedCap != null,
  })
  return {
    status: base?.roundedCap == null ? 'HOLD_REVIEW' as const : 'CALCULATED' as const,
    schemaVersion: input.schemaVersion,
    researchId: input.researchId,
    inputVersion: input.inputVersion,
    modelId: input.modelId,
    modelVersion: input.modelVersion,
    instrumentId: input.instrumentId,
    asOf: input.asOf,
    evidenceQuality: quality,
    basis: input.basis,
    previousEntry: input.previousEntry,
    assumptionEvidenceComplete,
    ...(decision && { decision }),
    alternatives: compareAlternatives(input),
    bearDownside,
    ...(sensitivity && { sensitivity }),
    scenarios,
  }
}

function evaluateScenario(item: Input['scenarios'][number], input: Input, includeDiagnostics = true) {
  const end = terminalPrice(item.metricPerShare, item.growth, item.exitMultiple, input.basis.horizonYears)
  const legacy = input.legacy && { ...input.legacy, terminalPrice: end, distribution: item.distributions[0]! }
  let cap: string
  try {
    cap = legacy ? legacyCapPositiveGain(legacy, input.requiredReturn)
      : priceScenario(item, input.requiredReturn, input.basis.horizonYears).cap
  } catch (error) {
    if (!legacy || !(error instanceof RangeError) || !error.message.startsWith('NO_SOLUTION')) throw error
    return { name: item.name, status: 'NO_SOLUTION' as const, terminalPrice: end, rawCap: null,
      roundedCap: null, distributions: item.distributions, returnAtRoundedCap: null, reason: error.message }
  }
  const rounded = roundEntryDown(cap, input.roundingStep)
  const roundedCap = rounded === '0' ? null : rounded
  const returnAtRoundedCap = roundedCap === null || !includeDiagnostics ? null
    : legacy ? legacyReturn(roundedCap, legacy)
    : input.basis.returnType === 'PRICE' ? priceCAGR(roundedCap, end, input.basis.horizonYears)
    : totalReturnIRR(roundedCap, end, item.distributions, input.basis.horizonYears)
  const inverse = includeDiagnostics && input.referencePrice && !legacy && input.basis.returnType === 'PRICE'
    ? { basis: 'PRICE_ONLY' as const, referencePrice: input.referencePrice,
        growth: impliedGrowth(input.referencePrice, item.metricPerShare, item.exitMultiple, input.requiredReturn, input.basis.horizonYears),
        exitMultiple: impliedMultiple(input.referencePrice, item.metricPerShare, item.growth, input.requiredReturn, input.basis.horizonYears) }
    : null
  const returnBasis = legacy ? 'LEGACY_1Y_TOTAL_RETURN' as const
    : input.basis.returnType === 'PRICE' ? 'PRICE_CAGR' as const : 'TOTAL_RETURN_IRR' as const
  return { name: item.name, status: 'CALCULATED' as const, terminalPrice: end, rawCap: cap,
    roundedCap, distributions: item.distributions, returnAtRoundedCap, returnBasis, inverse }
}

function compareAlternatives(input: Input) {
  const D = Decimal.clone({ precision: 300 })
  return [...input.alternatives].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(alternative => {
    const reasons = Object.keys(input.basis).filter(key => {
      const field = key as keyof Input['basis']
      return input.basis[field] !== alternative.basis[field]
    })
    if (Date.parse(input.asOf) !== Date.parse(alternative.asOf)) reasons.push('asOf')
    if (input.legacy) {
      const terms = alternative.legacy
      for (const field of ['gainTax', 'distributionTax', 'cost'] as const) {
        if (!terms || !new D(input.legacy[field]).eq(terms[field])) reasons.push(`legacy.${field}`)
      }
    } else if (alternative.legacy) reasons.push('legacy')
    const context = { id: alternative.id, asOf: alternative.asOf, basis: alternative.basis,
      expectedReturn: alternative.expectedReturn, evidenceIds: alternative.evidenceIds }
    if (reasons.length) return { ...context, status: 'INCOMPARABLE' as const, reasons }
    return { ...context, status: 'COMPARABLE' as const,
      differenceToRequiredReturnPctPoints: new D(alternative.expectedReturn).minus(input.requiredReturn).mul(100).toFixed() }
  })
}
