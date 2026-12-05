# Specification

The calculation API accepts decimal strings for per-share metrics, multiples, growth and discount rates, dated annual distributions and prices. Callers select EPS, FCF or book value for each scenario. The API computes terminal price, discounted entry ceiling, price CAGR, price-only implied growth, sensitivity grids and price-step rounding. A separate legacy one-year model computes partial after-tax returns under caller-supplied parameters. The gain-interval ceiling rejects solutions outside its supported interval.

Quote refresh validates ticker identity, regular session, latest completed session date, price unit and currency. It changes the quote and derived gaps. Valuation refresh calls an injected model and preserves the adopted price. The dry-run API reports state differences without external writes.
