/** Shared text for the Home and Architecture pages, so the site and the docs say the same thing. */
export const REPO_URL = "https://github.com/D0naithani/wealth-ai-architecture";

export const TOOLS = [
  { to: "/advisor", n: "01", title: "Advisor Intelligence", area: "Distribution",
    problem: "Wholesalers cover hundreds of advisors with CRM, sales and marketing data spread across systems, and no shared view of who needs attention.",
    decision: "Enforce entitlements and data licensing inside the tools the agent calls, not in the prompt.", rejected: "Instructing the model to “only use permitted data”." },
  { to: "/sentinel", n: "02", title: "Sentinel Pre-Trade Surveillance", area: "Trading controls",
    problem: "Market abuse surveillance is mostly post-trade: alerts arrive after the abusive trade has executed, and most are closed with no concern.",
    decision: "Check insider and watch lists, wash trades, layering, marking the close and front-running at order entry; keep a smaller post-trade backstop that tunes the thresholds.", rejected: "Eliminating post-trade surveillance (UK MAR Art. 16(2)), and LLM scoring in the order path." },
  { to: "/risk", n: "03", title: "Client Risk & Case Management", area: "Financial crime",
    problem: "Client risk ratings and reviews live in spreadsheets and email, so escalations are slow and approvals hard to evidence.",
    decision: "Configure on the existing Salesforce platform with Flows and maker-checker approvals.", rejected: "A separately built case tool, and a standalone vendor product." },
  { to: "/content", n: "04", title: "Content Compliance Pre-Review", area: "Sales enablement",
    problem: "Compliance reviewers spend their time catching wrong numbers, missing disclosures and unlicensed ratings instead of judging the content.",
    decision: "Deterministic pre-screens before human approval; the model may draft, never approve.", rejected: "An LLM reviewer that approves content." },
  { to: "/reporting", n: "05", title: "Institutional Client Reporting", area: "Client service",
    problem: "Quarterly commentary is slow to write, and a single wrong figure in a client report damages trust.",
    decision: "Numbers are calculated; AI writes only narrative, and every claim is verified before release.", rejected: "Letting the model compute or restate performance figures." },
];

export const PRINCIPLES = [
  ["Reuse before build", "Salesforce, Snowflake, Microsoft 365 and Marketo are already paid for; new components fill gaps only."],
  ["AI where judgment helps, rules where certainty is required", "Drafting, summarising and ranking use AI; limits, approvals and numbers do not."],
  ["Controls in the tool layer", "Entitlements, licensing and audit are enforced where data is fetched, so no prompt can widen access."],
  ["Humans approve, systems evidence", "Every release, override and approval records who, why and which version."],
  ["Vendor-portable", "Models sit behind a gateway (Claude via Bedrock or the direct API); tools use MCP, so a provider can be swapped."],
];
