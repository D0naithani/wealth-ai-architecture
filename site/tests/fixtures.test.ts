/**
 * Cross-language parity fixtures.
 *
 * The TypeScript engines (used by the website) are the reference. This test writes their outputs
 * for a grid of inputs to /fixtures; the Java SENTINEL service and the Python engines must
 * reproduce them exactly. Run `EXPORT_FIXTURES=1 npm test` after changing an engine; otherwise this
 * test fails if the committed fixtures no longer match the TypeScript logic.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { evaluate, type Intent, type ReleaseGrant } from "@/lib/engines/sentinel";
import { stateFor } from "@/lib/sentinelState";
import { rateClient, caseTriggers } from "@/lib/engines/riskRating";
import { attribute, draftCommentary, verifyCommentary } from "@/lib/engines/clientReporting";
import { ACCOUNTS, CLIENTS, INSTITUTIONAL, INSTRUMENTS, userById, type Client } from "@/lib/data";

const DIR = path.resolve(import.meta.dirname, "../../fixtures");
const NOW = new Date("2027-01-15T15:00:00Z");
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

function sentinelCases() {
  const out: unknown[] = [];
  let n = 0;
  const grantFor = (id: string): ReleaseGrant[] => { const u = userById(id)!; return [{ userId: u.id, userName: u.name, role: u.role, reason: "Parity fixture release reason", version: 1 }]; };
  for (const acc of ACCOUNTS) for (const ins of INSTRUMENTS) for (const side of ["buy", "sell"] as const)
    for (const qty of [10, 250, 5000]) for (const pxMul of [0.985, 1.07, 1.2]) for (const rel of ["none", "u_hannah", "u_daniel"])
      for (const submittedBy of ["u_elena", "u_daniel"]) for (const close of [240, 5]) {
        if (rel === submittedBy) continue;
        const intent: Intent = { intentId: `T-${++n}`, version: 1, accountId: acc.id, symbol: ins.symbol, side, quantity: qty, limitPrice: Math.round(ins.price * pxMul * 100) / 100, submittedBy };
        const r = evaluate(intent, stateFor(intent, close), NOW, rel === "none" ? [] : grantFor(rel));
        out.push({ intent, release: rel, minutesToClose: close, outcome: r.outcome, reasonCodes: r.reasonCodes, abuseFlags: r.abuseFlags, riskIncreasing: r.riskIncreasing,
          positionPctAfter: r6(r.exposure.positionPctAfter), sectorPctAfter: r6(r.exposure.sectorPctAfter), notional: r6(r.exposure.notional),
          released: (r.releasedBy ?? []).map((x) => x.userId) });
      }
  return out;
}

function riskCases() {
  const variants: [string, Partial<Client>][] = [["base", {}], ["pep", { pep: true }], ["media", { adverseMedia: true }], ["sow", { sourceOfWealthVerified: false }],
    ["alerts4", { alerts90d: 4 }], ["alerts0", { alerts90d: 0 }], ["clean", { pep: false, adverseMedia: false, sourceOfWealthVerified: true, alerts90d: 0 }]];
  return CLIENTS.flatMap((c) => variants.map(([name, patch]) => {
    const cl = { ...c, ...patch }; const r = rateClient(cl);
    return { clientId: c.id, variant: name, client: cl, score: r.score, band: r.band, floorApplied: r.floorApplied ?? null,
      factors: r.factors.map((f) => [f.code, f.points]), reviewDue: r.reviewDue, daysOverdue: r.daysOverdue, triggers: caseTriggers(cl, r, []).map((t) => t.type) };
  }));
}

function reportingCases() {
  return INSTITUTIONAL.map((c) => {
    const a = attribute(c.sectors);
    const draft = draftCommentary(a, "the client", c.period);
    const tampered = draft.replace(/returned [\d.]+%/, "returned 3.10%").replace(/came from \w+/, "came from Energy");
    return {
      clientId: c.id,
      attribution: { portfolioReturn: r6(a.portfolioReturn), benchmarkReturn: r6(a.benchmarkReturn), activeReturn: r6(a.activeReturn),
        allocation: r6(a.allocation), selection: r6(a.selection), interaction: r6(a.interaction),
        topContributor: a.topContributor.sector, topDetractor: a.topDetractor.sector,
        sectors: a.sectors.map((s) => ({ sector: s.sector, allocation: r6(s.allocation), selection: r6(s.selection), interaction: r6(s.interaction), total: r6(s.total) })) },
      draft,
      verifyDraft: verifyCommentary(draft, a),
      tampered,
      verifyTampered: verifyCommentary(tampered, a),
    };
  });
}

const FILES: Record<string, () => unknown> = { "sentinel_cases.json": sentinelCases, "risk_rating_cases.json": riskCases, "client_reporting_cases.json": reportingCases };

describe("parity fixtures", () => {
  for (const [file, build] of Object.entries(FILES)) {
    it(`${file} matches the TypeScript engines`, () => {
      const cases = build() as unknown[];
      // One case per line keeps the large Sentinel file compact and diff-friendly.
      const json = `{"generatedBy":"site/tests/fixtures.test.ts","now":"${NOW.toISOString()}","cases":[\n${cases.map((c) => JSON.stringify(c)).join(",\n")}\n]}\n`;
      const p = path.join(DIR, file);
      if (process.env.EXPORT_FIXTURES) writeFileSync(p, json);
      expect(existsSync(p)).toBe(true);
      expect(readFileSync(p, "utf8")).toBe(json);
    });
  }
});
