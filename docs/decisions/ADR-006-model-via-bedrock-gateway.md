# ADR-006 · Claude via AWS Bedrock behind a model gateway

**Status:** Accepted · **Capability:** All AI use cases

## Decision
Applications call a model gateway, which routes to Claude on AWS Bedrock in approved regions, applies spend caps and logging, and can fall back to the direct Anthropic API or another provider.

## Options rejected
- **Each application calling a provider directly:** keys and policies scattered; no single place to cap cost or switch models.
- **Self-hosted open model:** operational burden and weaker drafting quality for client-facing text, without a data-control benefit over Bedrock with region pinning.

## Consequences
One more service to run; model changes become a configuration change gated by the evaluation suite.
