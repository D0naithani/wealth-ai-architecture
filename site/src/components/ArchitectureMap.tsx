import * as React from "react";
import { cn } from "@/lib/utils";

type Sourcing = "reuse" | "configure" | "buy" | "build";
type Cap = "advisor" | "sentinel" | "risk" | "content" | "reporting";

interface Box { id: string; label: string; sub: string; sourcing: Sourcing; caps: Cap[] }

const LAYERS: { id: string; title: string; boxes: Box[] }[] = [
  { id: "exp", title: "Experience", boxes: [
    { id: "sf", label: "Salesforce FSC", sub: "Wholesaler & advisor CRM, case queues", sourcing: "configure", caps: ["advisor", "risk"] },
    { id: "teams", label: "Teams · Copilot Studio", sub: "Internal assistant surface", sourcing: "configure", caps: ["advisor"] },
    { id: "oms", label: "Order entry (OMS)", sub: "Existing trading screen", sourcing: "reuse", caps: ["sentinel"] },
    { id: "mkto", label: "Adobe / Marketo", sub: "Campaign authoring & approvals", sourcing: "reuse", caps: ["content"] },
    { id: "rwb", label: "Reporting workbench", sub: "Quarterly client packs", sourcing: "reuse", caps: ["reporting"] },
  ] },
  { id: "ai", title: "AI & orchestration", boxes: [
    { id: "orch", label: "Agent orchestrator", sub: "Prompts, routing, eval hooks", sourcing: "build", caps: ["advisor", "content", "reporting"] },
    { id: "model", label: "Model gateway", sub: "Claude via AWS Bedrock; direct API fallback", sourcing: "buy", caps: ["advisor", "content", "reporting"] },
    { id: "mcp", label: "MCP tool gateway", sub: "Entitlements, licensing, audit per call", sourcing: "build", caps: ["advisor", "reporting"] },
    { id: "eval", label: "Evaluation & monitoring", sub: "Golden sets, leakage tests, cost", sourcing: "build", caps: ["advisor", "content", "reporting"] },
  ] },
  { id: "dec", title: "Decision services (deterministic)", boxes: [
    { id: "snt", label: "SENTINEL", sub: "Pre-trade market abuse & PAD checks", sourcing: "build", caps: ["sentinel"] },
    { id: "rr", label: "Risk rating & case flows", sub: "Salesforce Flow + Apex, maker-checker", sourcing: "configure", caps: ["risk", "sentinel"] },
    { id: "cpr", label: "Content pre-review", sub: "Disclosure, claims & licence rules", sourcing: "build", caps: ["content"] },
    { id: "att", label: "Attribution + verifier", sub: "Brinson calc; claim checking", sourcing: "build", caps: ["reporting"] },
  ] },
  { id: "data", title: "Data & knowledge", boxes: [
    { id: "snow", label: "Snowflake", sub: "Governed views: sales, holdings, positions", sourcing: "reuse", caps: ["advisor", "sentinel", "risk", "reporting"] },
    { id: "perf", label: "Performance & pricing feeds", sub: "Published returns, prices with timestamps", sourcing: "reuse", caps: ["sentinel", "content", "reporting"] },
    { id: "res", label: "Research library", sub: "SharePoint + vector index, audience tags", sourcing: "configure", caps: ["advisor"] },
    { id: "lic", label: "Licensed-data registry", sub: "Vendor rights by audience", sourcing: "build", caps: ["advisor", "content"] },
  ] },
];

const CONTROLS: Box[] = [
  { id: "idp", label: "Entra ID", sub: "Roles, territories, SSO", sourcing: "reuse", caps: ["advisor", "sentinel", "risk", "content", "reporting"] },
  { id: "aud", label: "Immutable audit log", sub: "Every tool call, release, approval", sourcing: "build", caps: ["advisor", "sentinel", "risk", "content", "reporting"] },
  { id: "bus", label: "Event bus", sub: "Orders, CRM changes, alerts", sourcing: "configure", caps: ["sentinel", "risk"] },
  { id: "dlp", label: "Purview DLP & retention", sub: "Records, communications", sourcing: "configure", caps: ["advisor", "content"] },
];

