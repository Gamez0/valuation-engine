#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { evaluateResearch, validateResearch } from '../dist/index.js'

try {
  const [command, ...args] = process.argv.slice(2)
  if (command !== 'validate' && command !== 'evaluate') throw new Error('Usage: valuation.mjs validate|evaluate [--input file] [--output file]')
  const { values } = parseArgs({ args, options: { input: { type: 'string' }, output: { type: 'string' } } })
  const research = JSON.parse(readFileSync(values.input ?? 0, 'utf8'))
  const validation = command === 'validate' ? validateResearch(research) : evaluateResearch(research)
  const result = validation.status === 'VALID'
    ? { status: validation.status, evidenceQuality: validation.quality }
    : validation
  const json = JSON.stringify(result, null, 2) + '\n'
  if (values.output) writeFileSync(values.output, json, { mode: 0o600 })
  else process.stdout.write(json)
  if (result.status === 'INVALID') process.exitCode = 1
} catch (error) {
  process.stdout.write(JSON.stringify({ status: 'INVALID', issues: [{ code: 'EXECUTION_ERROR', fieldPath: [], message: error instanceof SyntaxError ? 'Invalid JSON' : 'Unable to run valuation command' }] }) + '\n')
  process.exitCode = 1
}
