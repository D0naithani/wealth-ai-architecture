# ADR-002 · Read structured facts from governed Snowflake views

**Status:** Accepted · **Capability:** Advisor intelligence, client reporting

## Decision
Structured facts (holdings, flows, performance) are read live from per-tool secure views in Snowflake. Only unstructured research is indexed for retrieval, with audience labels carried into the index.

## Options rejected
- **Copying CRM and warehouse data into a vector store:** creates a second copy to secure, reconcile and delete; numbers go stale; row-level security would need re-implementing.
- **A generic SQL tool for the model:** too broad to entitle or audit meaningfully.

## Consequences
More tools to define, each simple and testable. Retrieval stays for text, where it adds value.
