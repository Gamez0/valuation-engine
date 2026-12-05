import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hashPayload } from './reproducibility.mjs'

export function sourceBuildInfo() {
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
    'package-lock.json', 'bin/reproducibility.mjs', 'bin/valuation.mjs', 'bin/build-info.mjs',
    'dist/index.js', 'dist/research.js', 'dist/core/valuation.js', 'dist/decision.js', 'dist/market.js',
  ].map(file => [file, readFileSync(new URL('../' + file, import.meta.url), 'utf8')])))
  const { version: engineVersion } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  return { engineVersion, codeCommit, codeHash }
}
