/**
 * Client risk rating & case management (Salesforce-pattern reference implementation).
 *
 * Mirrors how the design configures Salesforce: rating factors live on the client record,
 * a scoring flow computes the band, and rating changes or review dates open Cases that move
 * through a maker-checker workflow. Weights, floors and SLAs are configuration, not code.
 */
import type { Client, Role, User } from "../data";

export type Band = "Low" | "Medium" | "High";

export interface Factor { code: string; label: string; points: number }
export interface Rating {
  clientId: string;
  score: number;
  band: Band;
  factors: Factor[];
  floorApplied?: string;
  reviewCycleMonths: number;
  reviewDue: boolean;
  daysOverdue: number;
}

export const RATING_CONFIG = {
  version: "RR-2027.1",
  countryPoints: { US: 0, offshore_centre: 20, high_risk_jurisdiction: 35 } as Record<string, number>,
  pep: 25,
  occupation: { low: 0, medium: 10, high: 20 },
  sourceOfWealthUnverified: 20,
  complexProducts: 10,
  perAlert: 5,
  alertCap: 20,
  adverseMedia: 25,
  entity: 5,
  bands: { medium: 25, high: 50 },
  reviewCycleMonths: { Low: 36, Medium: 24, High: 12 } as Record<Band, number>,
  slaDays: { Low: 30, Medium: 20, High: 10 } as Record<Band, number>,
};

const BAND_ORDER: Band[] = ["Low", "Medium", "High"];
const maxBand = (a: Band, b: Band): Band => (BAND_ORDER.indexOf(a) >= BAND_ORDER.indexOf(b) ? a : b);

export function rateClient(c: Client, cfg = RATING_CONFIG): Rating {
  const f: Factor[] = [];
  const add = (code: string, label: string, points: number) => { if (points) f.push({ code, label, points }); };

  add("GEO", `Country risk: ${c.country.replace(/_/g, " ")}`, cfg.countryPoints[c.country] ?? 20);
  add("PEP", "Politically exposed person", c.pep ? cfg.pep : 0);
  add("OCC", `Occupation / industry risk: ${c.occupationRisk}`, cfg.occupation[c.occupationRisk]);
  add("SOW", "Source of wealth not verified", c.sourceOfWealthVerified ? 0 : cfg.sourceOfWealthUnverified);
  add("PRD", "Holds complex products", c.productComplexity === "complex" ? cfg.complexProducts : 0);
  add("ALR", `${c.alerts90d} transaction-monitoring alert${c.alerts90d === 1 ? "" : "s"} in 90 days`, Math.min(cfg.alertCap, c.alerts90d * cfg.perAlert));
  add("ADM", "Adverse media match", c.adverseMedia ? cfg.adverseMedia : 0);
  add("ENT", `Entity type: ${c.type}`, c.type === "individual" ? 0 : cfg.entity);

  const score = f.reduce((s, x) => s + x.points, 0);
  let band: Band = score >= cfg.bands.high ? "High" : score >= cfg.bands.medium ? "Medium" : "Low";
  let floorApplied: string | undefined;
  // Floors: some facts set a minimum band regardless of score.
  if (c.pep && band !== "High") { band = "High"; floorApplied = "PEP status sets a High floor"; }
  else if (c.adverseMedia && band === "Low") { band = maxBand(band, "Medium"); floorApplied = "Adverse media sets a Medium floor"; }

  const cycle = cfg.reviewCycleMonths[band];
  const cycleDays = Math.round(cycle * 30.4);
  return { clientId: c.id, score, band, factors: f, floorApplied, reviewCycleMonths: cycle, reviewDue: c.lastReviewDaysAgo > cycleDays, daysOverdue: Math.max(0, c.lastReviewDaysAgo - cycleDays) };
}

// ---------------- Case management ----------------

export type CaseType = "EDD" | "PERIODIC_REVIEW" | "ALERT_REVIEW";
export type CaseStatus = "open" | "in_review" | "pending_approval" | "closed";
export type CaseOutcome = "retain" | "retain_with_conditions" | "exit";

export interface CaseEvent { at: string; by: string; action: string; note?: string }
export interface Case {
  id: string;
  clientId: string;
  type: CaseType;
  band: Band;
  status: CaseStatus;
  openedAt: string;
  dueAt: string;
  reason: string;
  preparerId?: string;
  approverId?: string;
  outcome?: CaseOutcome;
  history: CaseEvent[];
}

