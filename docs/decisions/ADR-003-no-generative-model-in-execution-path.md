# ADR-003 · No generative model in SENTINEL's execution path

**Status:** Accepted · **Capability:** SENTINEL pre-trade control

## Context
Pre-trade decisions must be fast, repeatable and explainable to compliance and to the client. They are replayed in audits.

## Decision
SENTINEL uses deterministic rules with reason codes and templated explanations. A statistical model may later add a contextual score only after approved training data, documented evaluation, shadow testing and signed versioning, and never in place of hard limits.

## Options rejected
- **LLM-based risk scoring inline:** non-deterministic, slower than the 250 ms p95 target, hard to replay, and can't be guaranteed to respect hard limits.
- **LLM-written explanations at decision time:** adds latency and failure modes for little benefit; templates over reason codes are clear and testable.

## Consequences
Rule changes go through normal release control. AI is still useful around SENTINEL (e.g. summarising weekly overrides for compliance), outside the execution path.
