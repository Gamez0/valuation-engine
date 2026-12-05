import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { sourceBuildInfo } from '../bin/build-info.mjs'

const output = 'release'
const bundle = 'valuation.mjs'
const release = sourceBuildInfo()
if (!release.codeCommit) throw new Error('Build from a Git checkout to record the source commit')

mkdirSync(output, { recursive: true })
const result = await build({
  entryPoints: ['bin/valuation.mjs'],
  outfile: join(output, bundle),
  platform: 'node',
  format: 'esm',
  target: 'node22.16',
  bundle: true,
  minifySyntax: true,
  legalComments: 'eof',
  metafile: true,
  define: { __VALUATION_RELEASE__: JSON.stringify(release) },
})
const imports = Object.values(result.metafile.outputs).flatMap(file => file.imports)
if (imports.some(entry => !entry.external || !entry.path.startsWith('node:'))) {
  throw new Error('Build produced a non-Node runtime import')
}

const packages = new Set()
for (const file of Object.keys(result.metafile.inputs)) {
  const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)
  if (match) packages.add(match[1])
}
const writeJson = (file, payload) => writeFileSync(join(output, file), JSON.stringify(payload, null, 2) + '\n')
const dependencies = [...packages].sort().map(name => {
  const folder = join('node_modules', name)
  const { version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const licenseText = readFileSync(join(folder, name === 'decimal.js' ? 'LICENCE.md' : 'LICENSE'), 'utf8')
  return { name, version, license, licenseText }
})
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
writeFileSync(join(output, 'THIRD-PARTY-LICENSES.txt'), dependencies.map(dep =>
  [`${dep.name} ${dep.version} — ${dep.license}`, dep.licenseText.trim()].join('\n\n')).join('\n\n--------\n\n') + '\n')

copyFileSync('examples/synthetic-research.json', join(output, 'synthetic-research.json'))
copyFileSync('examples/chatgpt-offline-example.py', join(output, 'chatgpt-offline-example.py'))
const run = (command, ...args) => execFileSync(process.execPath, [join(output, bundle), command, ...args], { encoding: 'utf8' })
const example = join(output, 'synthetic-research.json')
const expected = join(output, 'synthetic-expected.json')
writeFileSync(expected, run('evaluate', '--input', example))
writeFileSync(join(output, 'synthetic-verify-expected.json'), run('verify', '--input', example, '--result', expected))

const sha = file => createHash('sha256').update(readFileSync(join(output, file))).digest('hex')
writeJson('manifest.json', {
  ...release,
  artifact: bundle,
  sha256: sha(bundle),
  nodeTarget: 'Node.js 22.16.0',
  buildTool: { name: 'esbuild', version: lock.packages['node_modules/esbuild'].version, license: 'MIT', bundled: false },
  bundledDependencies: dependencies.map(({ name, version, license }) => ({ name, version, license })),
})
const checksummed = [bundle, 'manifest.json', 'THIRD-PARTY-LICENSES.txt', 'synthetic-research.json',
  'synthetic-expected.json', 'synthetic-verify-expected.json', 'chatgpt-offline-example.py']
writeFileSync(join(output, 'SHA256SUMS'), checksummed.map(file => `${sha(file)}  ${file}\n`).join(''))
