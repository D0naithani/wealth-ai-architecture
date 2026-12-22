# 03 · L4 design · Advisor intelligence

Prototype: [`python/advisor_mcp`](../python/advisor_mcp) (MCP server, tests, evaluation harness) and the *Advisor Intelligence* demo page.

## 1. Outcome and scope

Wholesalers get a ranked list of advisors to contact this week, with a cited meeting brief and an editable follow-up draft. **In scope:** prioritisation, briefs, outbound drafts for human sending. **Out of scope (phase 1):** automatic sending, writing back to CRM without confirmation, client-level (end investor) data.

## 2. Components

| # | Component | Runtime | Responsibility |
|---|---|---|---|
| C1 | Salesforce panel (LWC) | Salesforce | Shows priority list and brief inside the wholesaler's existing advisor record |
| C2 | Copilot Studio agent | Microsoft 365 | Same capability in Teams; calls C4 through an MCP connector |
| C3 | Orchestrator | AWS ECS Fargate (private subnets) | Builds prompts, calls tools, calls model, runs output checks |
| C4 | MCP tool gateway | AWS ECS Fargate | Binds identity, enforces entitlements and licences, writes audit |
| C5 | Prioritisation job | Snowflake task (nightly + intraday) | Computes explained scores into `ADVISOR_PRIORITY` |
| C6 | Model gateway | AWS Bedrock (Claude), region-pinned | Drafting only; no tool access of its own |
| C7 | Output checks | In C3 | Grounding check (figures must appear in tool output), licence-term scan, disclosure insertion |
| C8 | Evaluation harness | CI (GitHub Actions / CodeBuild) | Entitlement matrix, licensing, grounding; blocks deploy on failure |

## 3. Request sequence

```mermaid
sequenceDiagram
  autonumber
  actor W as Wholesaler
  participant UI as Salesforce panel / Teams
  participant O as Orchestrator
  participant G as MCP tool gateway
  participant S as Snowflake secure views
  participant M as Claude (Bedrock)
  W->>UI: Open advisor "Rebecca Torres"
  UI->>O: brief(advisor_id) + user token
  O->>G: open session (token → user, role, territory)
  loop each tool
    O->>G: get_advisor_profile / get_holdings_and_flows / ...
    G->>G: entitlement + licence check, audit
    G->>S: parameterised query on secure view
    S-->>G: rows
    G-->>O: records with source tags (or permission_denied)
  end
  O->>M: draft brief + email from returned records only
  M-->>O: draft
  O->>O: grounding check, licence scan, add disclosures
  O-->>UI: brief (cited) + email draft + withheld items
  W->>UI: edit and send (human action, logged in CRM)
```

## 4. Tool contracts (MCP)

All tools are read-only. Identity is **not** a parameter: it is bound to the session from the verified token.

| Tool | Input | Output (abridged) | Policy |
|---|---|---|---|
| `list_my_advisors` | – | `[{id, name, firm, territory}]` | Territory filter |
| `get_advisor_profile` | `advisor_id` | `{name, firm, segment, interests, lastMeetingDaysAgo, notes, source}` | Deny if not covered; same error for missing and forbidden |
| `get_holdings_and_flows` | `advisor_id` | `{aum_with_firm_m, net_flows_90d_m, holdings[], source}` | Advisor-level aggregates only |
| `get_engagement` | `advisor_id` | `{email_opens_30d, webinar_attended, source}` | Summary metrics, no raw clickstream |
| `get_fund_performance` | `fund_ids[]` | `[{fund_id, return_1y, return_5y, benchmark_*, source}]` | Published data only |
| `search_research` | `topics[]`, `purpose` | `[{id, title, days_ago, internal_only, source}]` | `external_email` removes internal-only |
| `get_third_party_ratings` | `fund_ids[]`, `purpose` | `[{fund_id, rating, licence, source}]` | Vendor licence by purpose |

Example schema (as served):

```json
{
  "name": "search_research",
  "description": "Research matching topics. purpose='external_email' excludes internal-only documents.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "topics": { "type": "array", "items": { "type": "string" } },
      "purpose": { "type": "string", "enum": ["internal_brief", "external_email"] }
    },
    "required": ["topics", "purpose"]
  }
}
```

## 5. Data schemas (Snowflake)

