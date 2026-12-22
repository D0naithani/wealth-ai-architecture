import { describe, it, expect } from "vitest";
import { evaluate, canSubmit, validateRelease, buildReferral, suggestThresholds, COVERAGE, POLICY, type Intent, type ReleaseGrant } from "@/lib/engines/sentinel";
import { stateFor } from "@/lib/sentinelState";
import { DISPOSITIONS, userById } from "@/lib/data";

const NOW = new Date("2027-01-15T15:00:00Z");
const elena = userById("u_elena")!, daniel = userById("u_daniel")!, hannah = userById("u_hannah")!;
const intent = (o: Partial<Intent>): Intent => ({ intentId: "I-1", version: 1, accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 64.1, submittedBy: "u_elena", ...o });
const run = (i: Intent, close = 240, g: ReleaseGrant[] = []) => evaluate(i, stateFor(i, close), NOW, g);
const grant = (u = hannah, version = 1): ReleaseGrant => ({ userId: u.id, userName: u.name, role: u.role, reason: "Reviewed and cleared by control room", version });

describe("market abuse controls (UK MAR)", () => {
  it("allows a clean client order", () => {
    const r = run(intent({}));
    expect(r.outcome).toBe("allow");
    expect(r.storAssessment).toBe(false);
  });

  it("blocks an order from someone on the insider list (Art. 14)", () => {
    const r = run(intent({ accountId: "acc-1002", symbol: "KSTL", quantity: 50, limitPrice: 41.6, submittedBy: "u_daniel" }));
    expect(r.outcome).toBe("block");
    expect(r.reasonCodes).toContain("INSIDER_LIST");
    expect(r.checks.find((c) => c.code === "INSIDER_LIST")!.regRef).toMatch(/Art\. 14/);
  });

  it("sends a watch-list order from a non-insider to the control room", () => {
    const i = intent({ accountId: "acc-1002", symbol: "KSTL", quantity: 50, limitPrice: 41.6 });
    const r = run(i);
    expect(r.outcome).toBe("review");
    expect(r.abuseFlags).toEqual(["WATCH_LIST"]);
    expect(run(i, 240, [grant()]).outcome).toBe("allow");
  });

  it("flags unusual size ahead of a scheduled announcement", () => {
    const r = run(intent({ accountId: "acc-1002", quantity: 250 }));
    expect(r.reasonCodes).toContain("PRE_ANNOUNCEMENT");
    expect(run(intent({ accountId: "acc-1002", quantity: 50 })).reasonCodes).not.toContain("PRE_ANNOUNCEMENT");
  });

  it("blocks a wash trade across accounts with the same beneficial owner", () => {
    const r = run(intent({ symbol: "LKSP-T", quantity: 10, limitPrice: 182.5 }));
    expect(r.outcome).toBe("block");
    expect(r.reasonCodes).toContain("WASH_TRADE");
    // a non-crossing price is not a wash trade
    expect(run(intent({ symbol: "LKSP-T", quantity: 10, limitPrice: 182.3 })).reasonCodes).not.toContain("WASH_TRADE");
  });

  it("detects layering from the trader's own resting opposite orders", () => {
    const r = run(intent({ accountId: "acc-1002", symbol: "LKSP-T", side: "sell", quantity: 100, limitPrice: 182.4, submittedBy: "u_daniel" }));
    expect(r.reasonCodes).toContain("LAYERING");
    expect(r.checks.find((c) => c.code === "LAYERING")!.detail).toMatch(/3 resting buy orders.*24 of 26/);
  });

  it("flags marking the close only near the close", () => {
    const i = intent({ accountId: "acc-1002", quantity: 50, limitPrice: 65.2 });
    expect(run(i, 240).reasonCodes).not.toContain("MARKING_CLOSE");
    expect(run(i, 5).reasonCodes).toContain("MARKING_CLOSE");
  });

  it("blocks front-running of a working client block in a personal account", () => {
    const r = run(intent({ accountId: "acc-9001", symbol: "BNDX-F", quantity: 20, limitPrice: 48.9, submittedBy: "u_daniel" }));
    expect(r.reasonCodes).toContain("FRONT_RUNNING");
    expect(r.outcome).toBe("block");
  });

  it("packages a STOR referral for compliance, without deciding it", () => {
    const i = intent({ accountId: "acc-1002", symbol: "LKSP-T", side: "sell", quantity: 100, limitPrice: 182.4, submittedBy: "u_daniel" });
    const ref = buildReferral(run(i), i, hannah)!;
    expect(ref.typologies).toContain("Layering / spoofing");
    expect(ref.regRefs.join(" ")).toMatch(/Art\. 12/);
    expect(ref.note).toMatch(/Art\. 16\(2\)/);
    expect(buildReferral(run(intent({})), intent({}), hannah)).toBeNull();
  });
});

