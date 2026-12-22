# 02 · L2 target architecture

The design keeps people in the tools they already use, adds a **thin AI layer** that can only reach data through **permission-aware tools**, and puts every decision that must be certain into **deterministic services**. Live, interactive version: the *Architecture* page of the demo site.

## 1. Logical view

```mermaid
flowchart TB
  subgraph EXP[Experience · reuse & configure]
    direction LR
    SF[Salesforce FSC]
    TM[Teams · Copilot Studio]
    OMS[Order entry · OMS]
    MK[Adobe / Marketo]
    RW[Reporting workbench]
  end
  subgraph AI[AI & orchestration · build thin, buy model]
    direction LR
    OR[Agent orchestrator]
    MG[Model gateway<br/>Claude via Bedrock]
    MCP[MCP tool gateway<br/>entitlements · licensing · audit]
    EV[Evaluation & monitoring]
  end
  subgraph DEC[Decision services · deterministic]
    direction LR
    SN[SENTINEL pre-trade]
    RR[Risk rating & case flows]
    CP[Content pre-review]
    AT[Attribution + verifier]
  end
  subgraph DATA[Data & knowledge · reuse & govern]
    direction LR
    SW[Snowflake secure views]
    PF[Performance & pricing feeds]
    RL[Research library + index]
    LR2[Licensed-data registry]
  end
  EXP --> AI
  EXP --> DEC
  AI --> DATA
  DEC --> DATA
  AI -. drafts only .-> DEC
```

Cross-cutting: **Entra ID** (roles, territories), **immutable audit log**, **event bus** (orders, CRM changes, alerts), **Purview** (DLP, retention).

## 2. System responsibilities

| Component | Owns | Never does |
|---|---|---|
| Salesforce FSC | Relationships, territories, activities, cases, approvals | Hold warehouse copies of holdings or flows |
| Agent orchestrator | Prompt assembly, tool selection, retries, eval hooks | Read data directly; decide entitlements |
| Model gateway | Provider routing, region pinning, logging, spend caps | Store prompts beyond retention policy |
| MCP tool gateway | Identity binding, entitlement + licence checks, audit, rate limits | Accept identity from tool arguments |
| SENTINEL | Pre-trade market abuse, PAD and mandate decisions; release workflow; STOR referral packages | Call a generative model; override broker limits; decide to file a STOR |
| Risk rating & case flows | Ratings, review schedule, case lifecycle, maker-checker | Let a preparer approve their own case |
| Content pre-review | Mechanical compliance screens | Approve content |
| Attribution + verifier | Calculated effects; checking narrative claims | Let narrative change numbers |
| Snowflake | Governed facts via secure views per tool | Expose base tables to AI |

## 3. Data and knowledge model (logical)

```mermaid
erDiagram
  ADVISOR ||--o{ HOLDING : holds
  ADVISOR ||--o{ ENGAGEMENT_EVENT : generates
  ADVISOR }o--|| TERRITORY : "covered in"
  WHOLESALER }o--|| TERRITORY : covers
  FUND ||--o{ HOLDING : "held as"
  FUND ||--o{ PERFORMANCE : reports
  FUND ||--o{ THIRD_PARTY_RATING : "rated by vendor"
  THIRD_PARTY_RATING }o--|| LICENCE : "governed by"
  RESEARCH_DOC }o--o{ FUND : discusses
  CLIENT ||--o{ ACCOUNT : owns
  CLIENT ||--|| RISK_RATING : has
  CLIENT ||--o{ CASE : "subject of"
  ACCOUNT ||--o{ ORDER_INTENT : places
  ORDER_INTENT ||--o{ DECISION_RECEIPT : "evaluated by"
```

Knowledge assets carry two labels that tools enforce: **audience** (`advisor_use` / `internal_only`) and **licence** (`distribution_permitted` / `internal_only`).

## 4. Integration patterns

| Pattern | Used for | Why |
|---|---|---|
| MCP (tool calls) | AI → data and actions | One contract for Claude, Copilot Studio and future agents; policy enforced once |
| Synchronous API | OMS → SENTINEL; Marketo → pre-review | Decision needed before the user can proceed |
| Events | Orders, fills, CRM changes, monitoring alerts → case triggers, audit | Decouples producers; replayable for audit and testing |
| Batch / views | Performance & attribution inputs | Quarter-end data is batch by nature |

## 5. Controls

- **Identity:** Entra ID SSO; role and territory claims flow into the MCP session.
- **Least privilege:** each tool reads one secure view; no generic SQL tool.
- **Licensing:** the registry is checked at tool time and again in content pre-review.
- **Audit:** every tool call, decision receipt, release and approval is written to an append-only store.
- **Model risk:** prompts, model versions and evaluation results are versioned; a failing evaluation blocks release.
- **Human approval:** AI drafts; people send, release and approve.

## 6. Capability paths

| Capability | Path |
|---|---|
| Advisor intelligence | Salesforce/Teams → orchestrator → MCP (territory + licence) → Snowflake/research → Claude drafts from returned facts → wholesaler sends |
| SENTINEL | OMS intent + control-room lists + working orders → checks → allow/warn/pause/review/block → authorised release → recheck → broker; abuse flags → STOR referral → post-trade outcomes tune thresholds |
| Client risk & cases | Rating flow → triggers on events/dates → ops prepares → compliance approves |
| Content compliance | Marketo draft → pre-review rules → principal approval → archive |
| Client reporting | Attribution → Claude narrative → verifier → reviewer release |

L4 designs: [advisor intelligence](03-l4-advisor-intelligence.md) · [SENTINEL](04-l4-sentinel-pre-trade.md) · [client risk & cases](05-l4-client-risk-and-cases.md).
