import { describe, it, expect } from "vitest";
import { rateClient, caseTriggers, openCase, transition, slaState } from "@/lib/engines/riskRating";
import { CLIENTS, userById } from "@/lib/data";

const NOW = new Date("2027-01-15T10:00:00Z");
const c = (id: string) => CLIENTS.find((x) => x.id === id)!;
const sam = userById("u_sam")!, hannah = userById("u_hannah")!, grace = userById("u_grace")!, priya = userById("u_priya")!;

describe("risk rating", () => {
  it("rates the bundled clients with transparent factors", () => {
    expect(rateClient(c("c1"))).toMatchObject({ band: "Low", score: 0 });
    expect(rateClient(c("c3")).band).toBe("High");
    expect(rateClient(c("c5")).band).toBe("Medium");
    expect(rateClient(c("c3")).factors.map((f) => f.code)).toEqual(expect.arrayContaining(["PEP", "GEO", "ADM", "SOW"]));
  });
  it("applies the PEP floor even when the score is low", () => {
    const r = rateClient({ ...c("c1"), pep: true });
    expect(r.score).toBe(25);
    expect(r.band).toBe("High");
    expect(r.floorApplied).toMatch(/PEP/);
  });
  it("flags overdue periodic reviews by band", () => {
    expect(rateClient(c("c5")).reviewDue).toBe(false); // Medium, 700 days < 24 months
    expect(rateClient(c("c3")).reviewDue).toBe(true); // High, 380 days > 12 months
  });
});

describe("case triggers", () => {
  it("opens EDD, periodic and alert cases without duplicates", () => {
    const r = rateClient(c("c3"));
    const types = caseTriggers(c("c3"), r, []).map((t) => t.type);
    expect(types).toEqual(["EDD", "PERIODIC_REVIEW", "ALERT_REVIEW"]);
    const existing = [openCase(c("c3"), r, "EDD", "x", NOW, 1)];
    expect(caseTriggers(c("c3"), r, existing).map((t) => t.type)).not.toContain("EDD");
  });
  it("sets SLA from the risk band", () => {
    const cs = openCase(c("c3"), rateClient(c("c3")), "EDD", "x", NOW, 1);
    expect(slaState(cs, NOW)).toMatchObject({ label: "10d left", tone: "ok" });
    expect(slaState(cs, new Date(NOW.getTime() + 12 * 86_400_000)).tone).toBe("breach");
  });
});

describe("maker-checker workflow", () => {
  const high = () => openCase(c("c3"), rateClient(c("c3")), "EDD", "High risk", NOW, 1);
  it("enforces roles, rationale and segregation of duties", () => {
    expect(transition(high(), "start_review", priya, NOW).error).toMatch(/cannot prepare/);
    const s1 = transition(high(), "start_review", sam, NOW).next!;
    expect(transition(s1, "submit_for_approval", sam, NOW, { outcome: "retain_with_conditions", note: "short" }).error).toMatch(/15 characters/);
    const s2 = transition(s1, "submit_for_approval", sam, NOW, { outcome: "retain_with_conditions", note: "Source of wealth evidence requested; monitor quarterly." }).next!;
    expect(s2.status).toBe("pending_approval");
    expect(transition(s2, "approve", hannah, NOW).error).toMatch(/senior compliance/);
    const done = transition(s2, "approve", grace, NOW).next!;
    expect(done.status).toBe("closed");
    expect(done.history.map((h) => h.action)).toEqual(["Case opened", "Review started", "Submitted: recommend retain with conditions", "Approved: retain with conditions"]);
  });
  it("lets the approver return a case with a reason", () => {
    const s1 = transition(high(), "start_review", sam, NOW).next!;
    const s2 = transition(s1, "submit_for_approval", sam, NOW, { outcome: "retain", note: "Reviewed all alerts, explained by business activity." }).next!;
    expect(transition(s2, "return", grace, NOW).error).toMatch(/10\+ characters/);
    expect(transition(s2, "return", grace, NOW, { note: "Add adverse media assessment" }).next!.status).toBe("in_review");
  });
});