const SOURCING_STYLE: Record<Sourcing, string> = {
  reuse: "border-l-slate-400",
  configure: "border-l-sky-500",
  buy: "border-l-amber-500",
  build: "border-l-violet-500",
};
const SOURCING_DOT: Record<Sourcing, string> = { reuse: "bg-slate-400", configure: "bg-sky-500", buy: "bg-amber-500", build: "bg-violet-500" };

const CAPS: { id: Cap; label: string; path: string }[] = [
  { id: "advisor", label: "Advisor intelligence", path: "Salesforce / Teams → orchestrator → MCP gateway checks territory & licence → Snowflake, research → Claude drafts from returned facts only → wholesaler edits and sends" },
  { id: "sentinel", label: "Sentinel pre-trade", path: "OMS order intent → SENTINEL (insider & watch lists, wash, layering, close, front-running, PAD, mandate) → allow / warn / pause / review / block → release by authorised role → recheck → broker (authoritative limits)" },
  { id: "risk", label: "Client risk & cases", path: "Client factors in Salesforce → rating flow sets band → alerts & review dates on event bus open cases → operations prepares → compliance approves (senior for High)" },
  { id: "content", label: "Content compliance", path: "Marketo draft → pre-review rules check claims, disclosures, figures vs performance feed, licence registry → principal approval → archive" },
  { id: "reporting", label: "Client reporting", path: "Holdings & returns → attribution engine → Claude writes narrative from calculated facts → verifier checks every number & claim → reviewer releases" },
];

export function ArchitectureMap() {
  const [cap, setCap] = React.useState<Cap | null>(null);
  const dim = (b: Box) => cap !== null && !b.caps.includes(cap);
  const render = (b: Box) => (
    <div key={b.id} className={cn("rounded-md border border-l-4 bg-card px-3 py-2 transition-all", SOURCING_STYLE[b.sourcing], dim(b) ? "opacity-25" : cap && "shadow-md ring-1 ring-brand/40")}>
      <p className="text-[13px] font-medium leading-tight">{b.label}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{b.sub}</p>
    </div>
  );
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-muted-foreground">Highlight a capability:</span>
        {CAPS.map((c) => (
          <button key={c.id} onClick={() => setCap(cap === c.id ? null : c.id)} aria-pressed={cap === c.id}
            className={cn("rounded-full border px-2.5 py-1 text-xs transition-colors hover:bg-accent", cap === c.id && "border-brand bg-brand text-brand-foreground hover:bg-brand")}>{c.label}</button>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-[1fr_220px]">
        <div className="space-y-2">
          {LAYERS.map((l) => (
            <div key={l.id} className="grid items-stretch gap-2 rounded-lg bg-muted/60 p-2 md:grid-cols-[130px_1fr]">
              <p className="self-center px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{l.title}</p>
              <div className={cn("grid gap-2", l.boxes.length === 5 ? "sm:grid-cols-3 xl:grid-cols-5" : "sm:grid-cols-2 xl:grid-cols-4")}>{l.boxes.map(render)}</div>
            </div>
          ))}
        </div>
        <div className="space-y-2 rounded-lg bg-muted/60 p-2">
          <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Cross-cutting controls</p>
          {CONTROLS.map(render)}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
        {(Object.keys(SOURCING_DOT) as Sourcing[]).map((s) => <span key={s} className="flex items-center gap-1.5 capitalize"><span className={cn("size-2.5 rounded-sm", SOURCING_DOT[s])} />{s}</span>)}
      </div>
      <p className="mt-3 min-h-10 rounded-md border bg-card px-3 py-2 text-[13px]">
        {cap ? <><b>{CAPS.find((c) => c.id === cap)!.label}:</b> {CAPS.find((c) => c.id === cap)!.path}</> : <span className="text-muted-foreground">Select a capability to see the request path through the layers.</span>}
      </p>
    </div>
  );
}
