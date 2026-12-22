/** Typed access to the shared fictional dataset in /data (also read by the Python tools). */
import firmJson from "@data/firm.json";
import distributionJson from "@data/distribution.json";
import wealthJson from "@data/wealth.json";
import institutionalJson from "@data/institutional.json";

export type Role = "wholesaler" | "wealth_advisor" | "portfolio_manager" | "compliance" | "compliance_senior" | "operations";

export interface User { id: string; name: string; role: Role; title: string; territory?: string; book?: string }
export interface Fund { id: string; name: string; assetClass: string; sector: string; ret1y: number; ret5y: number; benchmark1y: number; benchmark5y: number; launched: number }
export interface ThirdPartyRating { fundId: string; provider: string; rating: string; licence: "internal_only" | "distribution_permitted" }
export interface Advisor {
  id: string; name: string; firm: string; territory: string; city: string; segment: string;
  aumWithLarkspurM: number; flows90dM: number; holdings: string[]; interests: string[];
  lastMeetingDaysAgo: number; emailOpens30d: number; webinarAttended: boolean; notes: string;
}
export interface Research { id: string; title: string; topics: string[]; fundIds: string[]; daysAgo: number; audience: "advisor_use" | "internal_only" }
export interface Client {
  id: string; name: string; advisorUserId: string; type: "individual" | "trust" | "company"; country: string; pep: boolean;
  occupationRisk: "low" | "medium" | "high"; sourceOfWealthVerified: boolean; productComplexity: "standard" | "complex";
  alerts90d: number; adverseMedia: boolean; riskProfile: RiskProfile; lastReviewDaysAgo: number;
}
export type RiskProfile = "conservative" | "moderate" | "growth" | "aggressive";
export interface Account { id: string; clientId: string; name: string; cash: number; positions: Record<string, number> }
export interface Instrument { symbol: string; name: string; sector: string; price: number; priceAgeSec: number; complexity: "standard" | "complex"; restricted: boolean; adv: number }
export interface Mandate { maxSinglePositionPct: number; maxSectorPct: number; complexAllowed: boolean }
export interface SectorRow { sector: string; wp: number; wb: number; rp: number; rb: number }
export interface InstitutionalClient { id: string; name: string; mandate: string; benchmark: string; period: string; sectors: SectorRow[] }

export const FIRM = firmJson.firm;
export const USERS = firmJson.users as User[];
export const FUNDS = firmJson.funds as Fund[];
export const RATINGS = firmJson.thirdPartyRatings as ThirdPartyRating[];
export const ADVISORS = distributionJson.advisors as Advisor[];
export const RESEARCH = distributionJson.research as Research[];
export const CLIENTS = wealthJson.clients as Client[];
export const ACCOUNTS = wealthJson.accounts as unknown as Account[];
export const INSTRUMENTS = wealthJson.instruments as Instrument[];
export const MANDATES = wealthJson.mandates as Record<RiskProfile, Mandate>;
export const INSTITUTIONAL = institutionalJson.clients as InstitutionalClient[];

export const userById = (id: string) => USERS.find((u) => u.id === id);