```sql
-- One secure view per tool; the gateway's service role can read only these.
CREATE SECURE VIEW AI.V_ADVISOR_PROFILE AS
SELECT a.advisor_id, a.full_name, f.firm_name, a.segment, a.city, a.territory_code,
       a.interest_tags, DATEDIFF('day', act.last_meeting_date, CURRENT_DATE) AS days_since_meeting
FROM CRM.ADVISOR a
JOIN CRM.FIRM f USING (firm_id)
LEFT JOIN CRM.ADVISOR_LAST_ACTIVITY act USING (advisor_id);

CREATE SECURE VIEW AI.V_ADVISOR_FLOWS AS
SELECT advisor_id, SUM(aum_usd) / 1e6 AS aum_with_firm_m,
       SUM(IFF(trade_date >= DATEADD('day', -90, CURRENT_DATE), net_flow_usd, 0)) / 1e6 AS net_flows_90d_m,
       ARRAY_AGG(DISTINCT fund_id) AS holdings
FROM SALES.ADVISOR_POSITION_DAILY
WHERE as_of_date = (SELECT MAX(as_of_date) FROM SALES.ADVISOR_POSITION_DAILY)
GROUP BY advisor_id;

CREATE TABLE AI.ADVISOR_PRIORITY (
  advisor_id STRING, wholesaler_territory STRING, score NUMBER(5,0),
  signals VARIANT,            -- [{label, points}] so every score is explainable
  computed_at TIMESTAMP_NTZ, model_version STRING
);

CREATE TABLE GOV.LICENSED_DATA_REGISTRY (
  dataset STRING, vendor STRING, entity_id STRING,
  audience_permitted ARRAY,   -- e.g. ['internal'] or ['internal','advisor','retail']
  attribution_text STRING, valid_from DATE, valid_to DATE
);
```

Entitlements: the gateway resolves the user's territories from Salesforce (`UserTerritory2Association`) at session start and caches them for the session (TTL 15 min).

## 6. Prioritisation (explainable)

Score = sum of signal points, stored with labels. Initial weights (tuned with sales leadership in pilot):

| Signal | Points |
|---|---|
| Net outflow in 90 days | 30 + 2 per $1M (cap 20) |
| No meeting > 60 / > 120 days | 20 / 30 |
| Engaged (≥ 4 opens or webinar) | 15 |
| New research matching interests | 10 each (cap 20) |
| Product gap vs stated interests | 10 |
| Relationship ≥ $50M | 10 |

A statistical model may replace the weights later, behind the same table, only after back-testing against flows and with the signals still shown.

## 7. Prompting and output checks

- System prompt states purpose, audience and "use only provided records; cite `source`".
- Tool output is passed as data, with untrusted-content markers around free text (CRM notes, research titles) to limit prompt injection.
- **Grounding check:** every figure (%, $, M, bps, decimals) in a draft must appear in the tool output; otherwise the draft is regenerated once, then flagged.
- **Licence scan:** outbound drafts are checked against registry entries not permitted for the audience.
- Disclosures are appended by code, not by the model.

## 8. Deployment

| Item | Choice |
|---|---|
| Network | Orchestrator and gateway in private subnets; Snowflake via PrivateLink; Bedrock via VPC endpoint |
| Identity | Entra ID OIDC → gateway; Salesforce and Copilot Studio pass the user's token (on-behalf-of) |
| Secrets | AWS Secrets Manager; no keys in clients |
| Environments | dev / test (synthetic data) / prod; promotion requires evaluation pass |
| Data retention | Prompts and outputs 90 days in an encrypted bucket; audit 7 years |

## 9. Operations

| Monitor | Threshold | Action |
|---|---|---|
| Permission denials per user | Spike > 5× baseline | Alert security: possible probing |
| Grounding failures | > 2% of drafts / day | Page AI owner; switch to brief-only mode |
| Latency p95 (brief) | > 8 s | Scale gateway; check Snowflake warehouse |
| Model spend | > 80% of monthly cap | Alert; throttle non-interactive jobs |
| Evaluation drift (weekly golden set) | Any regression | Block prompt/model change |

## 10. Cost model (illustrative, to validate)

Monthly model cost ≈ briefs × (input tokens × input price + output tokens × output price). With 40 wholesalers × 15 briefs/day × 21 days ≈ 12,600 briefs, ~6k input and ~800 output tokens per brief, model spend is a small fraction of one wholesaler's cost at current list prices; the larger costs are build (≈ 10–12 engineer-weeks) and Snowflake compute for the nightly scoring job.

## 11. Decisions

- [ADR-001](decisions/ADR-001-entitlements-in-tool-layer.md) Entitlements in the tool layer, not the prompt
- [ADR-002](decisions/ADR-002-governed-views-not-vector-copy.md) Governed views, not a copied vector store
- [ADR-006](decisions/ADR-006-model-via-bedrock-gateway.md) Claude via Bedrock behind a gateway
