# Handoff

The public package includes calculation code, workflow validation and synthetic tests. Run `npm ci && npm test` to verify.

The single-scenario CLI reads a JSON file or stdin and emits a calculated ceiling as JSON. The next input-layer step is validating versioned evidence and aggregating named scenarios.

The research CLI now supports validate and evaluate. The single-scenario CLI
remains available. Evidence validity is structural and evaluation is limited
to the listed per-share models without external tax, cost or FX adjustments.
Alternative comparison, canonical hashing, batch, quote-refresh and verify
commands remain open.

The v0.2 operational slice adds required assumption evidence in schema version
2, same-basis hurdle comparisons, a legacy one-year calculation path,
structural decision checks and reproducible CLI input/result hashes. Batch
returns a nonzero exit code for partial or invalid results. A possible
investment action reported by the CLI is a checked input, not an execution
authorization. Private runtime validation and operational handoff remain
separate acceptance gates.

Operational acceptance uses a pinned checkout and local, access-restricted
JSON input and output. Run `npm ci`, `npm run build`, `evaluate` and
`verify` in the authorized Cloud session. Keep real input and result files
out of the repository and public CI. Run `collection-check` with latest and
status extracted from one commit and a separately read FRED observation.
Run `quote-refresh --dry-run` with a verified quote snapshot and a complete
calendar. The planner emits proposed changes and holds for review. See the
private acceptance record for live source and remaining permission checks.

The Collection timestamp check accepts upstream microsecond timestamps and compares them without losing precision.

## Offline deployment for the Investment Department

Release artifacts are published on [GitHub Releases](https://github.com/Gamez0/valuation-engine/releases).
The standalone `valuation.mjs` contains all third-party runtime dependencies.
It uses only Node.js built-ins at execution. Node.js 22.16.0 is the tested minimum
for this release. Git, npm, a checkout, network access and `node_modules` are
unnecessary in the execution directory.

Download the bundle and the synthetic input, expected result and expected verification
files. Confirm the checksum against the release's `SHA256SUMS` before moving
the files into an offline session.

```sh
sha256sum -c SHA256SUMS
node valuation.mjs validate --input synthetic-research.json
node valuation.mjs evaluate --input synthetic-research.json --output result.json
node valuation.mjs verify --input synthetic-research.json --result result.json
```

The synthetic case returns a base rounded ceiling of `"100"` and verification
status `VERIFIED`. The full expected JSON files include the build provenance
and hashes. Use the matching release to verify a result. See `manifest.json`
for the SHA-256, source commit, engine version and bundled dependency licenses.
`THIRD-PARTY-LICENSES.txt` contains the runtime license notices.

### Attachment-based ChatGPT handoff

Upload the release archive and ask the file-enabled execution environment to
extract it in its private working directory. Ask it to run `node --version`
and `python chatgpt-offline-example.py .`, reporting only the executable
version, verification status and hashes. The Python wrapper launches the
bundled CLI with local files and compares both JSON results to the supplied
expectations. If the sandbox offers Node but not Python, use the direct Node
commands above. A session without an executable Node runtime or without
attachment access cannot run this artifact.

The attachment-shaped transfer and Python-to-Node invocation are covered by the
offline acceptance test. A separate Investment Department ChatGPT session
still needs to run the uploaded files and return the verification result.
Keep operating research files and credentials outside the public release.

### Building and testing

Use a clean Git checkout for release provenance. Run `npm ci` and
`npm run build:bundle` to produce `release/`. The build pins the runtime
metadata and generates synthetic golden JSON, dependency notices and checksums.
The CI job exercises all six commands in a Node.js 22.16.0 container with its
network disabled. A distinct tag such as `v0.3.0-offline.1` triggers the offline release
workflow, which tests and publishes artifacts for the tagged commit.
