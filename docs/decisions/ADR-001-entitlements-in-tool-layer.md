# ADR-001 · Enforce entitlements and licensing in the tool layer

**Status:** Accepted · **Capability:** Advisor intelligence

## Context
Wholesalers may only see advisors in their territory, and some research and vendor ratings are licensed for internal use only. An AI assistant that can read CRM and warehouse data could breach both.

## Decision
The model has no direct data access. It calls narrow MCP tools; each tool binds the user's identity from the session token, applies territory and licence rules, and audits the call before returning records. Identity is never a tool argument.

## Options rejected
- **Prompt instructions** ("only use data the user may see"): not a control; fails under prompt injection or model error, and cannot be audited.
- **Filtering after generation:** the model has already seen the data; removal is unreliable once facts are blended into prose.

## Consequences
A small service to build and own; the same tools serve Claude, Copilot Studio and future agents, and the entitlement matrix becomes a testable artefact (126 checks, 0 leaks in the prototype harness).
