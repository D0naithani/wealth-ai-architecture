import { describe, it, expect } from "vitest";
import { prioritise, buildBrief, canSeeAdvisor } from "@/lib/engines/advisorIntel";
import { ADVISORS, userById } from "@/lib/data";

const priya = userById("u_priya")!, marcus = userById("u_marcus")!, hannah = userById("u_hannah")!, elena = userById("u_elena")!;

describe("entitlements", () => {
  it("scopes wholesalers to their territory", () => {
    expect(prioritise(priya).every((p) => p.advisor.territory === "Northeast")).toBe(true);
    expect(prioritise(marcus).every((p) => p.advisor.territory === "West")).toBe(true);
    expect(prioritise(hannah)).toHaveLength(ADVISORS.length);
    expect(prioritise(elena)).toHaveLength(0);
  });
  it("denies a brief outside the territory and returns no facts", () => {
    const b = buildBrief(priya, "a5");
    expect(b.denied).toBe(true);
    expect(b.facts).toHaveLength(0);
    expect(b.trace[0].decision).toBe("denied");
    expect(canSeeAdvisor(marcus, ADVISORS.find((a) => a.id === "a5")!)).toBe(true);
  });
});

describe("prioritisation", () => {
  it("ranks the retention risk first with explained signals", () => {
    const [top] = prioritise(priya);
    expect(top.advisor.id).toBe("a1");
    expect(top.signals[0].label).toMatch(/Retention risk/);
    expect(top.action).toMatch(/Retention/);
  });
});

describe("briefs and outbound drafts", () => {
  it("cites sources for every brief line", () => {
    const b = buildBrief(priya, "a1");
    const ids = new Set(b.facts.map((f) => f.id));
    expect(b.briefLines.every((l) => l.sources.length > 0 && l.sources.every((s) => ids.has(s)))).toBe(true);
  });
  it("keeps internal-only research and licensed ratings out of the external email", () => {
    const b = buildBrief(hannah, "a5");
    expect(b.facts.some((f) => f.internalOnly)).toBe(true);
    expect(b.email!.body).not.toMatch(/attribution deep-dive|stars/);
    expect(b.email!.excluded.length).toBeGreaterThan(0);
    expect(b.trace.find((t) => t.tool === "search_research")!.decision).toBe("filtered");
  });
});
