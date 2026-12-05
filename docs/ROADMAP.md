# Roadmap

- [x] Separate quote refresh, valuation refresh and read-only state comparison.
- [x] Implement per-share valuation, discounting, rounding, sensitivities and inverse price growth.
- [x] Add synthetic regressions and a test workflow.
- [x] Add a JSON CLI for a single per-share scenario.
- [ ] Add versioned evidence schemas and scenario aggregation.
- [ ] Add exchange-calendar-aware adapters and verify external dry-run mappings.

Operational rollout first validates and evaluates versioned research JSON.
Complete evidence checks, comparable alternatives and explicit decisions next.
Then add canonical hashes, verification and batch I/O, private regression in
the authorized runtime, and read-only adapter checks. Production writeback
requires a separate acceptance step.
