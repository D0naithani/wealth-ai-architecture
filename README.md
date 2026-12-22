# Wealth AI Architecture

AI and data architecture for an asset and wealth manager, from L2 blueprint to L4 designs, with working demos. Built around a fictional firm, Larkspur Investment Partners.

**Live demos:** https://d0naithani.github.io/wealth-ai-architecture/

## Capabilities

| | Capability | Key decision | Option rejected |
|---|---|---|---|
| 1 | Advisor intelligence (distribution) | Entitlements and data licensing enforced in the tools the agent calls | Telling the model what it may use |
| 2 | SENTINEL pre-trade market abuse controls | Detect insider dealing, wash trades, layering, marking the close and front-running at order entry; keep a smaller post-trade backstop | Eliminating post-trade surveillance; LLM scoring inline |
| 3 | Client risk rating & case management | Configure on Salesforce with maker-checker approvals | Custom-built case tool; standalone vendor product |
| 4 | Content compliance pre-review | Deterministic screens; humans approve | An LLM reviewer that approves |
| 5 | Institutional client reporting | Figures calculated; AI writes narrative; every claim verified | Model-generated figures |

## Documents

- [Current state & gap analysis](docs/01-current-state-and-gap-analysis.md)
- [L2 target architecture](docs/02-l2-target-architecture.md)
- L4 designs: [advisor intelligence](docs/03-l4-advisor-intelligence.md) · [SENTINEL](docs/04-l4-sentinel-pre-trade.md) · [client risk & cases](docs/05-l4-client-risk-and-cases.md)
- [Roadmap, resources & cost](docs/06-roadmap-and-cost.md) · [Risk register](docs/07-risk-register.md) · [Decision records](docs/decisions/)

## Code

- `site/`: demo website (React, TypeScript, Tailwind) running the reference decision engines in the browser
- `java/sentinel-service/`: SENTINEL as a Java HTTP service (market abuse and PAD checks, releases with recheck, audit), no dependencies; parity-tested against 6,300 TypeScript cases
- `python/`: MCP server for advisor intelligence, evaluation harness, and the risk-rating and client-reporting engines
- `data/`, `fixtures/`: shared demo data, and reference outputs that the Java and Python engines must match exactly

## Run locally

```bash
cd site && npm install && npm run dev                                  # demos at http://localhost:5173
cd site && npm test                                                    # TypeScript engine tests
cd java/sentinel-service && ./test.sh                                  # Java tests (JDK 17+); ./run.sh starts the API
cd python && pip install -e ".[test]" && pytest && python -m evals.run_evals
```
