/**
 * SENTINEL: pre-trade market abuse and conduct controls.
 *
 * Moves surveillance to the moment of order entry. Each order is checked against everything
 * knowable at that instant (insider and watch lists, the client's other accounts, the trader's
 * own resting orders and cancellations, pending client block orders, upcoming announcements, the
 * close, personal-dealing rules, plus mandate and operational limits) and receives
 * Allow / Warn / Pause / Review / Block with reason codes and regulatory references.
 *
 * Design rules:
 *  - Deterministic rules with reason codes. No generative model in the execution path.
 *  - Decisions are bound to an immutable intent version and expire. Any edit invalidates them.
 *  - Missing or stale state holds risk-increasing orders: never a silent allow.
 *  - A release is permission to RECHECK, not to bypass. Hard limits can never be released.
 *  - Market-abuse flags can be referred for a STOR assessment; the STOR decision stays human.
 *  - Post-trade surveillance remains as a smaller back-stop (UK MAR Art. 16(2)); its alert
 *    outcomes calibrate the thresholds here (see suggestThresholds).
 */
import type { Account, Client, Disposition, Instrument, Mandate, PreClearance, Role, TraderActivity, User, WorkingOrder } from "../data";
import type { Band } from "./riskRating";

export type Outcome = "allow" | "warn" | "pause" | "review" | "block";
export const SEVERITY: Outcome[] = ["allow", "warn", "pause", "review", "block"];
const worst = (a: Outcome, b: Outcome): Outcome => (SEVERITY.indexOf(a) >= SEVERITY.indexOf(b) ? a : b);

export type CheckGroup = "market_abuse" | "personal_dealing" | "operational" | "mandate";
export const GROUP_LABEL: Record<CheckGroup, string> = {
  market_abuse: "Market abuse (UK MAR)",
  personal_dealing: "Personal account dealing",
  operational: "Operational",
  mandate: "Client mandate",
};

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
  clientBand: Band;
  instrument: Instrument;
  instruments: Instrument[];
  mandate: Mandate;
  relatedAccountIds: string[]; // accounts with the same beneficial owner, including this one
  workingOrders: WorkingOrder[]; // resting orders across the firm
  submitterActivity?: TraderActivity; // submitter's activity in this instrument, last hour
  preClearances: PreClearance[];
  minutesToClose: number;
}

export interface Check {
  code: string;
  name: string;
  group: CheckGroup;
  result: Outcome;
  detail: string;
  regRef?: string;
  hard?: boolean;
  releasableBy?: Role[];
}

export interface Receipt {
  intentId: string;
  version: number;
  outcome: Outcome;
  checks: Check[];
  reasonCodes: string[];
  abuseFlags: string[];
  storAssessment: boolean;
  policyVersion: string;
  evaluatedAt: string;
  expiresAt: string;
  riskIncreasing: boolean;
  exposure: { positionPctBefore: number; positionPctAfter: number; sectorPctAfter: number; notional: number; accountValue: number };
  explanation: string;
  releasedBy?: { userId: string; reason: string }[];
}

export const POLICY = {
  version: "SNT-2027.2",
  priceFreshnessSec: 30,
  collarWarnPct: 5,
  collarBlockPct: 15,
  advWarnPct: 5,
  concentrationWarnRatio: 0.8,
  decisionTtlSec: 120,
  layeringMinResting: 2,
  layeringAwayPct: 0.1,
  cancelRatioFlag: 0.8,
  cancelCountFlag: 10,
  markingCloseWindowMin: 10,
  markingCloseAdvPct: 1.0,
  markingCloseDevPct: 1.0,
  preAnnouncementDays: 5,
  preAnnouncementMultiple: 3,
  padHoldingDays: 30,
};
export type Policy = typeof POLICY;

const COMPLIANCE: Role[] = ["compliance", "compliance_senior"];
const PM: Role[] = ["portfolio_manager"];
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const price = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number) => `${n.toFixed(1)}%`;

function accountValue(acc: Account, instruments: Instrument[]): number {
  return acc.cash + Object.entries(acc.positions).reduce((s, [sym, q]) => s + q * (instruments.find((i) => i.symbol === sym)?.price ?? 0), 0);
}
function sectorValue(acc: Account, instruments: Instrument[], sector: string, override: { symbol: string; qty: number }): number {
  return Object.entries({ ...acc.positions, [override.symbol]: override.qty })
    .reduce((s, [sym, q]) => { const i = instruments.find((x) => x.symbol === sym); return i && i.sector === sector ? s + q * i.price : s; }, 0);
}

