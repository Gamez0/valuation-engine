import { createHash } from 'node:crypto'
import { Decimal } from 'decimal.js'

const decimalFields = new Set([
  'value', 'range', 'shares', 'previousEntry', 'requiredReturn', 'roundingStep',
  'expectedReturn', 'metricPerShare', 'growth', 'exitMultiple', 'distributions',
  'gainTax', 'distributionTax', 'cost', 'proposedEntry', 'referencePrice', 'growthRates', 'exitMultiples',
])
const dateFields = new Set(['asOf', 'publishedAt', 'observedAt', 'retrievedAt', 'approvedAt'])
const orderedById = new Set(['evidence', 'alternatives'])
const unorderedLinks = new Set(['dependencies', 'evidenceIds'])

function canonical(value, field = '') {
  if (Array.isArray(value)) {
    const items = value.map(item => canonical(item, field))
    if (orderedById.has(field)) return items.sort((a, b) => compare(a.id, b.id))
    if (field === 'scenarios') return items.sort((a, b) => compare(a.name, b.name))
    if (unorderedLinks.has(field)) return items.sort(compare)
    return items
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key], key)]))
  }
  if (typeof value !== 'string') return value
  if (decimalFields.has(field)) return new Decimal(value).toFixed()
  if (dateFields.has(field)) return new Date(value).toISOString()
  return value
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

export function canonicalResearch(input) {
  return canonical(input)
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]))
  }
  return value
}

export function hashPayload(payload) {
  return createHash('sha256').update(JSON.stringify(sortKeys(payload))).digest('hex')
}
