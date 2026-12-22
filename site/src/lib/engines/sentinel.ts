/**
 * SENTINEL — pre-trade decision checkpoint (adapted for advisor / PM trading on client accounts).
 *
 * Design rules carried over from the SENTINEL concept PRD:
 *  - Deterministic rules with reason codes. No generative model in the execution path.
 *  - A decision is bound to an immutable intent version and expires. Any edit invalidates it.
 *  - Missing or stale state holds risk-increasing orders: never a silent allow.
 *  - A human release is permission to RECHECK, not to bypass. Hard limits can never be released.
 *  - Every step is written to an append-only audit trail.
 */
import type { Account, Client, Instrument, Mandate, Role, User } from "../data";
import type { Band } from "./riskRating";

export type Outcome = "allow" | "warn" | "pause" | "review" | "block";
export const SEVERITY: Outcome[] = ["allow", "warn", "pause", "review", "block"];
const worst = (a: Outcome, b: Outcome): Outcome => (SEVERITY.indexOf(a) >= SEVERITY.indexOf(b) ? a : b);

export interface Intent {
  intentId: string;
  version: number;
  accountId: string;
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  limitPrice: number;
  submittedBy: string; // user id
}

export interface MarketState {
  account: Account;
  client: Client;
  clientBand: Band; // from the client risk rating engine
  instrument: Instrument;
  instruments: Instrument[];
  mandate: Mandate;
}

export interface Check {
  code: string;
  name: string;
  result: Outcome;
  detail: string;
  hard?: boolean; // hard limits can never be released
  releasableBy?: Role[];
}

export interface Receipt {
  intentId: string;
  version: number;
  outcome: Outcome;
  checks: Check[];
  reasonCodes: string[];
  policyVersion: string;
  evaluatedAt: string;
  expiresAt: string;
  riskIncreasing: boolean;
  exposure: { positionPctBefore: number; positionPctAfter: number; sectorPctAfter: number; notional: number; accountValue: number };
  explanation: string;
  releasedBy?: { userId: string; reason: string }[];
}

export const POLICY = {
  version: "SNT-2027.1",
  priceFreshnessSec: 30,
  collarWarnPct: 5,
  collarBlockPct: 15,
  advWarnPct: 5,
  concentrationWarnRatio: 0.8,
  decisionTtlSec: 120,
};

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const price = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number) => `${n.toFixed(1)}%`;

function accountValue(acc: Account, instruments: Instrument[]): number {
  return acc.cash + Object.entries(acc.positions).reduce((s, [sym, q]) => s + q * (instruments.find((i) => i.symbol === sym)?.price ?? 0), 0);
}
function sectorValue(acc: Account, instruments: Instrument[], sector: string, override?: { symbol: string; qty: number }): number {
  return Object.entries({ ...acc.positions, ...(override ? { [override.symbol]: override.qty } : {}) })
    .reduce((s, [sym, q]) => { const i = instruments.find((x) => x.symbol === sym); return i && i.sector === sector ? s + q * i.price : s; }, 0);
}

export interface ReleaseGrant { userId: string; userName: string; role: Role; reason: string; version: number }

