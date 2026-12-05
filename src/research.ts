import { Decimal } from 'decimal.js'
import { z } from 'zod'
import { priceScenario, roundEntryDown } from './core/valuation.js'

const label = z.string().trim().min(1)
const currency = z.string().regex(/^[A-Z]{3}$/)
const timestamp = z.iso.datetime({ offset: true })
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
  unit: z.enum(['per-share', 'total', 'ratio', 'percent', 'shares']),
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
  metricEvidenceId: label,
  evidenceIds: z.array(label).min(1).max(100),
})
const basis = z.strictObject({
  currency, horizonYears: z.int().min(1).max(100),
  returnType: z.enum(['PRICE', 'TOTAL']),
  taxModelId: label, costModelId: label, fxModelId: label,
})
const inputSchema = z.strictObject({
  schemaVersion: z.literal(1),
  instrumentId: z.strictObject({ exchange: label, symbol: label, currency }),
  asOf: timestamp, researchId: label, inputVersion: label,
  modelId: z.enum(['EPS_PER', 'FCF_PER_SHARE', 'BPS_PB', 'ETF_PROXY']),
  modelVersion: z.literal('1'),
  basis,
  requiredReturn: rate,
  roundingStep: positive,
  metricBasis: z.strictObject({ unit: z.literal('per-share'), period: label, shares: positive, splitBasis: label }),
  scenarios: z.array(scenario).length(3),
  evidence: z.array(evidence).min(1).max(500),
  alternatives: z.array(z.strictObject({
    id: label, asOf: timestamp, basis, expectedReturn: decimal, evidenceIds: z.array(label).min(1).max(100),
  })).max(100),
  thesis: label, invalidation: z.array(label).min(1).max(100),
  previousEntry: positive.nullable(),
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
    const metricIndex = evidenceIndex.get(item.metricEvidenceId)
    const metric = metricIndex === undefined ? undefined : input.evidence[metricIndex]
    if (!metric || !item.evidenceIds.includes(item.metricEvidenceId) ||
      metric.unit !== 'per-share' || metric.currency !== input.instrumentId.currency ||
      metric.period !== input.metricBasis.period || !new Decimal(metric.value).eq(item.metricPerShare)) {
      issue('METRIC_EVIDENCE_MISMATCH', [...path, 'metricEvidenceId'], 'Metric needs matching per-share evidence, period and currency')
    }
  }
  input.alternatives.forEach((alternative, index) => checkLinks(alternative.evidenceIds, ['alternatives', index, 'evidenceIds']))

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
  // This slice applies only the cash flows supplied in the input, with no external adjustments.
  const { taxModelId, costModelId, fxModelId } = input.basis
  if ([taxModelId, costModelId, fxModelId].some(model => model !== 'NONE')) {
    const issues: ResearchIssue[] = [{ code: 'UNSUPPORTED_MODEL', fieldPath: ['basis'], message: 'Tax, cost and FX adjustments are not supported by these models' }]
    return { status: 'INVALID' as const, issues }
  }
  return {
    status: 'CALCULATED' as const,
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
    scenarios: [...input.scenarios].sort((a, b) => scenarioNames.indexOf(a.name) - scenarioNames.indexOf(b.name))
      .map(item => evaluateScenario(item, input)),
  }
}

function evaluateScenario(item: Input['scenarios'][number], input: Input) {
  const { terminalPrice, cap } = priceScenario(item, input.requiredReturn, input.basis.horizonYears)
  const rounded = roundEntryDown(cap, input.roundingStep)
  return { name: item.name, terminalPrice, rawCap: cap, roundedCap: rounded === '0' ? null : rounded, distributions: item.distributions }
}
