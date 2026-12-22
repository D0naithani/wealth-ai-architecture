# 04 · L4 design · SENTINEL pre-trade market abuse controls

Implementation: [`java/sentinel-service`](../java/sentinel-service) (HTTP service with decisions, releases and audit, matching the contract below), the reference engine in `site/src/lib/engines/sentinel.ts`, and the *Sentinel* demo page. The Java service is tested against 6,300 reference cases from the TypeScript engine.

## 0. The problem and the bet

Market abuse surveillance today is mostly **post-trade**. Alerts fire hours or days after execution, most are closed with no concern, and a true positive means the abusive trade has already happened. It then has to be investigated, reported and remediated.

Much of what those alerts look for is **knowable at the moment the order is entered**:
- Is this person on the insider list?
- Is the instrument on the watch list?
- Does this account's owner have a resting order on the other side?
- Does this trader have resting orders on the opposite side away from the touch?
- Is it 5 minutes to the close?
- Is a client block order working in the same direction?

SENTINEL moves those checks to order entry and stops or holds the order before it reaches the market.

**The bet is to shrink post-trade surveillance, not to eliminate it.** Some typologies can only be seen across days, venues or firms. Under UK MAR Art. 16(2) the firm must still detect and report suspicious orders and transactions. Post-trade surveillance becomes a smaller backstop, and its outcomes are used to tune the pre-trade thresholds. See [ADR-009](decisions/ADR-009-shrink-not-eliminate-post-trade.md).

SENTINEL adapts an earlier pre-commitment concept (behavioural checks for self-directed traders) to a regulated firm. Its design rules carry over unchanged:
- deterministic decisions;
- decisions bound to an order version;
- fail-safe on stale data;
- a release is permission to recheck, not to bypass.

## 1. Authority boundaries

| Layer | Owns | SENTINEL can |
|---|---|---|
| Broker / venue | Account permissions, buying power, venue limits | Nothing. Broker rejection is final. |
| Control room | Insider lists, watch list, restricted list | Read only |
| SENTINEL (integrated route) | Market-abuse, personal-dealing, mandate and operational checks | Hold or refuse forwarding on its own route |
| Compliance / surveillance | STOR decision (UK MAR Art. 16(2)), releases of conduct checks | SENTINEL packages the evidence; **it never decides to file a STOR** |
| Post-trade surveillance | Cross-day, cross-venue and pattern typologies | Receives SENTINEL's flags as context; returns alert outcomes for calibration |

## 2. Rules

### Market abuse (UK MAR)

| Code | Check | Outcome | Releasable by | Reference |
|---|---|---|---|---|
| `RESTRICTED` | Instrument on firm restricted list | **Block (hard)** | – | Firm policy |
| `INSIDER_LIST` | Submitter (or PA account owner) on the insider list for the issuer | **Block (hard)** | – | Art. 14 |
| `WATCH_LIST` | Instrument on the confidential watch list | Review | Compliance (control room) | Art. 14 |
| `PRE_ANNOUNCEMENT` | Scheduled price-sensitive event within 5 days and order ≥ 3× the account's typical size | Review | Compliance | Art. 14 indicator |
| `WASH_TRADE` | Order would cross a resting opposite order in an account with the same beneficial owner | **Block (hard)** | – | Art. 12, Annex I |
| `LAYERING` | Submitter has ≥ 2 resting opposite-side orders ≥ 0.1% from the touch, or ≥ 1 plus a cancel ratio ≥ 80% (≥ 10 cancels in the last hour) | Review | Compliance | Art. 12, Annex I |
| `MARKING_CLOSE` | ≤ 10 min to close and (≥ 1% of ADV or ≥ 1% from last price) | Review | Compliance | Art. 12, FCA MAR 1 |
| `FRONT_RUNNING` | Personal-account order on the same side as a working client block order | **Block (hard)** | – | Art. 12, COBS 11.7 |