export function evaluate(intent: Intent, st: MarketState, now: Date, releases: ReleaseGrant[] = []): Receipt {
  const { account: acc, instrument: ins, mandate } = st;
  const checks: Check[] = [];
  const held = acc.positions[ins.symbol] ?? 0;
  const newQty = intent.side === "buy" ? held + intent.quantity : held - intent.quantity;
  const notional = intent.quantity * intent.limitPrice;
  const value = accountValue(acc, st.instruments);
  const posBefore = (held * ins.price) / value * 100;
  const posAfter = (Math.max(0, newQty) * ins.price) / value * 100;
  const sectorAfter = sectorValue(acc, st.instruments, ins.sector, { symbol: ins.symbol, qty: Math.max(0, newQty) }) / value * 100;
  // Never assume a sell reduces risk: it only does if it shrinks an existing long position.
  const riskIncreasing = !(intent.side === "sell" && intent.quantity <= held);

  // 1. Data freshness: hold risk-increasing orders on stale prices.
  if (ins.priceAgeSec > POLICY.priceFreshnessSec) {
    checks.push({ code: "DATA_STALE", name: "Price freshness", result: riskIncreasing ? "pause" : "warn",
      detail: `Last price is ${ins.priceAgeSec}s old (limit ${POLICY.priceFreshnessSec}s). ${riskIncreasing ? "Held until a fresh price arrives." : "Risk-reducing order may proceed with acknowledgement."}`,
      releasableBy: ["portfolio_manager"] });
  } else checks.push({ code: "DATA_FRESH", name: "Price freshness", result: "allow", detail: `Price ${ins.priceAgeSec}s old` });

  // 2. Restricted list (hard)
  checks.push(ins.restricted
    ? { code: "RESTRICTED", name: "Restricted list", result: "block", hard: true, detail: `${ins.symbol} is on the firm restricted list. No release is possible.` }
    : { code: "NOT_RESTRICTED", name: "Restricted list", result: "allow", detail: "Not restricted" });

  // 3. Cash / holdings (hard)
  if (intent.side === "buy") {
    checks.push(notional > acc.cash
      ? { code: "INSUFFICIENT_CASH", name: "Cash available", result: "block", hard: true, detail: `Order needs ${money(notional)}; account has ${money(acc.cash)} cash.` }
      : { code: "CASH_OK", name: "Cash available", result: "allow", detail: `${money(notional)} of ${money(acc.cash)} cash` });
  } else {
    checks.push(intent.quantity > held
      ? { code: "SHORT_SALE", name: "Holdings available", result: "block", hard: true, detail: `Selling ${intent.quantity} but account holds ${held}. Short sales are not permitted in this account.` }
      : { code: "HOLDINGS_OK", name: "Holdings available", result: "allow", detail: `Selling ${intent.quantity} of ${held} held` });
  }

  // 4. Suitability: complex products vs mandate; high-risk client needs compliance release
  if (riskIncreasing && ins.complexity === "complex" && !mandate.complexAllowed) {
    checks.push({ code: "SUITABILITY_COMPLEX", name: "Suitability", result: "review", releasableBy: ["compliance", "compliance_senior"],
      detail: `${ins.name} is a complex product; the client's ${st.client.riskProfile} mandate does not allow complex products.` });
  } else if (riskIncreasing && st.clientBand === "High") {
    checks.push({ code: "CLIENT_HIGH_RISK", name: "Client risk rating", result: "review", releasableBy: ["compliance", "compliance_senior"],
      detail: "Client is rated High risk in KYC. New risk-increasing trades need compliance release." });
  } else checks.push({ code: "SUITABLE", name: "Suitability", result: "allow", detail: `${st.client.riskProfile} mandate · client KYC ${st.clientBand}` });

  // 5. Concentration (mandate is a hard guideline; approaching it warns)
  if (riskIncreasing) {
    if (posAfter > mandate.maxSinglePositionPct) {
      checks.push({ code: "CONCENTRATION_BREACH", name: "Single-position limit", result: "block", hard: true,
        detail: `Position would be ${pct(posAfter)} of the account; mandate maximum is ${mandate.maxSinglePositionPct}%. Reduce size.` });
    } else if (posAfter > mandate.maxSinglePositionPct * POLICY.concentrationWarnRatio) {
      checks.push({ code: "CONCENTRATION_NEAR", name: "Single-position limit", result: "warn",
        detail: `Position would be ${pct(posAfter)} of the account, close to the ${mandate.maxSinglePositionPct}% maximum.` });
    } else checks.push({ code: "CONCENTRATION_OK", name: "Single-position limit", result: "allow", detail: `${pct(posBefore)} → ${pct(posAfter)} of ${mandate.maxSinglePositionPct}% max` });

    checks.push(sectorAfter > mandate.maxSectorPct
      ? { code: "SECTOR_BREACH", name: "Sector limit", result: "review", releasableBy: ["portfolio_manager"],
          detail: `${ins.sector} would be ${pct(sectorAfter)} of the account; mandate maximum is ${mandate.maxSectorPct}%. Needs PM sign-off.` }
      : { code: "SECTOR_OK", name: "Sector limit", result: "allow", detail: `${ins.sector} ${pct(sectorAfter)} of ${mandate.maxSectorPct}% max` });
  } else {
    checks.push({ code: "RISK_REDUCING", name: "Concentration", result: "allow", detail: "Risk-reducing sale of an existing position" });
  }

  // 6. Price collar (fat-finger protection)
  const dev = Math.abs(intent.limitPrice - ins.price) / ins.price * 100;
  checks.push(dev > POLICY.collarBlockPct
    ? { code: "COLLAR_BLOCK", name: "Price collar", result: "block", hard: true, detail: `Limit is ${pct(dev)} from last price ${price(ins.price)} (block above ${POLICY.collarBlockPct}%).` }
    : dev > POLICY.collarWarnPct
      ? { code: "COLLAR_WARN", name: "Price collar", result: "warn", detail: `Limit is ${pct(dev)} from last price ${price(ins.price)}. Check for a typo.` }
      : { code: "COLLAR_OK", name: "Price collar", result: "allow", detail: `${pct(dev)} from last price` });

  // 7. Size vs liquidity
  const advPct = intent.quantity / ins.adv * 100;
  checks.push(advPct > POLICY.advWarnPct
    ? { code: "LIQUIDITY", name: "Order size vs volume", result: "warn", detail: `${advPct.toFixed(1)}% of average daily volume; consider working the order.` }
    : { code: "LIQUIDITY_OK", name: "Order size vs volume", result: "allow", detail: `${advPct.toFixed(2)}% of average daily volume` });

  // Apply releases: only for this exact intent version, only for releasable checks, only by an authorised role.
  // The checks above have already been re-run on current state: a release never skips a recheck.
  const releasedBy: NonNullable<Receipt["releasedBy"]> = [];
  for (const g of releases.filter((x) => x.version === intent.version)) {
    for (const c of checks) {
      if ((c.result === "review" || c.result === "pause") && !c.hard && c.releasableBy?.includes(g.role)) {
        c.detail = `${c.detail} Released by ${g.userName}: “${g.reason}”.`;
        c.result = "allow";
        if (!releasedBy.some((r) => r.userId === g.userId)) releasedBy.push({ userId: g.userId, reason: g.reason });
      }
    }
  }

  const outcome = checks.reduce<Outcome>((o, c) => worst(o, c.result), "allow");
  const flagged = checks.filter((c) => c.result !== "allow");
  return {
    intentId: intent.intentId, version: intent.version, outcome, checks,
    reasonCodes: flagged.map((c) => c.code),
    policyVersion: POLICY.version,
    evaluatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + POLICY.decisionTtlSec * 1000).toISOString(),
    riskIncreasing,
    exposure: { positionPctBefore: posBefore, positionPctAfter: posAfter, sectorPctAfter: sectorAfter, notional, accountValue: value },
    explanation: explain(outcome, flagged),
    releasedBy: releasedBy.length ? releasedBy : undefined,
  };
}