export function evaluate(intent: Intent, st: MarketState, now: Date, releases: ReleaseGrant[] = [], policy: Policy = POLICY): Receipt {
  const { account: acc, instrument: ins, mandate } = st;
  const checks: Check[] = [];
  const isPad = acc.kind === "pad";
  const held = acc.positions[ins.symbol] ?? 0;
  const newQty = intent.side === "buy" ? held + intent.quantity : held - intent.quantity;
  const notional = intent.quantity * intent.limitPrice;
  const value = accountValue(acc, st.instruments);
  const posBefore = (held * ins.price) / value * 100;
  const posAfter = (Math.max(0, newQty) * ins.price) / value * 100;
  const sectorAfter = sectorValue(acc, st.instruments, ins.sector, { symbol: ins.symbol, qty: Math.max(0, newQty) }) / value * 100;
  const riskIncreasing = !(intent.side === "sell" && intent.quantity <= held);
  const dev = Math.abs(intent.limitPrice - ins.price) / ins.price * 100;
  const advPct = intent.quantity / ins.adv * 100;
  const opposite = intent.side === "buy" ? "sell" : "buy";

  // ---------------- Market abuse (UK MAR) ----------------
  checks.push(ins.restricted
    ? { code: "RESTRICTED", name: "Restricted list", group: "market_abuse", result: "block", hard: true, regRef: "Firm restricted list", detail: `${ins.symbol} is on the firm restricted list. No release is possible.` }
    : { code: "NOT_RESTRICTED", name: "Restricted list", group: "market_abuse", result: "allow", detail: "Not restricted" });

  if (ins.insiderUserIds.includes(intent.submittedBy) || (isPad && !!acc.ownerUserId && ins.insiderUserIds.includes(acc.ownerUserId))) {
    checks.push({ code: "INSIDER_LIST", name: "Insider list", group: "market_abuse", result: "block", hard: true, regRef: "UK MAR Art. 14 (insider dealing)",
      detail: `The person placing this order is on the insider list for ${ins.name}: ${ins.watchReason ?? "inside information held"}.` });
  } else if (ins.watchList) {
    checks.push({ code: "WATCH_LIST", name: "Watch list", group: "market_abuse", result: "review", releasableBy: COMPLIANCE, regRef: "UK MAR Art. 14 (control room review)",
      detail: `${ins.symbol} is on the confidential watch list (${ins.watchReason ?? "inside information held by the firm"}). The control room must clear the order.` });
  } else checks.push({ code: "NOT_INSIDER", name: "Insider & watch lists", group: "market_abuse", result: "allow", detail: "No insider or watch-list match" });

  const multiple = notional / Math.max(1, acc.typicalOrderNotional);
  if (ins.eventInDays !== null && ins.eventInDays <= policy.preAnnouncementDays && multiple >= policy.preAnnouncementMultiple) {
    checks.push({ code: "PRE_ANNOUNCEMENT", name: "Trading ahead of announcement", group: "market_abuse", result: "review", releasableBy: COMPLIANCE, regRef: "UK MAR Art. 14 (insider dealing indicator)",
      detail: `${ins.eventName} due in ${ins.eventInDays} day${ins.eventInDays === 1 ? "" : "s"}; order is ${multiple.toFixed(1)}× this account's typical size.` });
  } else checks.push({ code: "NO_EVENT_RISK", name: "Trading ahead of announcement", group: "market_abuse", result: "allow",
    detail: ins.eventInDays !== null ? `${ins.eventName} in ${ins.eventInDays} days; size normal (${multiple.toFixed(1)}×)` : "No scheduled price-sensitive event" });

  const crossing = st.workingOrders.filter((w) => w.symbol === ins.symbol && w.side === opposite && st.relatedAccountIds.includes(w.accountId)
    && (intent.side === "buy" ? intent.limitPrice >= w.limitPrice : intent.limitPrice <= w.limitPrice));
  checks.push(crossing.length
    ? { code: "WASH_TRADE", name: "Wash trade", group: "market_abuse", result: "block", hard: true, regRef: "UK MAR Art. 12 · Annex I (no change in beneficial ownership)",
        detail: `Would cross resting ${crossing.map((w) => `${w.side} ${w.quantity} @ ${price(w.limitPrice)} in ${w.accountId}`).join(", ")}, an account with the same beneficial owner.` }
    : { code: "NO_WASH", name: "Wash trade", group: "market_abuse", result: "allow", detail: `No crossing orders across ${st.relatedAccountIds.length} related account${st.relatedAccountIds.length === 1 ? "" : "s"}` });

  const resting = st.workingOrders.filter((w) => w.placedBy === intent.submittedBy && w.symbol === ins.symbol && w.side === opposite
    && Math.abs(w.limitPrice - ins.price) / ins.price * 100 >= policy.layeringAwayPct);
  const act = st.submitterActivity;
  const cancelRatio = act && act.ordersPlaced1h ? act.ordersCancelled1h / act.ordersPlaced1h : 0;
  const heavyCancels = !!act && cancelRatio >= policy.cancelRatioFlag && act.ordersCancelled1h >= policy.cancelCountFlag;
  if (resting.length >= policy.layeringMinResting || (resting.length >= 1 && heavyCancels)) {
    checks.push({ code: "LAYERING", name: "Layering / spoofing", group: "market_abuse", result: "review", releasableBy: COMPLIANCE, regRef: "UK MAR Art. 12 · Annex I (layering and spoofing)",
      detail: `${resting.length} resting ${opposite} order${resting.length === 1 ? "" : "s"} in ${ins.symbol} from the same trader, away from the touch, while placing a ${intent.side}${act ? `; ${act.ordersCancelled1h} of ${act.ordersPlaced1h} orders cancelled in the last hour` : ""}.` });
  } else checks.push({ code: "NO_LAYERING", name: "Layering / spoofing", group: "market_abuse", result: "allow",
    detail: act ? `Cancel ratio ${(cancelRatio * 100).toFixed(0)}% in the last hour; no opposite resting orders` : "No opposite resting orders" });

  checks.push(st.minutesToClose <= policy.markingCloseWindowMin && (advPct >= policy.markingCloseAdvPct || dev >= policy.markingCloseDevPct)
    ? { code: "MARKING_CLOSE", name: "Marking the close", group: "market_abuse", result: "review", releasableBy: COMPLIANCE, regRef: "UK MAR Art. 12 · FCA MAR 1 (marking the close)",
        detail: `${st.minutesToClose} min to the close; order is ${advPct.toFixed(2)}% of average daily volume and ${pct(dev)} from last price.` }
    : { code: "CLOSE_OK", name: "Marking the close", group: "market_abuse", result: "allow", detail: `${st.minutesToClose} min to the close` });

  const block = st.workingOrders.find((w) => w.type === "client_block" && w.symbol === ins.symbol && w.side === intent.side);
  checks.push(isPad && block
    ? { code: "FRONT_RUNNING", name: "Front-running", group: "market_abuse", result: "block", hard: true, regRef: "UK MAR Art. 12 · COBS 11.7",
        detail: `A client block order (${block.side} ${block.quantity.toLocaleString("en-US")} ${block.symbol}) is working. Personal orders on the same side are prohibited until it completes.` }
    : { code: "NO_FRONT_RUNNING", name: "Front-running", group: "market_abuse", result: "allow", detail: block ? "Client account; block order noted" : "No conflicting client block orders" });

  // ---------------- Personal account dealing ----------------
  if (isPad) {
    const cleared = st.preClearances.some((p) => p.userId === acc.ownerUserId && p.symbol === ins.symbol && p.side === intent.side);
    checks.push(cleared
      ? { code: "PAD_CLEARED", name: "Pre-clearance", group: "personal_dealing", result: "allow", regRef: "COBS 11.7", detail: "Pre-clearance on file" }
      : { code: "PAD_PRECLEARANCE", name: "Pre-clearance", group: "personal_dealing", result: "review", releasableBy: COMPLIANCE, regRef: "COBS 11.7 (personal account dealing)",
          detail: "No pre-clearance for this personal trade. Compliance can pre-clear it." });
    const boughtDaysAgo = acc.lastBuyDaysAgo?.[ins.symbol];
    checks.push(intent.side === "sell" && boughtDaysAgo !== undefined && boughtDaysAgo < policy.padHoldingDays
      ? { code: "PAD_HOLDING_PERIOD", name: "Holding period", group: "personal_dealing", result: "block", hard: true, regRef: "Firm PAD policy (COBS 11.7)",
          detail: `Bought ${boughtDaysAgo} days ago; the minimum holding period is ${policy.padHoldingDays} days.` }
      : { code: "HOLDING_OK", name: "Holding period", group: "personal_dealing", result: "allow", detail: "Holding period satisfied" });
  }

  // ---------------- Operational ----------------
  if (ins.priceAgeSec > policy.priceFreshnessSec) {
    checks.push({ code: "DATA_STALE", name: "Price freshness", group: "operational", result: riskIncreasing ? "pause" : "warn", releasableBy: PM,
      detail: `Last price is ${ins.priceAgeSec}s old (limit ${policy.priceFreshnessSec}s). ${riskIncreasing ? "Held until a fresh price arrives." : "Risk-reducing order may proceed with acknowledgement."}` });
  } else checks.push({ code: "DATA_FRESH", name: "Price freshness", group: "operational", result: "allow", detail: `Price ${ins.priceAgeSec}s old` });

  if (intent.side === "buy") {
    checks.push(notional > acc.cash
      ? { code: "INSUFFICIENT_CASH", name: "Cash available", group: "operational", result: "block", hard: true, detail: `Order needs ${money(notional)}; account has ${money(acc.cash)} cash.` }
      : { code: "CASH_OK", name: "Cash available", group: "operational", result: "allow", detail: `${money(notional)} of ${money(acc.cash)} cash` });
  } else {
    checks.push(intent.quantity > held
      ? { code: "SHORT_SALE", name: "Holdings available", group: "operational", result: "block", hard: true, detail: `Selling ${intent.quantity} but the account holds ${held}. Short sales are not permitted.` }
      : { code: "HOLDINGS_OK", name: "Holdings available", group: "operational", result: "allow", detail: `Selling ${intent.quantity} of ${held} held` });
  }

  checks.push(dev > policy.collarBlockPct
    ? { code: "COLLAR_BLOCK", name: "Price collar", group: "operational", result: "block", hard: true, detail: `Limit is ${pct(dev)} from last price ${price(ins.price)} (block above ${policy.collarBlockPct}%).` }
    : dev > policy.collarWarnPct
      ? { code: "COLLAR_WARN", name: "Price collar", group: "operational", result: "warn", detail: `Limit is ${pct(dev)} from last price ${price(ins.price)}. Check for a typo.` }
      : { code: "COLLAR_OK", name: "Price collar", group: "operational", result: "allow", detail: `${pct(dev)} from last price` });

  checks.push(advPct > policy.advWarnPct
    ? { code: "LIQUIDITY", name: "Order size vs volume", group: "operational", result: "warn", detail: `${advPct.toFixed(1)}% of average daily volume; consider working the order.` }
    : { code: "LIQUIDITY_OK", name: "Order size vs volume", group: "operational", result: "allow", detail: `${advPct.toFixed(2)}% of average daily volume` });

  // ---------------- Client mandate ----------------
  if (!isPad) {
    if (riskIncreasing && ins.complexity === "complex" && !mandate.complexAllowed) {
      checks.push({ code: "SUITABILITY_COMPLEX", name: "Suitability", group: "mandate", result: "review", releasableBy: COMPLIANCE,
        detail: `${ins.name} is a complex product; the client's ${st.client.riskProfile} mandate does not allow complex products.` });
    } else if (riskIncreasing && st.clientBand === "High") {
      checks.push({ code: "CLIENT_HIGH_RISK", name: "Client risk rating", group: "mandate", result: "review", releasableBy: COMPLIANCE,
        detail: "Client is rated High risk in KYC. New risk-increasing trades need compliance release." });
    } else checks.push({ code: "SUITABLE", name: "Suitability", group: "mandate", result: "allow", detail: `${st.client.riskProfile} mandate · client KYC ${st.clientBand}` });

    if (riskIncreasing) {
      if (posAfter > mandate.maxSinglePositionPct) {
        checks.push({ code: "CONCENTRATION_BREACH", name: "Single-position limit", group: "mandate", result: "block", hard: true,
          detail: `Position would be ${pct(posAfter)} of the account; mandate maximum is ${mandate.maxSinglePositionPct}%. Reduce size.` });
      } else if (posAfter > mandate.maxSinglePositionPct * policy.concentrationWarnRatio) {
        checks.push({ code: "CONCENTRATION_NEAR", name: "Single-position limit", group: "mandate", result: "warn",
          detail: `Position would be ${pct(posAfter)} of the account, close to the ${mandate.maxSinglePositionPct}% maximum.` });
      } else checks.push({ code: "CONCENTRATION_OK", name: "Single-position limit", group: "mandate", result: "allow", detail: `${pct(posBefore)} → ${pct(posAfter)} of ${mandate.maxSinglePositionPct}% max` });
      checks.push(sectorAfter > mandate.maxSectorPct
        ? { code: "SECTOR_BREACH", name: "Sector limit", group: "mandate", result: "review", releasableBy: PM, detail: `${ins.sector} would be ${pct(sectorAfter)} of the account; mandate maximum is ${mandate.maxSectorPct}%. Needs PM sign-off.` }
        : { code: "SECTOR_OK", name: "Sector limit", group: "mandate", result: "allow", detail: `${ins.sector} ${pct(sectorAfter)} of ${mandate.maxSectorPct}% max` });
    } else checks.push({ code: "RISK_REDUCING", name: "Concentration", group: "mandate", result: "allow", detail: "Risk-reducing sale of an existing position" });
  }

  // Releases: only for this exact version, only releasable checks, only authorised roles. Every check above has already re-run.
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
  const abuseFlags = flagged.filter((c) => c.group === "market_abuse" && c.code !== "RESTRICTED").map((c) => c.code);
  return {
    intentId: intent.intentId, version: intent.version, outcome, checks,
    reasonCodes: flagged.map((c) => c.code), abuseFlags, storAssessment: abuseFlags.length > 0,
    policyVersion: policy.version, evaluatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + policy.decisionTtlSec * 1000).toISOString(),
    riskIncreasing,
    exposure: { positionPctBefore: posBefore, positionPctAfter: posAfter, sectorPctAfter: sectorAfter, notional, accountValue: value },
    explanation: explain(outcome, flagged),
    releasedBy: releasedBy.length ? releasedBy : undefined,
  };
}

