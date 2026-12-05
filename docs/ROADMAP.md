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

| Work item | Current coverage | Remaining acceptance |
| --- | --- | --- |
| VAL-01 | Versioned input with per-assumption evidence links | Verify share denominator and corporate-action lineage against real sources |
| VAL-02 | Named scenarios, ceilings and one-year legacy model | Total-return IRR, research output sensitivities and price-only inverse with basis labels |
| VAL-03 | Same-basis hurdle comparisons and decision checks | Evidence review of alternative forecasts and return comparison at entry |
| VAL-04 | Input/result/build hashes and recomputation | Expand research audit schema and verification provenance |
| VAL-05 | Historical formula regression in authorized runtime | Independently reconstruct and run all rows through the versioned research contract |
| VAL-06 | Validate, evaluate, batch, verify | Quote-refresh CLI and Investment Department execution evidence |
| VAL-07 | Collection contract inspected | Data adapters, exchange calendars and quote conflict checks |
| VAL-08 | Read-only table access and local diff primitives | Live field-mapped dry-run and separately authorized test-page readback |
| VAL-09 | Local and CI software checks | Two-session parallel comparison and operating acceptance |

The total-return IRR, price-only inverse, sensitivity and downside outputs
are implemented. The Collection snapshot checker and calendar-aware quote
planner are available as CLI commands. Operational verification still
requires an independent quote feed, Investment Department session execution,
an approved Notion test-page write/readback, and two distinct sessions of
parallel comparison.
