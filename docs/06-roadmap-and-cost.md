# 06 · Roadmap, resources and cost

All durations, team sizes and costs are indicative planning figures for a fictional firm, to be validated in discovery.

## 1. Phases

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  axisFormat  %b
  section Foundations
  Model gateway, MCP gateway, audit, eval harness   :f1, 2027-02-01, 8w
  Snowflake secure views + licensed-data registry   :f2, 2027-02-01, 6w
  section Controls first
  Client risk rating & cases (Salesforce)           :c1, 2027-02-15, 10w
  SENTINEL shadow mode                               :c2, after f2, 6w
  SENTINEL integrated route (one desk)               :c3, after c2, 6w
  section Distribution & client service
  Advisor intelligence pilot (one region)            :d1, after f1, 8w
  Content pre-review in Marketo                      :d2, after f2, 6w
  Client reporting drafts + verifier                 :d3, after d1, 6w
  section Scale
  Advisor intelligence all regions + Teams           :s1, after d1, 6w
```

**Why controls come first:** the gateway, audit and entitlement layers are prerequisites for every AI use case, and the risk and SENTINEL work removes existing audit exposure, which builds trust for the AI pilots.

## 2. Dependencies

| Item | Depends on | Risk if late |
|---|---|---|
| Advisor intelligence | MCP gateway, secure views, territory sync from Salesforce | Pilot slips; no workaround that preserves entitlements |
| SENTINEL integrated route | OMS order-route integration, broker capability discovery | Stays in advisory mode |
| SENTINEL KYC check | Risk rating band published as an event | Falls back to manual flag |
| Content pre-review | Licensed-data registry populated | Licence rule runs in warn-only mode |
| Client reporting | Attribution feed from performance system | Verifier has nothing to check against |

## 3. Team

| Role | FTE | Phases |
|---|---|---|
| Solution architect | 0.5 | All |
| Platform engineers (AWS, gateway) | 2 | Foundations, scale |
| Data engineer (Snowflake) | 1 | Foundations, reporting |
| Salesforce developer + admin | 1.5 | Risk & cases, advisor panel |
| Trading systems engineer | 1 | SENTINEL |
| AI engineer (prompts, evals) | 1 | Distribution & client service |
| Business owners (sales, compliance, trading, client service) | 0.2 each | Acceptance |

## 4. Cost (illustrative)

| Item | Type | Note |
|---|---|---|
| Build team (≈ 7 FTE × 7 months) | One-off | Largest cost; partly offset by reuse of existing platforms |
| Model usage | Run, variable | Capped per month at the gateway; small relative to team cost at pilot volumes |
| AWS runtime (gateway, orchestrator, SENTINEL) | Run | Containers in existing accounts |
| Snowflake compute (scoring, views) | Run | Nightly + intraday jobs on an X-Small/Small warehouse |
| Salesforce | Existing | Configuration only; check FSC and Shield entitlements |
| Licensed data | Existing | Distribution rights may need renegotiation for ratings in outbound content |

## 5. Support model

| Component | Owner (run) | Support |
|---|---|---|
| MCP gateway & orchestrator | Platform engineering | 24×5 on-call in market hours |
| SENTINEL | Trading technology | Market-hours on-call; rollback owner named per release |
| Risk rating & cases | Salesforce CoE | Business hours; compliance owns weights |
| Prompts, evals, model choice | AI engineering with model risk | Weekly evaluation review |
