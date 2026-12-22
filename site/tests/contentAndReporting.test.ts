import { describe, it, expect } from "vitest";
import { reviewContent, SAMPLE_COPY } from "@/lib/engines/contentCompliance";
import { attribute, draftCommentary, verifyCommentary } from "@/lib/engines/clientReporting";
import { INSTITUTIONAL } from "@/lib/data";

describe("content compliance", () => {
  it("blocks the risky sample for the right reasons", () => {
    const r = reviewContent(SAMPLE_COPY.risky, "retail");
    expect(r.status).toBe("blocked");
    expect(r.findings.map((f) => f.code)).toEqual(expect.arrayContaining(["PROMISSORY", "PERF_MISMATCH", "LICENSED_DATA", "NO_DISCLOSURE", "SUPERLATIVE"]));
  });
  it("passes the clean sample to human review", () => {
    const r = reviewContent(SAMPLE_COPY.clean, "retail");
    expect(r.findings).toEqual([]);
    expect(r.status).toBe("ready_for_review");
    expect(r.route).toContain("Registered principal approval");
  });
  it("checks performance numbers against published data", () => {
    const ok = reviewContent("As of 30 Sept the Larkspur Core Growth Fund returned 14.2% over 1 year and 11.8% over 5 years. Past performance does not guarantee future results.", "institutional");
    expect(ok.findings.filter((f) => f.code === "PERF_MISMATCH")).toEqual([]);
    const bad = reviewContent("As of 30 Sept the Larkspur Core Growth Fund returned 15.2% over 1 year. Past performance does not guarantee future results.", "institutional");
    expect(bad.findings[0].code).toBe("PERF_MISMATCH");
  });
  it("allows a distribution-licensed rating only with attribution", () => {
    const r = reviewContent("The Larkspur Short Duration Bond Fund is rated 4 stars.", "institutional");
    expect(r.findings.map((f) => f.code)).toContain("RATING_ATTRIBUTION");
  });
});

describe("client reporting", () => {
  const a = attribute(INSTITUTIONAL[0].sectors);
  it("attribution effects add up to the active return", () => {
    expect(a.allocation + a.selection + a.interaction).toBeCloseTo(a.activeReturn, 10);
    expect(a.sectors.reduce((s, x) => s + x.total, 0)).toBeCloseTo(a.activeReturn, 10);
  });
  it("draft commentary verifies against the calculation", () => {
    const text = draftCommentary(a, "the client", "Q4");
    const v = verifyCommentary(text, a);
    expect(v.ok).toBe(true);
    expect(v.claims.length).toBeGreaterThanOrEqual(8);
  });
  it("catches an edited number, a wrong sector and a wrong direction", () => {
    const text = draftCommentary(a, "the client", "Q4");
    const tampered = text.replace(/returned [\d.]+%/, "returned 3.10%").replace(/came from \w+/, "came from Energy").replace(/outperformed|underperformed/, (m) => (m === "outperformed" ? "underperformed" : "outperformed"));
    const v = verifyCommentary(tampered, a);
    expect(v.ok).toBe(false);
    expect(v.claims.filter((c) => !c.ok).length).toBeGreaterThanOrEqual(3);
  });
  it("rejects text with no verifiable numbers", () => {
    expect(verifyCommentary("Strong quarter overall.", a).ok).toBe(false);
  });
});
