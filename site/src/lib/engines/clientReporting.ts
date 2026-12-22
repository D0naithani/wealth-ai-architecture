/**
 * Institutional client reporting: deterministic attribution + a commentary verifier.
 *
 * Numbers come from calculation, never from a model. The model (simulated here with a template)
 * only writes narrative, and every number and claim in that narrative is checked against the
 * calculated facts before the report can be released.
 */
import type { SectorRow } from "../data";

export interface SectorEffect { sector: string; allocation: number; selection: number; interaction: number; total: number }
export interface Attribution {
  portfolioReturn: number; // %
  benchmarkReturn: number; // %
  activeReturn: number; // %
  allocation: number; // %
  selection: number; // %
  interaction: number; // %
  sectors: SectorEffect[];
  topContributor: SectorEffect;
  topDetractor: SectorEffect;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Brinson-Fachler attribution. Weights and returns in %, effects returned in % (×100 = bps). */
export function attribute(rows: SectorRow[]): Attribution {
  const Rb = rows.reduce((s, x) => s + (x.wb / 100) * x.rb, 0);
  const Rp = rows.reduce((s, x) => s + (x.wp / 100) * x.rp, 0);
  const sectors = rows.map((x) => {
    const dw = (x.wp - x.wb) / 100;
    const allocation = dw * (x.rb - Rb);
    const selection = (x.wb / 100) * (x.rp - x.rb);
    const interaction = dw * (x.rp - x.rb);
    return { sector: x.sector, allocation, selection, interaction, total: allocation + selection + interaction };
  });
  const sum = (k: keyof Omit<SectorEffect, "sector">) => sectors.reduce((s, x) => s + x[k], 0);
  const sorted = [...sectors].sort((a, b) => b.total - a.total);
  return {
    portfolioReturn: Rp, benchmarkReturn: Rb, activeReturn: Rp - Rb,
    allocation: sum("allocation"), selection: sum("selection"), interaction: sum("interaction"),
    sectors, topContributor: sorted[0], topDetractor: sorted[sorted.length - 1],
  };
}

const bps = (pctValue: number) => Math.round(pctValue * 100);

/** Draft commentary (stands in for the LLM step). Uses only calculated facts. */
export function draftCommentary(a: Attribution, clientName: string, period: string): string {
  const dir = a.activeReturn >= 0 ? "outperformed" : "underperformed";
  return [
    `In ${period}, the portfolio returned ${r2(a.portfolioReturn).toFixed(2)}% against ${r2(a.benchmarkReturn).toFixed(2)}% for the benchmark, and ${dir} by ${Math.abs(bps(a.activeReturn))} bps.`,
    `Stock selection contributed ${bps(a.selection)} bps and sector allocation ${bps(a.allocation)} bps, with ${bps(a.interaction)} bps from interaction.`,
    `The largest contribution came from ${a.topContributor.sector} (${bps(a.topContributor.total)} bps), while ${a.topDetractor.sector} detracted ${Math.abs(bps(a.topDetractor.total))} bps.`,
    `We will discuss positioning for the coming quarter with ${clientName} at the next review.`,
  ].join(" ");
}

export interface VerifiedClaim { text: string; ok: boolean; expected?: string }

/**
 * Extracts every number (%, bps) and every "largest contribution / detracted" sector claim and
 * checks it against the attribution. Unverifiable numbers fail: the default is distrust.
 */
export function verifyCommentary(text: string, a: Attribution): { claims: VerifiedClaim[]; ok: boolean } {
  const claims: VerifiedClaim[] = [];
  const pcts = [a.portfolioReturn, a.benchmarkReturn, Math.abs(a.activeReturn)].map(r2);
  const bpsFacts = [a.activeReturn, a.selection, a.allocation, a.interaction, ...a.sectors.map((s) => s.total)].flatMap((v) => [bps(v), Math.abs(bps(v))]);

  for (const m of text.matchAll(/(-?\d+(?:\.\d+)?)\s?(%|bps)/g)) {
    const v = Number(m[1]);
    if (m[2] === "%") {
      const ok = pcts.some((p) => Math.abs(p - v) <= 0.005);
      claims.push({ text: m[0], ok, expected: ok ? undefined : `Known values: ${pcts.map((p) => p.toFixed(2) + "%").join(", ")}` });
    } else {
      const ok = bpsFacts.includes(Math.round(v));
      claims.push({ text: m[0], ok, expected: ok ? undefined : "No calculated effect has this value" });
    }
  }
  const lead = text.match(/largest contribution came from ([A-Za-z]+)/i);
  if (lead) claims.push({ text: `largest contribution: ${lead[1]}`, ok: lead[1].toLowerCase() === a.topContributor.sector.toLowerCase(), expected: `Calculated: ${a.topContributor.sector}` });
  const det = text.match(/([A-Za-z]+) detracted/i);
  if (det) claims.push({ text: `${det[1]} detracted`, ok: det[1].toLowerCase() === a.topDetractor.sector.toLowerCase(), expected: `Calculated: ${a.topDetractor.sector}` });
  const dirClaim = text.match(/\b(outperformed|underperformed)\b/i);
  if (dirClaim) {
    const ok = (dirClaim[1].toLowerCase() === "outperformed") === a.activeReturn >= 0;
    claims.push({ text: dirClaim[1], ok, expected: ok ? undefined : `Calculated active return: ${bps(a.activeReturn)} bps` });
  }
  return { claims, ok: claims.length > 0 && claims.every((c) => c.ok) };
}
