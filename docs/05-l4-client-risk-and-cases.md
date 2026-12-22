# 05 · L4 design · Client risk rating & case management (Salesforce)

Executable specification: [`python/engines/risk_rating.py`](../python/engines/risk_rating.py) (scoring, triggers, maker-checker workflow, with parity tests), the reference engine used by the *Client Risk & Cases* demo page, and the configuration design below.

Client risk ratings and reviews move from spreadsheets and email into Salesforce Financial Services Cloud, where client relationships already live. Rating rules are configuration, cases open automatically, and every approval follows maker-checker rules with a full audit trail.

## 1. Data model

| Object | Type | Key fields |
|---|---|---|
| `Account` (Person / Business) | Standard (FSC) | Client type, country, advisor owner |
| `Client_Risk_Profile__c` | Custom, master-detail to Account | `Score__c`, `Band__c` (Low/Medium/High), `Floor_Applied__c`, `Model_Version__c`, `Last_Review_Date__c`, `Next_Review_Due__c` |
| `Risk_Factor__c` | Custom, child of profile | `Code__c` (GEO, PEP, OCC, SOW, PRD, ALR, ADM, ENT), `Value__c`, `Points__c`, `Source__c`, `Evidence_Link__c` |
| `Risk_Factor_Weight__mdt` | Custom metadata | Factor code, value, points; versioned and deployable |
| `Risk_Band_Rule__mdt` | Custom metadata | Thresholds, floors (e.g. PEP → High), review cycle months, SLA days |
| `Case` | Standard, record types EDD / Periodic Review / Alert Review | `Client__c`, `Band_At_Open__c`, `Preparer__c`, `Recommended_Outcome__c`, `Rationale__c` |
| `Monitoring_Alert__e` | Platform event | Alerts from the transaction-monitoring system |

## 2. Rating logic

- **Record-triggered Flow** on `Risk_Factor__c` create/update → invocable Apex `RiskScoringService.rate(profileIds)` sums points from `Risk_Factor_Weight__mdt`, applies band thresholds and floors from `Risk_Band_Rule__mdt`, stamps `Model_Version__c`.
- Weights live in metadata, so a change goes through the normal release process (sandbox → UAT sign-off by compliance → production) and every profile records which version rated it.
- Screening results (PEP, sanctions, adverse media) arrive from the screening vendor's API into `Risk_Factor__c` with evidence links.

| Band | Score | Review cycle | Case SLA |
|---|---|---|---|
| Low | < 25 | 36 months | 30 days |
| Medium | 25–49 | 24 months | 20 days |
| High | ≥ 50, or PEP floor | 12 months | 10 days |

## 3. Case triggers

| Trigger | Mechanism | Case |
|---|---|---|
| Band rises to High | Record-triggered Flow on profile | EDD |
| `Next_Review_Due__c` passed | Scheduled Flow (daily) | Periodic review |
| ≥ 2 alerts in 90 days | Platform-event-triggered Flow on `Monitoring_Alert__e` | Alert review |

Each trigger checks for an open case of the same type first, so duplicates are never created.

## 4. Workflow and maker-checker

```mermaid
stateDiagram-v2
  [*] --> Open: trigger
  Open --> InReview: operations / advisor picks up (becomes Preparer)
  InReview --> PendingApproval: submit with outcome + rationale (≥ 15 chars)
  PendingApproval --> InReview: approver returns with reason
  PendingApproval --> Closed: approver approves
  Closed --> [*]
```

| Rule | Enforcement in Salesforce |
|---|---|
| Only operations or the client's advisor prepare | Queue membership + validation rule on status change |
| Preparer cannot approve | Approval Process entry criteria + validation rule `Approver__c != Preparer__c` |
| High-risk cases need senior compliance | Approval step routed to the "Senior Compliance" queue when `Band_At_Open__c = 'High'` |
| Rationale required | Validation rules on submit and on return |
| SLA tracking | Entitlements & Milestones from band; breach actions notify the queue lead |

## 5. Integration with SENTINEL

The current band is published on change (Platform Event → event bus). SENTINEL reads it at decision time: a High band sends new risk-increasing trades to compliance review.

## 6. Audit and reporting

- Field History Tracking (Shield Field Audit Trail for 10-year retention) on profile, factors and case status.
- Case history captures each action, the user and the note.
- Dashboards: clients by band, reviews overdue, cases past SLA, approval turnaround, returns per preparer.

## 7. Delivery

| Phase | Content | Effort (indicative) |
|---|---|---|
| 1 | Objects, metadata, scoring Flow + Apex with tests, data migration from spreadsheets | 4–5 weeks |
| 2 | Case record types, triggers, approval process, queues, milestones | 3–4 weeks |
| 3 | Screening and monitoring integrations, dashboards, SENTINEL event | 3 weeks |

## 8. Decision

- [ADR-005](decisions/ADR-005-risk-cases-on-salesforce.md) Configure on Salesforce rather than build or buy