describe("personal account dealing (COBS 11.7)", () => {
  it("requires pre-clearance; compliance release acts as pre-clearance", () => {
    const i = intent({ accountId: "acc-9001", symbol: "ORVN", quantity: 10, limitPrice: 64.1, submittedBy: "u_daniel" });
    expect(run(i).reasonCodes).toContain("PAD_PRECLEARANCE");
    expect(run(i, 240, [grant()]).outcome).toBe("allow");
  });
  it("passes a pre-cleared personal trade", () => {
    expect(run(intent({ accountId: "acc-9001", symbol: "LKSP-T", quantity: 10, limitPrice: 182.4, submittedBy: "u_daniel" })).reasonCodes).toEqual([]);
  });
  it("blocks selling inside the holding period", () => {
    const r = run(intent({ accountId: "acc-9001", symbol: "ORVN", side: "sell", quantity: 10, limitPrice: 64.1, submittedBy: "u_daniel" }));
    expect(r.reasonCodes).toContain("PAD_HOLDING_PERIOD");
    expect(r.outcome).toBe("block");
  });
});

describe("operational and mandate controls", () => {
  it("blocks restricted, over-cash and short sales; pauses on stale prices", () => {
    expect(run(intent({ accountId: "acc-1002", symbol: "HLXR", quantity: 10, limitPrice: 12.75 })).reasonCodes).toContain("RESTRICTED");
    expect(run(intent({ quantity: 2000 })).reasonCodes).toContain("INSUFFICIENT_CASH");
    expect(run(intent({ side: "sell", quantity: 5000 })).reasonCodes).toContain("SHORT_SALE");
    expect(run(intent({ accountId: "acc-1002", symbol: "MRDN", quantity: 200, limitPrice: 27.3 })).outcome).toBe("pause");
  });
  it("complex products in a non-complex mandate need compliance", () => {
    expect(run(intent({ symbol: "TQLV", quantity: 50, limitPrice: 38.2 })).reasonCodes).toContain("SUITABILITY_COMPLEX");
  });
  it("warns on a fat-finger price and blocks a wild one", () => {
    expect(run(intent({ limitPrice: 70 })).reasonCodes).toContain("COLLAR_WARN");
    expect(run(intent({ limitPrice: 80 })).outcome).toBe("block");
  });
});

describe("lifecycle", () => {
  it("binds acknowledgement to the exact version and expires decisions", () => {
    const i1 = intent({ limitPrice: 70 });
    const r = run(i1);
    expect(canSubmit(r, i1, null, NOW).ok).toBe(false);
    expect(canSubmit(r, i1, { intentId: "I-1", version: 1, userId: "u_elena" }, NOW).ok).toBe(true);
    expect(canSubmit(r, { ...i1, version: 2 }, { intentId: "I-1", version: 1, userId: "u_elena" }, NOW).why).toMatch(/changed/);
    expect(canSubmit(r, i1, { intentId: "I-1", version: 1, userId: "u_elena" }, new Date(NOW.getTime() + 121_000)).why).toMatch(/expired/);
  });
  it("releases need a different, authorised person and a reason; old versions don't carry over", () => {
    const i = intent({ symbol: "TQLV", quantity: 50, limitPrice: 38.2 });
    const r = run(i);
    expect(validateRelease(r, i, elena, "I am sure this is fine")).toMatch(/own order/);
    expect(validateRelease(r, i, daniel, "PM view: fine for this client")).toMatch(/cannot release/);
    expect(validateRelease(r, i, hannah, "short")).toMatch(/10 characters/);
    expect(validateRelease(r, i, hannah, "Client signed complex-product acknowledgement")).toBeNull();
    expect(run({ ...i, version: 2 }, 240, [grant(hannah, 1)]).outcome).toBe("review");
  });
  it("hard limits cannot be released even with a valid release on another check", () => {
    const i = intent({ symbol: "TQLV", quantity: 5000, limitPrice: 38.2 });
    expect(run(i, 240, [grant()]).outcome).toBe("block");
    expect(validateRelease(run(i), i, hannah, "Compliance approved exception")).toMatch(/Hard limits/);
  });
});

describe("learning loop and coverage", () => {
  it("suggests lower thresholds where post-trade found abuse pre-trade missed", () => {
    const s = suggestThresholds(DISPOSITIONS);
    expect(s.find((x) => x.parameter === "markingCloseAdvPct")).toMatchObject({ current: POLICY.markingCloseAdvPct, suggested: 0.7 });
    expect(s.find((x) => x.parameter === "preAnnouncementMultiple")).toMatchObject({ current: 3, suggested: 2 });
    expect(s.find((x) => x.parameter === "layeringMinResting")!.suggested).toBeNull();
  });
  it("is honest that some typologies still need post-trade surveillance", () => {
    expect(COVERAGE.some((c) => c.preTrade === "post-trade")).toBe(true);
    expect(COVERAGE.every((c) => c.remainsPostTrade.length > 0)).toBe(true);
  });
});
