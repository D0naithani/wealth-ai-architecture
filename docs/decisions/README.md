# Decision records

Each record states the decision, the options rejected and why.

| ADR | Decision | Rejected |
|---|---|---|
| [001](ADR-001-entitlements-in-tool-layer.md) | Enforce entitlements and licensing in the tool layer | Prompt instructions; post-generation filtering |
| [002](ADR-002-governed-views-not-vector-copy.md) | Read structured facts from governed Snowflake views | Copying CRM and warehouse data into a vector store |
| [003](ADR-003-no-generative-model-in-execution-path.md) | No generative model in SENTINEL's execution path | LLM-based risk scoring inline |
| [004](ADR-004-fail-safe-on-stale-data.md) | Hold risk-increasing orders on stale or missing data | Allow with a warning |
| [005](ADR-005-risk-cases-on-salesforce.md) | Configure client risk rating and cases on Salesforce | Custom-built case tool; standalone vendor product |
| [006](ADR-006-model-via-bedrock-gateway.md) | Claude via AWS Bedrock behind a model gateway | Direct calls from each app; self-hosted open model |
| [007](ADR-007-ai-drafts-humans-approve.md) | Content pre-review is deterministic; AI never approves | LLM reviewer that approves marketing content |
| [008](ADR-008-numbers-calculated-not-generated.md) | Report figures are calculated and verified | Model writes figures from data it reads |
| [009](ADR-009-shrink-not-eliminate-post-trade.md) | Detect market abuse pre-trade; keep a smaller post-trade backstop | Eliminating post-trade surveillance |
