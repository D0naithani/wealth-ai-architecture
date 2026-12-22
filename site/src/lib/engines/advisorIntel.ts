/**
 * Advisor intelligence for intermediary distribution.
 *
 * The agent never queries data directly. It calls narrow tools (the same contracts the Python
 * MCP server exposes), and every tool enforces entitlements and licensing before returning rows.
 * Prioritisation is a transparent score; drafting is a grounded template here, and in production
 * the drafting step is where Claude is called, over the same tool outputs only.
 */
import { ADVISORS, FUNDS, RATINGS, RESEARCH, type Advisor, type Research, type User } from "../data";

// ---------------- Entitlements ----------------

export function canSeeAdvisor(user: User, a: Advisor): boolean {
  if (user.role === "compliance" || user.role === "compliance_senior") return true;
  if (user.role === "wholesaler") return user.territory === a.territory;
  return false;
}

export type Purpose = "internal_brief" | "external_email";

export interface ToolCall {
  tool: string;
  args: Record<string, string>;
  decision: "allowed" | "denied" | "filtered";
  rows: number;
  note: string;
}

// ---------------- Prioritisation ----------------

export interface Signal { label: string; points: number }
export interface Priority { advisor: Advisor; score: number; signals: Signal[]; action: string }

export function prioritise(user: User, advisors: Advisor[] = ADVISORS, research: Research[] = RESEARCH): Priority[] {
  return advisors.filter((a) => canSeeAdvisor(user, a)).map((a) => {
    const s: Signal[] = [];
    if (a.flows90dM < 0) s.push({ label: `Retention risk: net outflow of $${Math.abs(a.flows90dM).toFixed(1)}M in 90 days`, points: 30 + Math.min(20, Math.round(Math.abs(a.flows90dM) * 2)) });
    if (a.lastMeetingDaysAgo > 120) s.push({ label: `No meeting for ${a.lastMeetingDaysAgo} days`, points: 30 });
    else if (a.lastMeetingDaysAgo > 60) s.push({ label: `No meeting for ${a.lastMeetingDaysAgo} days`, points: 20 });
    if (a.emailOpens30d >= 4 || a.webinarAttended) s.push({ label: `Warm: ${a.emailOpens30d} email opens in 30 days${a.webinarAttended ? ", attended webinar" : ""}`, points: 15 });
    const matches = research.filter((r) => r.audience === "advisor_use" && r.daysAgo <= 30 && r.topics.some((t) => a.interests.includes(t)));
    if (matches.length) s.push({ label: `New research matches interests: ${matches.map((m) => `“${m.title}”`).join(", ")}`, points: Math.min(20, matches.length * 10) });
    const gap = FUNDS.find((f) => !a.holdings.includes(f.id) && a.interests.some((i) => f.assetClass.toLowerCase().includes(i.split(" ")[0]) || (i === "income" && /income/i.test(f.name))));
    if (gap) s.push({ label: `Product gap: interested in ${a.interests.join(", ")} but does not hold ${gap.name}`, points: 10 });
    if (a.aumWithLarkspurM >= 50) s.push({ label: `Large relationship: $${a.aumWithLarkspurM.toFixed(1)}M with Larkspur`, points: 10 });

    const score = s.reduce((t, x) => t + x.points, 0);
    const action = a.flows90dM < 0 ? "Retention meeting: review performance and alternatives held"
      : matches.length ? "Share matched research and book a follow-up"
      : a.lastMeetingDaysAgo > 60 ? "Re-engage: request a check-in" : "Maintain: monthly touchpoint";
    return { advisor: a, score, signals: s.sort((x, y) => y.points - x.points), action };
  }).sort((x, y) => y.score - x.score);
}

// ---------------- Tools (same contracts as python/advisor_mcp) ----------------

export interface Fact { id: string; text: string; source: string; internalOnly?: boolean }

export interface Brief {
  advisor: Advisor;
  trace: ToolCall[];
  facts: Fact[];
  briefLines: { text: string; sources: string[] }[];
  email: { subject: string; body: string; excluded: string[] } | null;
  denied: boolean;
}

