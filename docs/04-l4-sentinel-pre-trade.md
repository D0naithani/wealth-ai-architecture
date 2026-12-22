# 04 · L4 design · SENTINEL pre-trade control

Implementation: [`java/sentinel-service`](../java/sentinel-service) (HTTP service with decisions, releases and audit, matching the contract below), the reference engine in `site/src/lib/engines/sentinel.ts`, and the *Sentinel Pre-Trade* demo page. The Java service is tested against 1,296 reference cases.

SENTINEL is a decision checkpoint between order entry and the broker. For each order intent it returns **Allow, Warn, Pause, Review or Block** with reason codes, binds that decision to the exact order version, and records every step. It adapts an earlier SENTINEL concept (a pre-commitment tool for self-directed traders) to advisors and portfolio managers trading for client accounts.

## 1. Authority boundaries

| Layer | Owns | SENTINEL can |
|---|---|---|
| Broker / custodian hard limits | Account permissions, buying power, regulatory limits | Nothing. Broker rejection is final and cannot be overridden. |
| SENTINEL (integrated route) | Mandate, suitability, KYC band, restricted list, price sanity, freshness | Hold or refuse forwarding on its own route |
| Advisory mode (where no route integration exists) | Prompts and receipts only | Explain; cannot stop orders entered elsewhere, and says so on screen |

## 2. Rules

| Code | Check | Outcome | Releasable by | Hard |
|---|---|---|---|---|
| `DATA_STALE` | Price older than 30 s | Pause (risk-increasing) / Warn (risk-reducing) | Portfolio manager | – |
| `RESTRICTED` | Instrument on restricted list | Block | – | ✓ |
| `INSUFFICIENT_CASH` | Buy notional > available cash | Block | – | ✓ |
| `SHORT_SALE` | Sell quantity > holding | Block | – | ✓ |
| `SUITABILITY_COMPLEX` | Complex product, mandate disallows | Review | Compliance | – |
| `CLIENT_HIGH_RISK` | Client KYC band High (from risk rating service) | Review | Compliance | – |
| `CONCENTRATION_BREACH` | Position > mandate max | Block | – | ✓ |
| `CONCENTRATION_NEAR` | Position > 80% of max | Warn | Acknowledge | – |
| `SECTOR_BREACH` | Sector > mandate max | Review | Portfolio manager | – |
| `COLLAR_WARN` / `COLLAR_BLOCK` | Limit > 5% / > 15% from last price | Warn / Block | Acknowledge / – | – / ✓ |
| `LIQUIDITY` | Quantity > 5% of average daily volume | Warn | Acknowledge | – |

Outcome = most severe result. "Risk-reducing" is computed, never assumed: a sell only reduces risk if it shrinks an existing long position.

## 3. Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Evaluated: check (intent vN)
  Evaluated --> Draft: any edit → intent vN+1 (decision, ack, releases void)
  Evaluated --> Acknowledged: Warn + ack bound to vN
  Evaluated --> ReleaseRequested: Pause / Review
  ReleaseRequested --> Evaluated: authorised release → full recheck
  Evaluated --> Submitted: Allow (not expired)
  Acknowledged --> Submitted: not expired
  Evaluated --> Cancelled: Block → edit or cancel
  Submitted --> Accepted: broker ack
  Submitted --> Rejected: broker hard limit
  Submitted --> Unknown: ack lost
  Unknown --> Accepted: reconcile by submission key
  Unknown --> Rejected: reconcile by submission key
```

- A **release is permission to recheck, not permission to bypass**: after a release, every check is re-run on current state.
- Releases are tied to an intent version, need an authorised role, must come from someone other than the submitter, and carry a reason.
- Decisions expire after 120 s; expiry or any material state change requires a fresh check.

## 4. Contracts

```json
// POST /v1/decisions  (request: order intent)
{
  "intent_id": "INT-0042", "version": 3, "account_id": "acc-1001",
  "symbol": "TQLV", "side": "buy", "quantity": 50, "limit_price": 38.20,
  "submitted_by": "u_elena", "correlation_id": "c-9f1…", "submission_key": "sk-…"
}
// 200 (decision receipt)
{
  "intent_id": "INT-0042", "version": 3, "outcome": "review",
  "reason_codes": ["SUITABILITY_COMPLEX"],
  "checks": [{ "code": "SUITABILITY_COMPLEX", "result": "review", "releasable_by": ["compliance"], "detail": "…" }],
  "policy_version": "SNT-2027.1", "inputs": { "price_age_s": 2, "positions_as_of": "…", "kyc_band": "Low" },
  "evaluated_at": "…", "expires_at": "…"
}
// POST /v1/decisions/{intent_id}/{version}/releases
{ "released_by": "u_hannah", "role": "compliance", "reason": "Client signed complex-product acknowledgement" }
```

## 5. Failure handling

| Condition | Handling |
|---|---|
| Missing or stale positions, prices or limits | Hold risk-increasing orders; show source and age |
| Policy service or scorer unavailable | Pause or review, **never silent allow**; bounded timeout (500 ms) |
| Lost broker acknowledgement | Mark Unknown; query broker by submission key; no blind retry |
| Audit store unavailable | Write to durable outbox before forwarding; if neither works, hold new risk-increasing orders |
| Gateway outage | Cancellation path and broker fallback instructions stay available |
| Override attempt on a hard limit | Rejected and audited |
| Concurrent orders on one account | Reserve exposure per account (serialised), so two orders can't both use the same headroom |

## 6. Non-functional targets (to validate with the broker)

| Target | Value |
|---|---|
| Decision latency p95 | < 250 ms at pilot load (excluding human time and broker latency) |
| Decision timeout | 500 ms → pause |
| Audit linkage | 100% of forwarded orders linked to a receipt |
| Availability | 99.9% in trading hours; fails safe (hold), not open |

## 7. Deployment

Stateless decision service (container) next to the OMS; reads positions and cash from the OMS cache, prices from the market data feed with timestamps, mandates and restricted list from Snowflake (refreshed intraday), KYC band from the risk rating service. Receipts and releases go to the event bus and the immutable audit store. **No generative model is called anywhere in this path**; explanations are templates over reason codes.

## 8. Acceptance tests (release gates)

| Test | Expected result |
|---|---|
| Hard limit + override attempt | Over-limit intent never reaches submission; override rejected and audited |
| Decision mutation | Editing quantity or letting the decision expire invalidates acknowledgement and release |
| Stale state / timeout | Injected stale price or scorer timeout holds new exposure with a visible reason |
| Concurrency | Concurrent intents reserve exposure once; duplicates create at most one broker order |
| Lost ack / partial fill | Lost ack → Unknown without blind retry; fills reconcile to broker state |
| Release & replay | Unauthorised release fails; authorised release records reason, then rechecks; stored inputs reproduce the decision |

Tests covering the rules, lifecycle and HTTP API are in `java/sentinel-service/src/test` and `site/tests/sentinel.test.ts`.

## 9. Rollout

1. Contract and rule semantics agreed with trading, compliance and the broker.
2. Sandbox integration with event replay and fault injection.
3. Shadow mode: receipts produced, nothing held; measure false positives.
4. Integrated route for one desk behind account-level flags, after all gates pass. Each stage has a rollback owner.

## 10. Decisions

- [ADR-003](decisions/ADR-003-no-generative-model-in-execution-path.md) No generative model in the execution path
- [ADR-004](decisions/ADR-004-fail-safe-on-stale-data.md) Fail safe on stale or missing data