function explain(outcome: Outcome, flagged: Check[]): string {
  const top = [...flagged].sort((a, b) => SEVERITY.indexOf(b.result) - SEVERITY.indexOf(a.result))[0];
  switch (outcome) {
    case "allow": return "All checks passed. The order can be submitted; the broker still applies its own checks.";
    case "warn": return `Proceed only after acknowledging: ${top.detail}`;
    case "pause": return `Held: ${top.detail}`;
    case "review": return `Needs an authorised release before submission: ${top.detail}`;
    case "block": return `Cannot be submitted: ${top.detail}`;
  }
}

// ---------------- Lifecycle ----------------

export interface ReleaseGrant { userId: string; userName: string; role: Role; reason: string; version: number }
export interface Ack { intentId: string; version: number; userId: string }

export function isExpired(r: Receipt, now: Date) { return now.getTime() > Date.parse(r.expiresAt); }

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

// ---------------- STOR referral ----------------

export interface Referral {
  intentId: string;
  version: number;
  typologies: string[];
  regRefs: string[];
  facts: string[];
  referredBy: string;
  note: string;
}

/** Packages the facts for a STOR assessment. The decision to submit a STOR is compliance's, not the system's. */
export function buildReferral(r: Receipt, intent: Intent, user: User): Referral | null {
  if (!r.storAssessment) return null;
  const abuse = r.checks.filter((c) => c.group === "market_abuse" && r.abuseFlags.includes(c.code));
  return {
    intentId: r.intentId, version: r.version,
    typologies: abuse.map((c) => c.name),
    regRefs: Array.from(new Set(abuse.map((c) => c.regRef).filter((x): x is string => !!x))),
    facts: [`Order: ${intent.side} ${intent.quantity} ${intent.symbol} @ ${intent.limitPrice} in ${intent.accountId}, placed by ${intent.submittedBy}`, ...abuse.map((c) => c.detail)],
    referredBy: user.id,
    note: "Referred for STOR assessment under UK MAR Art. 16(2). If reasonable suspicion is confirmed, compliance submits the STOR without delay.",
  };
}

