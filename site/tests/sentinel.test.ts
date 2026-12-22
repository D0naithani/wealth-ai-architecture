import { describe, it, expect } from "vitest";
import { evaluate, canSubmit, validateRelease, type Intent, type MarketState } from "@/lib/engines/sentinel";
import { rateClient } from "@/lib/engines/riskRating";
import { ACCOUNTS, CLIENTS, INSTRUMENTS, MANDATES, userById, type Instrument } from "@/lib/data";

const NOW = new Date("2027-01-15T15:00:00Z");
const elena = userById("u_elena")!, daniel = userById("u_daniel")!, hannah = userById("u_hannah")!;

function state(accountId: string, symbol: string, patch: Partial<Instrument> = {}): MarketState {
  const account = ACCOUNTS.find((a) => a.id === accountId)!;
  const client = CLIENTS.find((c) => c.id === account.clientId)!;
  const instrument = { ...INSTRUMENTS.find((i) => i.symbol === symbol)!, ...patch };
  return { account, client, clientBand: rateClient(client).band, instrument, instruments: INSTRUMENTS.map((i) => (i.symbol === symbol ? instrument : i)), mandate: MANDATES[client.riskProfile] };
}
const intent = (o: Partial<Intent>): Intent => ({ intentId: "I-1", version: 1, accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 64.1, submittedBy: "u_elena", ...o });

describe("Sentinel decisions", () => {
  it("allows a small, suitable, fresh-priced order", () => {
    const r = evaluate(intent({}), state("acc-1001", "ORVN"), NOW);
    expect(r.outcome).toBe("allow");
    expect(r.reasonCodes).toEqual([]);
  });

  it("blocks restricted instruments and refuses any release", () => {
    const i = intent({ accountId: "acc-1002", symbol: "HLXR", quantity: 10, limitPrice: 12.75 });
    const r = evaluate(i, state("acc-1002", "HLXR"), NOW);
    expect(r.outcome).toBe("block");
    expect(r.reasonCodes).toContain("RESTRICTED");
    expect(validateRelease(r, i, hannah, "Compliance approved exception")).toMatch(/Hard limits cannot be released/);
  });

  it("blocks a buy larger than available cash", () => {
    const r = evaluate(intent({ quantity: 2000 }), state("acc-1001", "ORVN"), NOW);
    expect(r.reasonCodes).toContain("INSUFFICIENT_CASH");
    expect(r.outcome).toBe("block");
  });

  it("blocks a sell larger than the holding: a sell is not assumed to reduce risk", () => {
    const r = evaluate(intent({ side: "sell", quantity: 5000 }), state("acc-1001", "ORVN"), NOW);
    expect(r.riskIncreasing).toBe(true);
    expect(r.reasonCodes).toContain("SHORT_SALE");
  });

  it("pauses risk-increasing orders on stale prices but only warns on risk-reducing ones", () => {
    const buy = evaluate(intent({ symbol: "ORVN" }), state("acc-1001", "ORVN", { priceAgeSec: 95 }), NOW);
    expect(buy.outcome).toBe("pause");
    const sell = evaluate(intent({ side: "sell", quantity: 100 }), state("acc-1001", "ORVN", { priceAgeSec: 95 }), NOW);
    expect(sell.outcome).toBe("warn");
  });

  it("sends complex products in a non-complex mandate to compliance review", () => {
    const i = intent({ symbol: "TQLV", quantity: 50, limitPrice: 38.2 });
    const r = evaluate(i, state("acc-1001", "TQLV"), NOW);
    expect(r.outcome).toBe("review");
    expect(r.reasonCodes).toContain("SUITABILITY_COMPLEX");
  });

  it("blocks mandate concentration breaches and warns when close", () => {
    const st = state("acc-1004", "ORVN");
    const breach = evaluate(intent({ accountId: "acc-1004", quantity: 600 }), st, NOW);
    expect(breach.reasonCodes).toContain("CONCENTRATION_BREACH");
    expect(breach.outcome).toBe("block");
    const near = evaluate(intent({ accountId: "acc-1004", quantity: 60 }), st, NOW);
    expect(near.reasonCodes).toContain("CONCENTRATION_NEAR");
  });

  it("warns on a fat-finger limit price and blocks a wild one", () => {
    expect(evaluate(intent({ limitPrice: 70 }), state("acc-1001", "ORVN"), NOW).reasonCodes).toContain("COLLAR_WARN");
    expect(evaluate(intent({ limitPrice: 80 }), state("acc-1001", "ORVN"), NOW).outcome).toBe("block");
  });
});

describe("Sentinel lifecycle", () => {
  it("binds acknowledgement to the exact intent version", () => {
    const i1 = intent({ limitPrice: 70 });
    const r = evaluate(i1, state("acc-1001", "ORVN"), NOW);
    expect(canSubmit(r, i1, null, NOW).ok).toBe(false);
    expect(canSubmit(r, i1, { intentId: "I-1", version: 1, userId: "u_elena" }, NOW).ok).toBe(true);
    const i2 = { ...i1, version: 2, quantity: 150 };
    expect(canSubmit(r, i2, { intentId: "I-1", version: 1, userId: "u_elena" }, NOW).why).toMatch(/changed/);
  });

  it("expires decisions", () => {
    const i = intent({});
    const r = evaluate(i, state("acc-1001", "ORVN"), NOW);
    expect(canSubmit(r, i, null, new Date(NOW.getTime() + 121_000)).why).toMatch(/expired/);
  });

  it("requires an authorised, different person with a reason, then rechecks", () => {
    const i = intent({ symbol: "TQLV", quantity: 50, limitPrice: 38.2 });
    const st = state("acc-1001", "TQLV");
    const r = evaluate(i, st, NOW);
    expect(validateRelease(r, i, elena, "I am sure this is fine")).toMatch(/own order/);
    expect(validateRelease(r, i, daniel, "PM view: fine for this client")).toMatch(/cannot release/);
    expect(validateRelease(r, i, hannah, "short")).toMatch(/10 characters/);
    expect(validateRelease(r, i, hannah, "Client signed complex-product acknowledgement")).toBeNull();
    const after = evaluate(i, st, NOW, [{ userId: hannah.id, userName: hannah.name, role: hannah.role, reason: "Client signed complex-product acknowledgement", version: 1 }]);
    expect(after.outcome).toBe("allow");
    expect(after.releasedBy?.[0].userId).toBe("u_hannah");
  });

  it("a release for an old version does not carry over to an edited order", () => {
    const i = intent({ symbol: "TQLV", quantity: 50, limitPrice: 38.2 });
    const grant = [{ userId: hannah.id, userName: hannah.name, role: hannah.role, reason: "Client signed complex-product acknowledgement", version: 1 }];
    expect(evaluate({ ...i, version: 2 }, state("acc-1001", "TQLV"), NOW, grant).outcome).toBe("review");
  });

  it("a release cannot clear a hard limit that also applies", () => {
    const i = intent({ symbol: "TQLV", quantity: 5000, limitPrice: 38.2 });
    const r = evaluate(i, state("acc-1001", "TQLV"), NOW, [{ userId: hannah.id, userName: hannah.name, role: hannah.role, reason: "Client signed complex-product acknowledgement", version: 1 }]);
    expect(r.outcome).toBe("block");
  });
});
