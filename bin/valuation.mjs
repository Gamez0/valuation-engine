#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { evaluateResearch, validateResearch } from '../dist/index.js'
import { canonicalResearch, hashPayload } from './reproducibility.mjs'

const repository = fileURLToPath(new URL('../', import.meta.url))
const codeCommit = (() => {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return /^[0-9a-f]{40}$/.test(commit) ? commit : null
  } catch {
    return null
  }
})()
const codeHash = hashPayload(Object.fromEntries([
  'package-lock.json', 'bin/reproducibility.mjs', 'bin/valuation.mjs',
  'dist/index.js', 'dist/research.js', 'dist/core/valuation.js', 'dist/decision.js',
].map(file => [file, readFileSync(new URL('../' + file, import.meta.url), 'utf8')])))
const { version: engineVersion } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

function evaluate(input) {
  const validation = validateResearch(input)
  if (validation.status === 'INVALID') return validation
  const normalized = canonicalResearch(validation.input)
  try {
    const result = evaluateResearch(normalized)
    const payload = { ...result, engineVersion, codeCommit, codeHash, inputHash: hashPayload(normalized) }
    return { ...payload, resultHash: hashPayload(payload) }
  } catch {
    return { status: 'INVALID', issues: [{ code: 'CALCULATION_ERROR', fieldPath: [], message: 'Input exceeds the supported calculation range' }] }
  }
}

function execute(command, input, storedPath) {
  if (command === 'batch') {
    if (!Array.isArray(input) || input.length === 0 || input.length > 100) {
      return failure('INVALID_BATCH', 'Expected an array of 1 to 100 research inputs')
    }
    const results = input.map(evaluate)
    const counts = { calculated: 0, held: 0, invalid: 0 }
    for (const item of results) {
      if (item.status === 'CALCULATED') counts.calculated++
      else if (item.status === 'HOLD_REVIEW') counts.held++
      else counts.invalid++
    }
    const status = counts.invalid === results.length ? 'INVALID' : counts.invalid || counts.held ? 'PARTIAL' : 'CALCULATED'
    return { status, counts, results }
  }
  if (command === 'validate') {
    const validation = validateResearch(input)
    return validation.status === 'VALID'
      ? { status: validation.status, evidenceQuality: validation.quality }
      : validation
  }
  const result = evaluate(input)
  if (command === 'evaluate' || result.status === 'INVALID') return result
  const { resultHash, ...stored } = JSON.parse(readFileSync(storedPath, 'utf8'))
  return typeof resultHash === 'string' && resultHash === result.resultHash && resultHash === hashPayload(stored)
    ? { status: 'VERIFIED', inputHash: result.inputHash, resultHash }
    : failure('HASH_MISMATCH', 'Stored result does not match the research and engine version')
}

function failure(code, message) {
  return { status: 'INVALID', issues: [{ code, fieldPath: [], message }] }
}

try {
  const [command, ...args] = process.argv.slice(2)
  if (!['validate', 'evaluate', 'batch', 'verify'].includes(command)) {
    throw new Error('Usage: valuation.mjs validate|evaluate|batch|verify')
  }
  const { values } = parseArgs({
    args, options: { input: { type: 'string' }, output: { type: 'string' }, result: { type: 'string' } },
  })
  if (command === 'verify' && !values.result) throw new Error('verify requires --result')
  const input = JSON.parse(readFileSync(values.input ?? 0, 'utf8'))
  const result = execute(command, input, values.result)
  const json = JSON.stringify(result, null, 2) + '\n'
  if (values.output) {
    const target = resolve(values.output)
    const directory = mkdtempSync(join(dirname(target), '.valuation-'))
    try {
      const temporary = join(directory, 'result.json')
      writeFileSync(temporary, json, { mode: 0o600 })
      renameSync(temporary, target)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }
  else process.stdout.write(json)
  if (result.status === 'INVALID' || result.status === 'PARTIAL') process.exitCode = 1
} catch (error) {
  process.stdout.write(JSON.stringify(failure('EXECUTION_ERROR', error instanceof SyntaxError ? 'Invalid JSON' : 'Unable to run valuation command')) + '\n')
  process.exitCode = 1
}