// ---------------- Learning loop & coverage ----------------

export interface ThresholdSuggestion { typology: string; parameter: string; current: number; suggested: number | null; evidence: string }

/**
 * Uses post-trade alert outcomes to tune pre-trade thresholds. Escalated alerts that the pre-trade
 * rule would NOT have caught show a gap; the suggestion lowers the threshold to catch them.
 * Suggestions are never applied automatically: compliance approves a new policy version.
 */
export function suggestThresholds(dispositions: Disposition[], policy: Policy = POLICY): ThresholdSuggestion[] {
  const esc = (t: string) => dispositions.filter((d) => d.typology === t && d.outcome === "escalated");
  const closed = (t: string) => dispositions.filter((d) => d.typology === t && d.outcome === "closed_no_concern");
  const out: ThresholdSuggestion[] = [];

  const mtc = esc("marking_the_close").filter((d) => (d.minutesToClose ?? 99) <= policy.markingCloseWindowMin && (d.advPct ?? 0) < policy.markingCloseAdvPct);
  const mtcMin = mtc.length ? Math.floor(Math.min(...mtc.map((d) => d.advPct!)) * 10) / 10 : null;
  out.push({ typology: "Marking the close", parameter: "markingCloseAdvPct", current: policy.markingCloseAdvPct, suggested: mtcMin,
    evidence: mtc.length ? `${mtc.length} escalated post-trade alerts below the current threshold (lowest ${mtcMin}% ADV); ${closed("marking_the_close").length} closed with no concern` : "No gap found" });

  const lay = esc("layering").filter((d) => (d.restingOrders ?? 0) < policy.layeringMinResting);
  out.push({ typology: "Layering / spoofing", parameter: "layeringMinResting", current: policy.layeringMinResting,
    suggested: lay.length ? Math.min(...lay.map((d) => d.restingOrders!)) : null,
    evidence: lay.length ? `${lay.length} escalated alerts with fewer resting orders than the threshold` : (esc("layering").length === 1 ? "The one escalated alert was already caught at the current threshold" : `All ${esc("layering").length} escalated alerts were already caught at the current threshold`) });

  const ins = esc("insider_pre_announcement").filter((d) => (d.notionalMultiple ?? 0) < policy.preAnnouncementMultiple);
  const insMin = ins.length ? Math.floor(Math.min(...ins.map((d) => d.notionalMultiple!)) * 2) / 2 : null;
  out.push({ typology: "Trading ahead of announcement", parameter: "preAnnouncementMultiple", current: policy.preAnnouncementMultiple, suggested: insMin,
    evidence: ins.length ? `${ins.length} escalated alert${ins.length === 1 ? "" : "s"} at ${ins.map((d) => d.notionalMultiple + "×").join(", ")} typical size` : "No gap found" });
  return out;
}

