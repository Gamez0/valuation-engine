# Handoff

The public package includes calculation code, workflow validation and synthetic tests. Run `npm ci && npm test` to verify.

The single-scenario CLI reads a JSON file or stdin and emits a calculated ceiling as JSON. The next input-layer step is validating versioned evidence and aggregating named scenarios.

The research CLI now supports validate and evaluate. The single-scenario CLI
remains available. Evidence validity is structural and evaluation is limited
to the listed per-share models without external tax, cost or FX adjustments.
Alternative comparison, canonical hashing, batch, quote-refresh and verify
commands remain open.