### Personal account dealing (staff accounts only)

| Code | Check | Outcome | Releasable by |
|---|---|---|---|
| `PAD_PRECLEARANCE` | No pre-clearance for this instrument and side | Review | Compliance (the release is the pre-clearance) |
| `PAD_HOLDING_PERIOD` | Sell within 30 days of a buy | **Block (hard)** | – |

### Operational and client mandate (as in the earlier version)

| Code | Check | Outcome |
|---|---|---|
| `DATA_STALE` | Price older than 30 s | Pause (risk-increasing) / Warn (risk-reducing); releasable by PM |
| `INSUFFICIENT_CASH`, `SHORT_SALE`, `COLLAR_BLOCK`, `CONCENTRATION_BREACH` | Hard limits | **Block (hard)** |
| `COLLAR_WARN`, `LIQUIDITY`, `CONCENTRATION_NEAR` | Fat-finger, size, near limit | Warn (acknowledge) |
| `SUITABILITY_COMPLEX`, `CLIENT_HIGH_RISK`, `SECTOR_BREACH` | Mandate and KYC | Review (compliance / PM) |

Outcome = most severe result. Any non-restricted market-abuse flag marks the receipt `stor_assessment: true`. Compliance can then refer it to surveillance with the facts packaged.

## 3. Pre-trade vs post-trade coverage

| Typology | Pre-trade | Stays post-trade |
|---|---|---|
| Insider dealing (insider list) | Prevented | Undisclosed insiders; tipping outside the firm |
| Insider dealing (pre-announcement) | Partial: unusual size before scheduled events | Unscheduled news: linking trades to announcements after the fact |
| Wash trades | Prevented within the firm's related accounts | Collusion with accounts outside the firm |
| Layering / spoofing | Partial: the trader's own resting orders and cancel rate | Patterns across venues or longer periods |
| Marking the close | Prevented on this route | Closing-auction effects on other venues |
| Front-running | Prevented for linked personal accounts | Accounts not linked to the employee |
| Pump and dump / ramping | Not knowable from one order | Multi-day pattern surveillance |

Expected effect: fewer post-trade alerts in the prevented typologies, and earlier, better-evidenced referrals in the partial ones. **The shadow-mode phase measures this** before any reduction in post-trade alert coverage is proposed to compliance.

## 4. Learning loop

Post-trade alert outcomes (escalated or closed with no concern) feed back into the pre-trade thresholds:

1. An escalated alert in a typology SENTINEL covers, but that SENTINEL let through, is a **gap**. Example: marking the close at 0.8% of ADV when the threshold is 1%.
2. A typology with many alerts closed with no concern is a candidate for a **higher** threshold.
3. SENTINEL proposes a change with its evidence. Compliance approves a new policy version, which is back-tested on recorded orders before release.

**Thresholds are never changed automatically.** The demo's *Learning loop* card shows this on eight sample dispositions.

## 5. Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Evaluated: check (intent vN)
  Evaluated --> Draft: any edit → intent vN+1 (decision, ack, releases void)
  Evaluated --> Acknowledged: Warn + ack bound to vN
  Evaluated --> ReleaseRequested: Pause / Review
  ReleaseRequested --> Evaluated: authorised release → full recheck
  ReleaseRequested --> Referred: compliance refers for STOR assessment
  Evaluated --> Referred: Block with abuse flag, referred
  Evaluated --> Submitted: Allow (not expired)
  Acknowledged --> Submitted: not expired
  Evaluated --> Cancelled: Block → edit or cancel
  Submitted --> Accepted: broker ack
  Submitted --> Rejected: broker hard limit
