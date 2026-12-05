# Test plan

Run `npm test` for strict TypeScript compilation and synthetic tests. The suite covers per-share formulas, price-only reverse calculations, cap rounding boundaries, invalid input, currency and session checks, adoption preservation and read-only state comparisons.

Add targeted checks for evidence timestamps, complete scenario sets and repeatable CLI JSON outputs when those features are implemented.

The versioned CLI tests cover JSON evaluation, scenario ordering, previous
entry preservation, future and cyclic evidence, invalid decimals, unit
mismatch, failed evidence and a rounded ceiling below one price step.

The operational tests exercise matching assumption values and units, equivalent
timestamp and decimal representations, same-basis comparisons, legacy fee
mismatches, no-solution review holds, decision caps, mixed batch outcomes
and file tamper detection.