/** Templated, deterministic explanation. Plain language, no model call. */
function explain(outcome: Outcome, flagged: Check[]): string {
  const top = flagged.sort((a, b) => SEVERITY.indexOf(b.result) - SEVERITY.indexOf(a.result))[0];
  switch (outcome) {
    case "allow": return "All checks passed. The order can be submitted; the broker still applies its own checks.";
    case "warn": return `Proceed only after acknowledging: ${top.detail}`;
    case "pause": return `Held: ${top.detail}`;
    case "review": return `Needs an authorised release before submission: ${top.detail}`;
    case "block": return `Cannot be submitted: ${top.detail}`;
  }
}

// ---------------- Lifecycle ----------------

export interface Ack { intentId: string; version: number; userId: string }

export function isExpired(r: Receipt, now: Date) { return now.getTime() > Date.parse(r.expiresAt); }

/** Can this exact intent version be submitted now? */
export function canSubmit(r: Receipt, intent: Intent, ack: Ack | null, now: Date): { ok: boolean; why?: string } {
  if (r.intentId !== intent.intentId || r.version !== intent.version) return { ok: false, why: "The order changed after the check. Re-evaluate." };
  if (isExpired(r, now)) return { ok: false, why: "The decision expired. Re-evaluate against current state." };
  if (r.outcome === "allow") return { ok: true };
  if (r.outcome === "warn") {
    return ack && ack.intentId === intent.intentId && ack.version === intent.version
      ? { ok: true } : { ok: false, why: "Acknowledge the warning for this exact order first." };
  }
  if (r.outcome === "block") return { ok: false, why: "Blocked by a hard limit. Edit or cancel the order." };
  return { ok: false, why: "Needs an authorised release, then a fresh check." };
}

/** Validates a release request. Returns an error message or null if allowed. */
export function validateRelease(r: Receipt, intent: Intent, user: User, reason: string): string | null {
  if (r.outcome === "block" || r.checks.some((c) => c.hard && c.result === "block")) return "Hard limits cannot be released. Edit or cancel the order.";
  if (r.outcome !== "review" && r.outcome !== "pause") return "Nothing to release.";
  if (user.id === intent.submittedBy) return "You cannot release your own order.";
  const needed = r.checks.filter((c) => c.result === "review" || c.result === "pause");
  if (!needed.some((c) => c.releasableBy?.includes(user.role))) {
    const who = Array.from(new Set(needed.flatMap((c) => c.releasableBy ?? []))).map((x) => x.replace(/_/g, " ")).join(" or ");
    return `${user.title} cannot release ${needed.map((c) => c.name).join(", ")}. Needs: ${who}.`;
  }
  if (reason.trim().length < 10) return "Give a reason of at least 10 characters; it is written to the audit trail.";
  return null;
}
