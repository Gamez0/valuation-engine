# Valuation Engine

A TypeScript package for per-share valuation, entry ceilings, and quote updates. The package provides pure calculation and comparison functions. Callers supply investment assumptions and adopted prices.

Requires Node.js 22.18 or newer.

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
