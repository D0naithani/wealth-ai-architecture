# ADR-009 · Move market abuse detection pre-trade; keep post-trade as a smaller backstop

**Status:** Accepted · **Capability:** SENTINEL

## Context
Most post-trade market abuse alerts are closed with no concern, and a true positive arrives after the abusive trade has executed. Many indicators (insider and watch lists, related-account crossing, the trader's own resting orders, time to close, working client blocks) are already known when the order is entered.

## Decision
SENTINEL checks these indicators at order entry. It hard-blocks:
- insider dealing on listed insiders;
- wash trades;
- front-running.

It holds for compliance:
- watch-list orders;
- unusual size before announcements;
- layering;
- marking the close.

Post-trade surveillance stays in place, scoped to the typologies that one order cannot reveal (multi-day ramping, cross-venue patterns, unlinked accounts). Its alert outcomes calibrate SENTINEL's thresholds through an approved policy-version process. Post-trade coverage for a typology is reduced only after shadow-mode evidence and compliance sign-off.

## Options rejected
- **Eliminate post-trade surveillance entirely.** Rejected for two reasons. First, UK MAR Art. 16(2) requires firms to detect and report suspicious orders *and transactions*, including patterns that only appear over time or across venues. Second, a pre-trade check sees one order at one moment, so removing the backstop would leave known typologies undetected.
- **Keep surveillance fully post-trade.** Abuse that is visible at entry would still execute, and analysts would keep clearing alerts for events that could have been stopped.
- **Put a generative model in the pre-trade path to "spot suspicious orders".** Rejected under [ADR-003](ADR-003-no-generative-model-in-execution-path.md): decisions must be deterministic, explainable to the FCA and replayable.

## Consequences
- Fewer post-trade alerts in prevented typologies, and earlier referrals with better evidence.
- New dependencies on real-time insider and watch lists, the working-order feed and related-account data. Each fails safe.
- Some legitimate orders are held near the close or before results. Shadow mode measures this cost before enforcement.
