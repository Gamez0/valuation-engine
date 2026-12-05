# Valuation Engine

A TypeScript package for per-share valuation, entry ceilings, and quote updates. The package provides pure calculation and comparison functions. Callers supply investment assumptions and adopted prices.

Requires Node.js 22.16 or newer.

```sh
npm ci
npm test
```

- [Specification](docs/SPEC.md)
- [Roadmap](docs/ROADMAP.md)
- [Handoff](docs/HANDOFF.md)
- [Test plan](docs/TEST_PLAN.md)

## Calculate a scenario

Build once with `npm run build`. Pass a JSON file to `node bin/value.mjs input.json` or pipe JSON to stdin. All monetary inputs use the same currency and per-share unit. Rates are decimal ratios. Include one distribution for each year, using `"0"` for a year with no distribution.

This synthetic example returns a calculated ceiling of `"120"`.

```sh
node bin/value.mjs <<'JSON'
{"currency":"USD","unit":"per-share","metricPerShare":"10","growth":"0.1","exitMultiple":"10","requiredReturn":"0.1","years":2,"distributions":["11","12.1"]}
JSON
```

## Validate and evaluate research JSON

After building, run `node bin/valuation.mjs validate --input research.json` or
`node bin/valuation.mjs evaluate --input research.json --output result.json`.
Omit the file options to use stdin and stdout. The versioned contract is defined
in [src/research.ts](src/research.ts) and the test contains a complete synthetic input.

Use research schema version 2 to require evidence IDs for growth, exit multiple
and required return. The runnable synthetic version 2 contract is exercised in
[research tests](tests/research.test.mjs). Use `batch` for a JSON array, and
`verify --input research.json --result result.json` to check a saved result
on the same engine revision.

For read-only market checks, use
`node bin/valuation.mjs collection-check --input collection.json` and
`node bin/valuation.mjs quote-refresh --input watchlist.json --quotes quotes.json --dry-run`.
The input shapes are defined in [src/market.ts](src/market.ts) and exercised by
[market tests](tests/market.test.mjs). Supply independently verified quotes
and an exchange schedule covering the run date. These commands work on local
JSON and emit review results to stdout or to the file passed via `--output`.

## Offline CLI

Use the single-file Node.js release and the synthetic example files from
[GitHub Releases](https://github.com/Gamez0/valuation-engine/releases).
The release runs on Node.js 22.16.0 with no package installation.
See [offline handoff](docs/HANDOFF.md#offline-deployment-for-the-investment-department).