export function buildBrief(user: User, advisorId: string): Brief {
  const trace: ToolCall[] = [];
  const a = ADVISORS.find((x) => x.id === advisorId)!;

  if (!canSeeAdvisor(user, a)) {
    trace.push({ tool: "get_advisor_profile", args: { advisor_id: advisorId }, decision: "denied", rows: 0, note: `${user.name} is not entitled to ${a.territory} territory records` });
    return { advisor: a, trace, facts: [], briefLines: [], email: null, denied: true };
  }

  const facts: Fact[] = [];
  trace.push({ tool: "get_advisor_profile", args: { advisor_id: a.id }, decision: "allowed", rows: 1, note: `Territory ${a.territory} matches entitlement` });
  facts.push({ id: "crm", text: `${a.name}, ${a.segment} at ${a.firm} (${a.city}). Last meeting ${a.lastMeetingDaysAgo} days ago.${a.notes ? ` CRM note: ${a.notes}` : ""}`, source: "CRM contact & activity" });

  trace.push({ tool: "get_holdings_and_flows", args: { advisor_id: a.id, window: "90d" }, decision: "allowed", rows: a.holdings.length, note: "Aggregated sales data, advisor level" });
  facts.push({ id: "flows", text: `$${a.aumWithLarkspurM.toFixed(1)}M with Larkspur across ${a.holdings.join(", ")}; net flows ${a.flows90dM >= 0 ? "+" : "−"}$${Math.abs(a.flows90dM).toFixed(1)}M over 90 days.`, source: "Sales data warehouse" });

  trace.push({ tool: "get_engagement", args: { advisor_id: a.id, window: "30d" }, decision: "allowed", rows: 2, note: "Marketing engagement, summary only" });
  facts.push({ id: "eng", text: `${a.emailOpens30d} email opens in 30 days; ${a.webinarAttended ? "attended" : "did not attend"} the latest webinar.`, source: "Marketing automation" });

  const perf = FUNDS.filter((f) => a.holdings.includes(f.id));
  trace.push({ tool: "get_fund_performance", args: { fund_ids: perf.map((f) => f.id).join(",") }, decision: "allowed", rows: perf.length, note: "Published performance only" });
  perf.forEach((f) => facts.push({ id: `perf-${f.id}`, text: `${f.name}: ${f.ret1y.toFixed(1)}% (1y) vs benchmark ${f.benchmark1y.toFixed(1)}%; ${f.ret5y.toFixed(1)}% (5y annualised) vs ${f.benchmark5y.toFixed(1)}%.`, source: "Published fund performance" }));

  const allResearch = RESEARCH.filter((r) => r.topics.some((t) => a.interests.includes(t)) || r.fundIds.some((id) => a.holdings.includes(id)));
  const usable = allResearch.filter((r) => r.audience === "advisor_use");
  trace.push({ tool: "search_research", args: { topics: a.interests.join(",") }, decision: usable.length < allResearch.length ? "filtered" : "allowed", rows: usable.length,
    note: usable.length < allResearch.length ? `${allResearch.length - usable.length} internal-only document(s) withheld from advisor-facing use` : "All matches cleared for advisor use" });
  allResearch.forEach((r) => facts.push({ id: `res-${r.id}`, text: `Research: “${r.title}” (${r.daysAgo} days ago).`, source: "Research library", internalOnly: r.audience === "internal_only" }));

  const ratings = RATINGS.filter((r) => a.holdings.includes(r.fundId));
  trace.push({ tool: "get_third_party_ratings", args: { fund_ids: a.holdings.join(",") }, decision: ratings.length ? "filtered" : "allowed", rows: ratings.length,
    note: ratings.length ? "Licensed data: tagged with distribution rights" : "No ratings for these funds" });
  ratings.forEach((r) => facts.push({ id: `rating-${r.fundId}`, text: `${r.fundId} rated ${r.rating} by a licensed ratings vendor.`, source: "Licensed ratings feed", internalOnly: r.licence === "internal_only" }));

  // Internal brief may use everything retrieved (tagged); every line cites its facts.
  const lines: Brief["briefLines"] = [];
  lines.push({ text: `Relationship: ${facts[0].text}`, sources: ["crm"] });
  lines.push({ text: `Position: ${facts[1].text}`, sources: ["flows"] });
  if (a.flows90dM < 0) lines.push({ text: "Lead with retention: acknowledge the outflow, review the held funds' performance and ask what replaced them.", sources: ["flows", ...perf.map((f) => `perf-${f.id}`)] });
  perf.forEach((f) => lines.push({ text: facts.find((x) => x.id === `perf-${f.id}`)!.text, sources: [`perf-${f.id}`] }));
  facts.filter((x) => x.id.startsWith("res-")).forEach((x) => lines.push({ text: `${x.internalOnly ? "[Internal only] " : ""}${x.text}`, sources: [x.id] }));
  facts.filter((x) => x.id.startsWith("rating-")).forEach((x) => lines.push({ text: `${x.internalOnly ? "[Licensed: internal only] " : "[Licensed: may distribute with attribution] "}${x.text}`, sources: [x.id] }));
  lines.push({ text: `Engagement: ${facts.find((x) => x.id === "eng")!.text}`, sources: ["eng"] });

  // External email: only facts cleared for distribution. Excluded items are listed, not silently dropped.
  const excluded = facts.filter((x) => x.internalOnly).map((x) => `${x.text} (${x.source}: not cleared for external use)`);
  const shareable = facts.filter((x) => x.id.startsWith("res-") && !x.internalOnly);
  const body = [
    `Hi ${a.name.split(" ")[0]},`,
    "",
    a.flows90dM < 0
      ? "Thanks for your time recently. I'd value 20 minutes to review how our funds are fitting your clients' needs and hear what you are seeing."
      : "I hope the quarter is going well. I wanted to share some research I think fits what you've been focusing on.",
    ...shareable.map((x) => `• ${x.text.replace(/^Research: /, "")}`),
    "",
    "Would a short call next week work?",
    "",
    "Past performance does not guarantee future results. For financial professional use only.",
  ].join("\n");
  return {
    advisor: a, trace, facts, briefLines: lines, denied: false,
    email: { subject: a.flows90dM < 0 ? `Quick review of your Larkspur allocation` : `Research you may find useful`, body, excluded },
  };
}
