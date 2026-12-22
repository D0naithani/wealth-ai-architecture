# 01 · Current state and gap analysis

**Client:** Larkspur Investment Partners (fictional) · **Engagement:** AI and data architecture for distribution, client service and controls · **Scope:** L2 blueprint, L4 designs for priority capabilities, phased roadmap

## 1. Business ambitions

| Ambition | Measure the sponsor cares about |
|---|---|
| Grow intermediary flows without adding wholesalers | Net flows per wholesaler; share of advisors contacted in 90 days |
| Retain at-risk relationships earlier | Outflows identified before redemption completes |
| Faster, safer marketing approvals | Days from draft to approval; rework rounds |
| Institutional reports out sooner with zero figure errors | Days after quarter-end; corrections issued |
| Evidence every control decision | Audit findings on trading suitability and client risk reviews |

## 2. Current capabilities (what already exists)

| Domain | Systems in place | Observation |
|---|---|---|
| CRM & distribution | Salesforce Financial Services Cloud; wholesalers log meetings | Activity data is good; flows and engagement live elsewhere, so wholesalers prepare from 3–4 screens |
| Data platform | Snowflake (sales, holdings, performance); Power BI dashboards | Reliable warehouse, but no governed access path for AI; row-level security exists only in Power BI |
| Marketing | Adobe / Marketo campaigns; review by email and PDF mark-up | Compliance reviewers spend most of their time on mechanical errors |
| Productivity | Microsoft 365, Teams; Copilot licences piloted | Copilot cannot see CRM or warehouse data; no approved way to add it |
| Trading (private wealth) | OMS with broker limits; suitability checked manually pre-trade | Checks are inconsistent and leave no structured evidence |
| Client risk (financial crime) | Ratings in spreadsheets; reviews tracked by email | Overdue reviews are discovered late; approvals hard to evidence |
| Institutional reporting | Performance system → Excel → Word | Commentary written by hand; numbers re-typed |
| AI | Individual teams experimenting with public chat tools | No model gateway, no evaluation, no policy on licensed data |

## 3. Gap analysis

| Capability needed | Gap | Severity | Closes with |
|---|---|---|---|
| One governed way for AI to read firm data | None exists; ad-hoc exports to chat tools | High | MCP tool gateway over Snowflake secure views (build) |
| Entitlements that follow the user into AI | Territory rules exist in Salesforce and Power BI only | High | Identity-bound tools; entitlements derived from Salesforce territory model (build) |
| Licensed-data control | Vendor rights tracked in contracts, not systems | High | Licensed-data registry consulted by tools and content checks (build, small) |
| Pre-trade suitability evidence | Manual, unstructured | High | SENTINEL decision service on the OMS route (build) |
| Market abuse detection | Post-trade alerts only; abuse found after execution | High | SENTINEL pre-trade abuse checks; post-trade kept as backstop (ADR-009) |
| Client risk rating & case workflow | Spreadsheets and email | High | Salesforce rating flow + case management with maker-checker (configure) |
| Marketing pre-review | Fully manual | Medium | Rules step inside existing Marketo approval (build rules, configure workflow) |
| Report commentary | Manual, re-typed figures | Medium | Attribution feed + drafting + claim verifier (reuse + build) |
| Model access | No approved provider | Medium | Claude via AWS Bedrock behind a gateway (buy) |
| AI evaluation & monitoring | None | Medium | Evaluation harness in CI + production monitors (build) |

## 4. Reuse, configure, buy or build

| Component | Decision | Why | Rejected alternative |
|---|---|---|---|
| CRM, case queues, approvals | **Configure** Salesforce FSC | Already licensed; users live there; native approval and audit | New case tool (duplicates identity, audit, UI) |
| Governed data | **Reuse** Snowflake | Source of truth exists; add secure views per tool | Copy data into a vector store (second copy to govern) |
| Assistant surface | **Configure** Copilot Studio in Teams + Salesforce panel | Meets users where they work | Bespoke chat web app |
| Foundation model | **Buy** Claude via Bedrock | Region pinning, no training on prompts, firm's AWS controls | Self-hosted open model (ops burden, weaker drafting quality) |
| Tool gateway & entitlements | **Build** (small MCP service) | Differentiating control; no product enforces this firm's territory + licence rules | Prompt-only instructions to the model |
| Pre-trade checks | **Build** SENTINEL | Firm-specific abuse, PAD and mandate rules using control-room data; broker limits remain authoritative | Rely on broker limits only (no suitability, no evidence) |
| Marketing pre-review | **Build** rules, **configure** Marketo step | Rules are firm-specific; workflow exists | LLM reviewer that approves |
| Attribution | **Reuse** performance system output; **build** verifier | Calculation already trusted | Model-computed performance |

## 5. Constraints and assumptions

- Data residency: client data must stay in the firm's AWS and Azure tenancies in approved regions.
- Licensed vendor data may not be shown to audiences the licence does not cover.
- Broker and OMS hard limits are authoritative; nothing built here may weaken them.
- All figures, volumes and costs in this case study are illustrative and would be validated in discovery.
