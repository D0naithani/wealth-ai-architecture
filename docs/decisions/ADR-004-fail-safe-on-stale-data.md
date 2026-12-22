# ADR-004 · Hold risk-increasing orders on stale or missing data

**Status:** Accepted · **Capability:** SENTINEL

## Decision
If required prices, positions or limits are missing or older than their freshness threshold, or the policy service times out, new risk-increasing orders are paused with a visible reason. Risk-reducing orders may proceed with acknowledgement, and a sell only counts as risk-reducing if it shrinks an existing position.

## Options rejected
- **Allow with a warning:** under time pressure warnings are clicked through, so the control would fail exactly when data is least reliable.
- **Block everything:** prevents clients reducing risk during an outage.

## Consequences
Occasional pauses during data incidents; mitigated by a portfolio-manager release (which triggers a full recheck) and freshness monitoring.
