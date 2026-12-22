# 07 · Risk register

| # | Risk | Area | Likelihood | Impact | Mitigation | Owner |
|---|---|---|---|---|---|---|
| R1 | AI output exposes data outside a user's coverage | Security / privacy | Low (after design) | High | Entitlements enforced in tools; identity bound to session; entitlement matrix in CI (0 leaks required) | Platform |
| R2 | Licensed vendor data sent to an unlicensed audience | Licensed data | Medium | High | Registry checked by tools and content pre-review; outbound drafts scanned; vendor rights reviewed annually | Data governance |
| R3 | Model invents a figure in a client-facing draft | AI reliability | Medium | High | Figures come from tools; grounding check blocks drafts with unknown figures; humans send | AI engineering |
| R4 | Prompt injection via CRM notes or research text | Security | Medium | Medium | Free text passed as delimited data; tools read-only; no tool can send or write without human confirmation | AI engineering |
| R5 | SENTINEL blocks good orders (false positives) | Operations | Medium | Medium | Shadow mode first; tune thresholds with trading; warnings rather than blocks below hard limits | Trading tech |
| R6 | SENTINEL fails open during an outage | Control | Low | High | Fail-safe hold; durable outbox; broker limits remain authoritative | Trading tech |
| R7 | Risk weights changed without approval | Model risk | Low | High | Weights in versioned metadata; deploy requires compliance sign-off; version stamped on each rating | Compliance |
| R8 | Firm IP (prompts, scoring, research) leaks to a provider | IP | Low | Medium | Bedrock with no training on inputs; region pinning; contractual terms; prompts stored in firm tenancy | Legal / platform |
| R9 | Model or provider change alters behaviour | Vendor / resilience | Medium | Medium | Model gateway abstraction; golden-set evaluation gates every change; documented fallback provider | AI engineering |
| R10 | Run cost grows faster than value | Cost | Medium | Low | Gateway spend caps; per-capability cost dashboards; cache stable tool results | Platform |
| R11 | Users over-trust AI briefs | Adoption | Medium | Medium | Citations on every line; "draft" labels; training; sample review by sales management | Sales ops |
| R12 | Regulatory expectations on AI change | Regulatory | Medium | Medium | Model inventory entry per use case; documented purpose, data and controls; periodic review | Model risk |
| R13 | Pre-trade abuse checks treated as replacing post-trade surveillance | Regulatory | Medium | High | ADR-009: post-trade stays as backstop; coverage reduced only with shadow-mode evidence and compliance sign-off | Head of surveillance |
