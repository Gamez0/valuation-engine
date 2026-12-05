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
