# Specification

The calculation API accepts decimal strings for per-share metrics, multiples, growth and discount rates, dated annual distributions and prices. Callers select EPS, FCF or book value for each scenario. The API computes terminal price, discounted entry ceiling, price CAGR, price-only implied growth, sensitivity grids and price-step rounding. A separate legacy one-year model computes partial after-tax returns under caller-supplied parameters. The gain-interval ceiling rejects solutions outside its supported interval.

Quote refresh validates ticker identity, regular session, latest completed session date, price unit and currency. It changes the quote and derived gaps. Valuation refresh calls an injected model and preserves the adopted price. The dry-run API reports state differences without external writes.

The versioned research API and CLI require schema version 1 and explicit bear,
base and bull inputs. Validation checks evidence references, timestamps,
dependency cycles, and metric unit, period, currency and value. This is
structural validation. Evaluation supports supplied cash flows plus terminal
value with tax, cost and FX model IDs set to NONE. Failed evidence yields a
review hold. Positive raw ceilings that round to zero have a null rounded
ceiling. The previous entry is carried as a separate field.

Version 2 requires a separate assumption link for each growth, exit multiple,
and required return, with matching unit, value and range. Version 1 continues
to accept older inputs and reports whether these links are complete. The
one-year legacy total-return basis uses explicit gain tax, distribution tax
and cost inputs with `LEGACY_1Y` tax and cost IDs and `NONE` FX. A base
scenario without a usable rounded cap holds for review. Comparable
alternatives have matching date, horizon, currency, return type, model IDs and
any legacy parameters. The returned spread is to the research hurdle in
percentage points. A decision is checked against the base rounded ceiling and
prior adopted entry, with no writeback.

The CLI hashes normalized accepted inputs and key-sorted results with SHA-256.
It records engine version, checkout commit when available, and a digest of
runtime files. Evidence and alternatives are ordered by ID, scenarios by name,
and dependency lists by ID. Cash flows remain chronological. Decimal and
timezone representations are normalized as input, while output hashes retain
the exact returned values. Timestamps support millisecond precision.

Multi-year unadjusted total return uses the unique IRR for one initial outflow
and annual nonnegative distributions plus terminal value. Price-only
research can include a reference price for implied growth and exit multiple.
Sensitivity rows are evaluated on the original basis with caller-supplied axes.
Bear downside measures cumulative terminal price return at the base rounded
entry. Output labels separate CAGR, total-return IRR, and legacy total return.

The market CLI validates a Collection Engine snapshot against separately
supplied official DGS10 observation date and value. Latest and status must
come from the same commit. Quote planning requires exchange-calendar coverage
through the local run date, completed regular sessions, currency match,
unadjusted closes and sufficient retrieval timing. Identical same-session
updates are no-ops. Conflicts or missing coverage produce holds. Plans include
only quote and gap fields.
