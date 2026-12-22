# ADR-005 · Configure client risk rating and case management on Salesforce

**Status:** Accepted · **Capability:** Client risk & cases

## Context
Ratings and reviews were tracked in spreadsheets and email. The firm already runs Salesforce FSC for client relationships, with roles, queues and audit in place.

## Decision
Model rating factors and weights as Salesforce records and custom metadata, compute bands with a Flow plus a small Apex service, and run reviews as Case record types with an approval process that enforces maker-checker.

## Options rejected
- **A separately built case tool:** duplicates identity, permissions, audit and UI that Salesforce already provides; another system for compliance to evidence.
- **A standalone vendor KYC/case product:** strong features, but a second client master to reconcile and licence costs for capabilities largely available on the existing platform.

## Consequences
Weights become versioned configuration with a release process; ratings are visible where advisors and compliance already work; the band can be published as an event to SENTINEL.