export const COVERAGE: { typology: string; preTrade: "prevented" | "partial" | "post-trade"; how: string; remainsPostTrade: string }[] = [
  { typology: "Insider dealing: insider list", preTrade: "prevented", how: "Insider-list match blocks the order", remainsPostTrade: "Undisclosed insiders; tipping outside the firm" },
  { typology: "Insider dealing: pre-announcement", preTrade: "partial", how: "Unusual size before a scheduled event goes to review", remainsPostTrade: "Unscheduled news: linking trades to announcements after the fact" },
  { typology: "Wash trades", preTrade: "prevented", how: "Crossing orders across the client's related accounts are blocked", remainsPostTrade: "Collusion with accounts outside the firm" },
  { typology: "Layering / spoofing", preTrade: "partial", how: "Trader's own resting opposite orders and cancel rate checked at entry", remainsPostTrade: "Patterns across venues or over longer periods" },
  { typology: "Marking the close", preTrade: "prevented", how: "Large or aggressive orders near the close go to review", remainsPostTrade: "Closing-auction effects on other venues" },
  { typology: "Front-running", preTrade: "prevented", how: "Personal orders on the same side as a working client block are blocked", remainsPostTrade: "Accounts not linked to the employee" },
  { typology: "Pump and dump / ramping over days", preTrade: "post-trade", how: "Not knowable from one order", remainsPostTrade: "Multi-day pattern surveillance" },
];