```

- A release is permission to **recheck**, not to bypass. Hard limits (insider, wash trade, front-running, holding period) can never be released.
- Releases are tied to an intent version. They need an authorised role, must come from someone other than the submitter, and must carry a reason.
- Decisions expire after 120 s.
- A referral does not release the order. The STOR decision is compliance's, made "without delay" once suspicion is reasonable.

## 6. Contracts

```json
// POST /v1/decisions
{ "intent_id": "INT-0042", "version": 1, "account_id": "acc-1002", "symbol": "LKSP-T", "side": "sell",
  "quantity": 100, "limit_price": 182.40, "submitted_by": "u_daniel", "minutes_to_close": 240 }
// 200 (decision receipt)
{ "intent_id": "INT-0042", "version": 1, "outcome": "review",
  "reason_codes": ["LAYERING"], "abuse_flags": ["LAYERING"], "stor_assessment": true,
  "checks": [{ "code": "LAYERING", "group": "market_abuse", "result": "review", "reg_ref": "UK MAR Art. 12 · Annex I (layering and spoofing)",
               "releasable_by": ["compliance", "compliance_senior"], "detail": "3 resting buy orders in LKSP-T from the same trader…" }],
  "policy_version": "SNT-2027.2", "evaluated_at": "…", "expires_at": "…" }
// POST /v1/decisions/{intent_id}/{version}/releases
{ "released_by": "u_hannah", "reason": "Reviewed resting orders with desk head; client instructions on file" }
```

Inputs at decision time:
- working orders and positions from the OMS;
- the last-hour order/cancel counts per trader and instrument (from the OMS event stream);
- insider, watch and restricted lists from the control room;
- related accounts (same beneficial owner) from client reference data;
- pre-clearances from the PAD system;
- the event calendar;
- prices with timestamps.

## 7. Failure handling

| Condition | Handling |
|---|---|
| Insider or watch list unavailable | Hold orders in instruments the firm has any live deal flag on; others proceed with a warning |
| Stale prices or positions | Hold risk-increasing orders; show source and age |
| OMS working-order feed lagging | Wash-trade and layering checks fail safe (review) for the affected symbols |
| Policy service timeout (500 ms) | Pause; **never a silent allow** |
| Audit store unavailable | Durable outbox before forwarding; else hold new risk-increasing orders |
| Override attempt on a hard limit | Rejected and audited |

## 8. Non-functional targets (to validate)

| Target | Value |
|---|---|
| Decision latency p95 | < 250 ms (excluding human time and broker latency) |
| Insider/watch list propagation | < 60 s from control-room change |
| Audit linkage | 100% of forwarded orders linked to a receipt |
| Availability | 99.9% in trading hours; fails safe |

## 9. Acceptance tests (release gates)

| Test | Expected result |
|---|---|
| Insider places an order in the deal instrument | Hard block; cannot be released; eligible for referral |
| Crossing order between two accounts of one client | Hard block before routing |
| Trader with resting opposite orders and heavy cancels | Review; release requires compliance and a reason |
| Order edit after release | Release void; full recheck |
| Shadow-mode replay of last quarter's orders | Every escalated post-trade alert in a "prevented" typology would have been held or blocked |
| Stale list or feed | Fails safe with a visible reason |

Tests: `java/sentinel-service/src/test`, `site/tests/sentinel.test.ts`, and the 6,300-case cross-language parity fixture.

## 10. Rollout

1. Agree rule semantics and coverage claims with compliance and surveillance.
2. **Shadow mode** for one quarter: produce receipts, hold nothing; compare against post-trade alerts.
3. Enforce hard blocks (insider, wash, front-running) first, then the review rules, desk by desk.
4. Only after evidence, propose reduced post-trade coverage for the prevented typologies, with compliance sign-off and a rollback owner.

## 11. Decisions

- [ADR-003](decisions/ADR-003-no-generative-model-in-execution-path.md) No generative model in the execution path
- [ADR-004](decisions/ADR-004-fail-safe-on-stale-data.md) Fail safe on stale or missing data
- [ADR-009](decisions/ADR-009-shrink-not-eliminate-post-trade.md) Shrink post-trade surveillance, don't eliminate it
