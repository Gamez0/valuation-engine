#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { priceScenario } from '../dist/index.js'

try {
  const files = process.argv.slice(2)
  if (files.length > 1) throw new Error('Usage: node bin/value.mjs [input.json]')
  const input = JSON.parse(readFileSync(files[0] ?? 0, 'utf8'))
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Expected a JSON object')
  }
  const { currency, unit, requiredReturn, years, distributions } = input
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new Error('Expected a three-letter currency code')
  }
  if (unit !== 'per-share') throw new Error('Expected unit per-share')
  if (!Array.isArray(distributions)) throw new Error('Expected an array of annual distributions')

  const { terminalPrice, cap } = priceScenario(input, requiredReturn, years)
  process.stdout.write(JSON.stringify({ currency, unit, terminalPrice, calculatedCeiling: cap }) + '\n')
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n')
  process.exitCode = 1
}
