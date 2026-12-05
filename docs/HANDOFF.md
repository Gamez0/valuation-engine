# Handoff

The public package includes calculation code, workflow validation and synthetic tests. Run `npm ci && npm test` to verify.

The single-scenario CLI reads a JSON file or stdin and emits a calculated ceiling as JSON. The next input-layer step is validating versioned evidence and aggregating named scenarios.