/** Which cases should exist for a client, given its rating. Never duplicates an open case of the same type. */
export function caseTriggers(c: Client, r: Rating, open: Case[]): { type: CaseType; reason: string }[] {
  const has = (t: CaseType) => open.some((x) => x.clientId === c.id && x.type === t && x.status !== "closed");
  const out: { type: CaseType; reason: string }[] = [];
  if (r.band === "High" && !has("EDD")) out.push({ type: "EDD", reason: `Rated High (${r.score} pts${r.floorApplied ? `; ${r.floorApplied}` : ""}): enhanced due diligence required` });
  if (r.reviewDue && !has("PERIODIC_REVIEW")) out.push({ type: "PERIODIC_REVIEW", reason: `Periodic review overdue by ${r.daysOverdue} days (${r.band} = every ${r.reviewCycleMonths} months)` });
  if (c.alerts90d >= 2 && !has("ALERT_REVIEW")) out.push({ type: "ALERT_REVIEW", reason: `${c.alerts90d} monitoring alerts in 90 days` });
  return out;
}

export function openCase(c: Client, r: Rating, type: CaseType, reason: string, now: Date, seq: number): Case {
  const due = new Date(now.getTime() + RATING_CONFIG.slaDays[r.band] * 86_400_000);
  return {
    id: `CASE-${String(seq).padStart(4, "0")}`, clientId: c.id, type, band: r.band, status: "open",
    openedAt: now.toISOString(), dueAt: due.toISOString(), reason,
    history: [{ at: now.toISOString(), by: "system", action: "Case opened", note: reason }],
  };
}

const PREPARER_ROLES: Role[] = ["operations", "wealth_advisor"];
const APPROVER_ROLES: Role[] = ["compliance", "compliance_senior"];

export type Transition = "start_review" | "submit_for_approval" | "approve" | "return";

export interface TransitionResult { ok: boolean; error?: string; next?: Case }

/** Maker-checker workflow. Every rule here is enforced, not advisory. */
export function transition(cs: Case, action: Transition, user: User, now: Date, opts: { note?: string; outcome?: CaseOutcome } = {}): TransitionResult {
  const fail = (error: string): TransitionResult => ({ ok: false, error });
  const ev = (a: string): CaseEvent => ({ at: now.toISOString(), by: user.name, action: a, note: opts.note });

  switch (action) {
    case "start_review":
      if (cs.status !== "open") return fail("Only open cases can be picked up.");
      if (!PREPARER_ROLES.includes(user.role)) return fail(`${user.title} cannot prepare cases; operations or the client's advisor prepares.`);
      return { ok: true, next: { ...cs, status: "in_review", preparerId: user.id, history: [...cs.history, ev("Review started")] } };

    case "submit_for_approval":
      if (cs.status !== "in_review") return fail("Case must be in review.");
      if (user.id !== cs.preparerId) return fail("Only the preparer can submit this case.");
      if (!opts.outcome) return fail("Choose a recommended outcome.");
      if (!opts.note || opts.note.trim().length < 15) return fail("Add a rationale of at least 15 characters.");
      return { ok: true, next: { ...cs, status: "pending_approval", outcome: opts.outcome, history: [...cs.history, ev(`Submitted: recommend ${opts.outcome.replace(/_/g, " ")}`)] } };

    case "approve":
    case "return": {
      if (cs.status !== "pending_approval") return fail("Case is not awaiting approval.");
      if (!APPROVER_ROLES.includes(user.role)) return fail(`${user.title} is not an approver.`);
      if (user.id === cs.preparerId) return fail("Maker-checker: the preparer cannot approve their own case.");
      if (cs.band === "High" && user.role !== "compliance_senior") return fail("High-risk cases need senior compliance approval.");
      if (action === "return") {
        if (!opts.note || opts.note.trim().length < 10) return fail("Say what needs fixing (10+ characters).");
        return { ok: true, next: { ...cs, status: "in_review", history: [...cs.history, ev("Returned to preparer")] } };
      }
      return { ok: true, next: { ...cs, status: "closed", approverId: user.id, history: [...cs.history, ev(`Approved: ${cs.outcome?.replace(/_/g, " ")}`)] } };
    }
  }
}

export function slaState(cs: Case, now: Date): { label: string; tone: "ok" | "warn" | "breach" } {
  if (cs.status === "closed") return { label: "Closed", tone: "ok" };
  const days = Math.ceil((Date.parse(cs.dueAt) - now.getTime()) / 86_400_000);
  if (days < 0) return { label: `${-days}d past SLA`, tone: "breach" };
  if (days <= 3) return { label: `${days}d left`, tone: "warn" };
  return { label: `${days}d left`, tone: "ok" };
}
