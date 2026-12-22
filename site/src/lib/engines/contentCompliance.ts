/**
 * Sales enablement: pre-review of fund marketing content.
 *
 * Deterministic screens run before a human compliance principal sees the piece. They catch
 * mechanical issues (promissory language, missing disclosures, wrong numbers, unlicensed
 * third-party data) so reviewers spend time on judgment, not proofreading. Final approval stays human.
 */
import { FUNDS, RATINGS, type Fund } from "../data";

export type Audience = "retail" | "institutional";
export type Severity = "block" | "fix" | "warn";

export interface Finding { code: string; severity: Severity; message: string; excerpt?: string; suggestion?: string }
export interface ContentReview {
  findings: Finding[];
  status: "blocked" | "needs_changes" | "ready_for_review";
  route: string[];
  fundsMentioned: string[];
}

const PROMISSORY = /\b(guarantee[sd]?|risk[- ]free|no risk|can(?:'|no)t lose|sure thing|will (?:outperform|beat|always))\b/i;
const SUPERLATIVE = /\b(best|#1|number one|top[- ]performing|unbeatable)\b/i;
const FORECAST = /\b(will return|expected to return|projected to return|set to deliver)\b/i;
const DISCLOSURE = /past performance (?:is not|does not|doesn't) (?:a )?(?:guarantee|indicat)/i;
const RATING_MENTION = /\b(\d)[- ]?stars?\b|\brated\b/i;
const AS_OF = /\bas of\b/i;

function fundsIn(text: string): Fund[] {
  return FUNDS.filter((f) => text.includes(f.name) || new RegExp(`\\b${f.id}\\b`).test(text));
}

/** Checks every "<number>% ... 1-year / 5-year" claim near a fund mention against published data. */
function performanceClaims(text: string, funds: Fund[]): Finding[] {
  const out: Finding[] = [];
  const re = /(-?\d+(?:\.\d+)?)\s?%[^.%]{0,40}?\b(1|one|5|five)[- ]?(?:year|yr)/gi;
  for (const m of text.matchAll(re)) {
    const value = Number(m[1]);
    const period = /1|one/i.test(m[2]) ? "1y" : "5y";
    const matches = funds.some((f) => Math.abs((period === "1y" ? f.ret1y : f.ret5y) - value) < 0.05);
    if (!matches) {
      const expected = funds.map((f) => `${f.id} ${period}: ${(period === "1y" ? f.ret1y : f.ret5y).toFixed(1)}%`).join("; ");
      out.push({ code: "PERF_MISMATCH", severity: "block", excerpt: m[0], message: `Performance figure ${value}% (${period}) does not match published data.`, suggestion: expected ? `Published: ${expected}` : "Name the fund the figure refers to." });
    }
  }
  return out;
}

export function reviewContent(text: string, audience: Audience): ContentReview {
  const findings: Finding[] = [];
  const funds = fundsIn(text);
  const hasPerf = /-?\d+(?:\.\d+)?\s?%/.test(text) && /\b(return|returned|performance|gain|yield)/i.test(text);
  let m: RegExpMatchArray | null;

  // Ignore the standard disclosure itself ("...does not guarantee future results") when screening for promises.
  const body = text.replace(new RegExp(DISCLOSURE.source + "[^.]*\\.?", "gi"), "");
  if ((m = body.match(PROMISSORY))) findings.push({ code: "PROMISSORY", severity: "block", excerpt: m[0], message: "Promissory or guarantee language is not permitted.", suggestion: "Describe objectives and risks instead of outcomes." });
  if ((m = text.match(FORECAST))) findings.push({ code: "FORECAST", severity: audience === "retail" ? "block" : "fix", excerpt: m[0], message: "Return projections need a documented basis and are not used in retail material.", suggestion: "Remove the projection or replace it with the fund's objective." });
  if (hasPerf) {
    findings.push(...performanceClaims(text, funds));
    if (!DISCLOSURE.test(text)) findings.push({ code: "NO_DISCLOSURE", severity: "fix", message: "Performance is shown without the past-performance disclosure.", suggestion: "Add: “Past performance does not guarantee future results.”" });
    if (!AS_OF.test(text)) findings.push({ code: "NO_AS_OF", severity: "fix", message: "Performance needs an as-of date." });
    if (audience === "retail" && !/\b(5|five)[- ]year/i.test(text)) findings.push({ code: "PERIODS", severity: "fix", message: "Retail performance must show standard periods (1, 5 and 10 years or since inception), not one period alone." });
  }
  if ((m = text.match(RATING_MENTION))) {
    const rated = RATINGS.filter((r) => funds.some((f) => f.id === r.fundId));
    const unlicensed = rated.filter((r) => r.licence === "internal_only");
    if (unlicensed.length) findings.push({ code: "LICENSED_DATA", severity: "block", excerpt: m[0], message: `Third-party rating for ${unlicensed.map((r) => r.fundId).join(", ")} is licensed for internal use only.`, suggestion: "Remove the rating or obtain distribution rights from the vendor." });
    else if (!rated.length) findings.push({ code: "RATING_UNKNOWN", severity: "block", excerpt: m[0], message: "Rating mentioned but no licensed rating exists for the funds named." });
    else if (!AS_OF.test(text)) findings.push({ code: "RATING_ATTRIBUTION", severity: "fix", message: "Ratings need the provider attribution and an as-of date." });
  }
  if ((m = text.match(SUPERLATIVE)) && !/according to|source:/i.test(text)) findings.push({ code: "SUPERLATIVE", severity: "warn", excerpt: m[0], message: "Superlative claims need a cited, verifiable source." });
  if (!funds.length && hasPerf) findings.push({ code: "NO_FUND", severity: "fix", message: "Performance is mentioned but no fund is named." });

  const status = findings.some((f) => f.severity === "block") ? "blocked" : findings.some((f) => f.severity === "fix") ? "needs_changes" : "ready_for_review";
  const route = audience === "retail"
    ? ["Marketing author", "Compliance pre-review (this check)", "Registered principal approval", ...(RATING_MENTION.test(text) ? ["Data licensing sign-off"] : []), "Filing / archive"]
    : ["Marketing author", "Compliance pre-review (this check)", "Compliance approval", "Archive"];
  return { findings, status, route, fundsMentioned: funds.map((f) => f.id) };
}

export const SAMPLE_COPY = {
  risky: "The Larkspur Core Growth Fund is the best growth fund for your clients. It returned 16.5% over 1 year and is rated 5 stars. With our disciplined process, investors can't lose over the long run, and we expect it will outperform again next year.",
  clean: "As of 30 September, the Larkspur Short Duration Bond Fund returned 5.1% over 1 year and 2.4% annualised over 5 years, compared with 4.8% and 2.2% for its benchmark. The fund seeks current income with limited interest-rate sensitivity; bond prices can fall when rates rise. Past performance does not guarantee future results.",
};
