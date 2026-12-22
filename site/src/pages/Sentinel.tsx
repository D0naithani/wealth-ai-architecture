import * as React from "react";
import { AlertTriangle, Ban, CheckCircle2, Clock, FileWarning, Hand, PauseCircle, RefreshCw, Send, ShieldCheck, UserCheck } from "lucide-react";
import { ACCOUNTS, CLIENTS, DISPOSITIONS, EMPLOYEES, INSTRUMENTS, userById } from "@/lib/data";
import { rateClient } from "@/lib/engines/riskRating";
import {
  buildReferral, canSubmit, COVERAGE, evaluate, GROUP_LABEL, isExpired, POLICY, suggestThresholds, validateRelease,
  type CheckGroup, type Intent, type Outcome, type Receipt, type Referral, type ReleaseGrant,
} from "@/lib/engines/sentinel";
import { stateFor } from "@/lib/sentinelState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { EngineBadge, PageHeader, Section, TryAs, money, money2, useActingUser, useToast } from "@/components/shared";
import { cn } from "@/lib/utils";

const OUTCOME_META: Record<Outcome, { label: string; icon: typeof CheckCircle2; cls: string }> = {
  allow: { label: "Allow", icon: CheckCircle2, cls: "border-success/40 bg-success/10 text-success" },
  warn: { label: "Warn", icon: AlertTriangle, cls: "border-warning/40 bg-warning/10 text-warning" },
  pause: { label: "Pause", icon: PauseCircle, cls: "border-warning/40 bg-warning/10 text-warning" },
  review: { label: "Review", icon: UserCheck, cls: "border-brand/40 bg-brand-soft text-brand" },
  block: { label: "Block", icon: Ban, cls: "border-danger/40 bg-danger/10 text-danger" },
};

type Scenario = { label: string; o: Partial<Intent> & { submittedBy: string }; close?: number };
const SCENARIOS: { group: string; items: Scenario[] }[] = [
  { group: "Market abuse", items: [
    { label: "Insider dealing", o: { accountId: "acc-1002", symbol: "KSTL", side: "buy", quantity: 50, limitPrice: 41.6, submittedBy: "u_daniel" } },
    { label: "Watch-list order", o: { accountId: "acc-1002", symbol: "KSTL", side: "buy", quantity: 50, limitPrice: 41.6, submittedBy: "u_elena" } },
    { label: "Ahead of results", o: { accountId: "acc-1002", symbol: "ORVN", side: "buy", quantity: 250, limitPrice: 64.1, submittedBy: "u_elena" } },
    { label: "Wash trade", o: { accountId: "acc-1001", symbol: "LKSP-T", side: "buy", quantity: 10, limitPrice: 182.5, submittedBy: "u_elena" } },
    { label: "Layering", o: { accountId: "acc-1002", symbol: "LKSP-T", side: "sell", quantity: 100, limitPrice: 182.4, submittedBy: "u_daniel" } },
    { label: "Marking the close", o: { accountId: "acc-1002", symbol: "ORVN", side: "buy", quantity: 50, limitPrice: 65.2, submittedBy: "u_elena" }, close: 5 },
  ] },
  { group: "Personal dealing", items: [
    { label: "Front-running a block", o: { accountId: "acc-9001", symbol: "BNDX-F", side: "buy", quantity: 20, limitPrice: 48.9, submittedBy: "u_daniel" } },
    { label: "No pre-clearance", o: { accountId: "acc-9001", symbol: "ORVN", side: "buy", quantity: 10, limitPrice: 64.1, submittedBy: "u_daniel" } },
    { label: "Inside holding period", o: { accountId: "acc-9001", symbol: "ORVN", side: "sell", quantity: 10, limitPrice: 64.1, submittedBy: "u_daniel" } },
  ] },
  { group: "Operational & mandate", items: [
    { label: "Clean order", o: { accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 64.1, submittedBy: "u_elena" } },
    { label: "Fat-finger price", o: { accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 70, submittedBy: "u_elena" } },
    { label: "Stale price", o: { accountId: "acc-1002", symbol: "MRDN", side: "buy", quantity: 200, limitPrice: 27.3, submittedBy: "u_elena" } },
    { label: "Complex product", o: { accountId: "acc-1001", symbol: "TQLV", side: "buy", quantity: 50, limitPrice: 38.2, submittedBy: "u_elena" } },
  ] },
];

const GROUP_ORDER: CheckGroup[] = ["market_abuse", "personal_dealing", "operational", "mandate"];
interface AuditEntry { at: string; who: string; event: string; detail: string }

export default function SentinelPage() {
  const { user, setUserId } = useActingUser();
  const toast = useToast();
  const [intent, setIntent] = React.useState<Intent>({ intentId: "INT-0001", version: 1, accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 64.1, submittedBy: "u_elena" });
  const [close, setClose] = React.useState(240);
  const [receipt, setReceipt] = React.useState<Receipt | null>(null);
  const [grants, setGrants] = React.useState<ReleaseGrant[]>([]);
  const [ack, setAck] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [releaseErr, setReleaseErr] = React.useState("");
  const [audit, setAudit] = React.useState<AuditEntry[]>([]);
  const [routed, setRouted] = React.useState<string[]>([]);
  const [referrals, setReferrals] = React.useState<Referral[]>([]);
  const [now, setNow] = React.useState(() => new Date());
  const seq = React.useRef(1);
  React.useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);

  const canTrade = user.role === "wealth_advisor" || user.role === "portfolio_manager";
  const isCompliance = user.role === "compliance" || user.role === "compliance_senior";
  const log = (event: string, detail: string, who = user.name) => setAudit((a) => [{ at: new Date().toLocaleTimeString("en-GB"), who, event, detail }, ...a]);

  const account = ACCOUNTS.find((a) => a.id === intent.accountId)!;
  const client = [...CLIENTS, ...EMPLOYEES].find((c) => c.id === account.clientId)!;
  const band = rateClient(client).band;
  const instrument = INSTRUMENTS.find((i) => i.symbol === intent.symbol)!;

  const check = (i: Intent = intent, g: ReleaseGrant[] = grants, c = close, who = user.name) => {
    const r = evaluate(i, stateFor(i, c), new Date(), g);
    setReceipt(r);
    log(g.length ? "Re-checked after release" : "Checked", `${i.intentId} v${i.version}: ${i.side} ${i.quantity} ${i.symbol} @ ${i.limitPrice} → ${r.outcome.toUpperCase()}${r.reasonCodes.length ? ` (${r.reasonCodes.join(", ")})` : ""}`, who);
  };

  const edit = (patch: Partial<Intent>) => {
    if (!canTrade) { toast("Switch to Elena (advisor) or Daniel (PM) to edit orders."); return; }
    setIntent((i) => ({ ...i, ...patch, version: i.version + 1, submittedBy: user.id }));
    setAck(false); setGrants([]); setReleaseErr("");
  };

  const loadScenario = (s: Scenario) => {
    const next: Intent = { ...intent, ...s.o, intentId: `INT-${String(++seq.current).padStart(4, "0")}`, version: 1 };
    const c = s.close ?? 240;
    setUserId(s.o.submittedBy);
    setIntent(next); setClose(c); setAck(false); setGrants([]); setReleaseErr(""); setReason("");
    check(next, [], c, userById(s.o.submittedBy)!.name);
  };

  const release = () => {
    if (!receipt) return;
    const err = validateRelease(receipt, intent, user, reason);
    if (err) { setReleaseErr(err); log("Release refused", err); return; }
    const g = [...grants, { userId: user.id, userName: user.name, role: user.role, reason: reason.trim(), version: intent.version }];
    setGrants(g); setReason(""); setReleaseErr("");
    log("Released", `${user.title}: “${reason.trim()}”`);
    check(intent, g);
  };

  const refer = () => {
    if (!receipt) return;
    const ref = buildReferral(receipt, intent, user);
    if (!ref) return;
    setReferrals((r) => [ref, ...r]);
    log("Referred for STOR assessment", `${ref.typologies.join(", ")} · ${ref.regRefs.join("; ")}`);
    toast("Referred to surveillance for STOR assessment. The order stays held.");
  };

  const submit = () => {
    if (!receipt) return;
    const s = canSubmit(receipt, intent, ack ? { intentId: intent.intentId, version: intent.version, userId: user.id } : null, new Date());
    if (!s.ok) { toast(s.why!); log("Submit refused", s.why!); return; }
    const line = `${intent.intentId} v${intent.version}: ${intent.side} ${intent.quantity} ${intent.symbol} @ ${intent.limitPrice}`;
    setRouted((r) => [line, ...r]);
    log("Routed to broker (simulated)", `${line}. Broker checks still apply.`);
    toast("Order routed to the simulated broker");
    setReceipt(null);
  };

  const stale = receipt && (receipt.version !== intent.version || receipt.intentId !== intent.intentId);
  const expired = receipt && isExpired(receipt, now);
  const secsLeft = receipt ? Math.max(0, Math.round((Date.parse(receipt.expiresAt) - now.getTime()) / 1000)) : 0;
  const submittable = receipt && !stale && !expired && canSubmit(receipt, intent, ack ? { intentId: intent.intentId, version: intent.version, userId: user.id } : null, now).ok;
  const M = receipt ? OUTCOME_META[receipt.outcome] : null;
  const suggestions = React.useMemo(() => suggestThresholds(DISPOSITIONS), []);

  return (
    <div>
      <PageHeader eyebrow="Trading controls · SENTINEL" title="Pre-trade market abuse surveillance"
        description={<>Catches abuse <b>before the order reaches the market</b> instead of finding it in post-trade alerts. Each order is checked against everything knowable at that moment: insider and watch lists, the client's other accounts, the trader's own resting orders and cancellations, working client block orders, upcoming announcements, the close, and personal-dealing rules. Market-abuse flags can be referred for a STOR assessment. Post-trade surveillance stays as a smaller backstop, and its alert outcomes tune these thresholds.</>}>
        <EngineBadge kind="deterministic" /><Badge variant="outline">UK MAR Art. 12, 14, 16 · COBS 11.7</Badge><Badge variant="outline">Policy {POLICY.version}</Badge>
      </PageHeader>

      <div className="mb-4 space-y-2 rounded-lg border bg-card p-3">
        {SCENARIOS.map((g) => (
          <div key={g.group} className="flex flex-wrap items-center gap-1.5">
            <span className="w-32 shrink-0 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.group}</span>
            {g.items.map((s) => <Button key={s.label} size="sm" variant="outline" onClick={() => loadScenario(s)}>{s.label}</Button>)}
          </div>
        ))}
        <p className="pt-1 text-[11px] text-muted-foreground">Each scenario places the order as the right person. Switch to Hannah (Compliance) or Daniel (PM) below to release or refer.</p>
      </div>
      <div className="mb-4"><TryAs ids={["u_elena", "u_daniel", "u_hannah"]} /></div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Section title="Order ticket" description={`${intent.intentId} · version ${intent.version} · placed by ${userById(intent.submittedBy)?.name}`}>
            <div className="space-y-3">
              <div><Label htmlFor="acc">Account</Label>
                <NativeSelect id="acc" className="mt-1" value={intent.accountId} onChange={(e) => edit({ accountId: e.target.value })}>
                  {ACCOUNTS.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.id})</option>)}
                </NativeSelect>
                <p className="mt-1 text-[11px] text-muted-foreground">{account.kind === "pad" ? "Staff personal account · COBS 11.7 rules apply" : `${client.name} · ${client.riskProfile} mandate · KYC ${band}`} · cash {money(account.cash)}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label htmlFor="sym">Instrument</Label>
                  <NativeSelect id="sym" className="mt-1" value={intent.symbol} onChange={(e) => edit({ symbol: e.target.value, limitPrice: INSTRUMENTS.find((i) => i.symbol === e.target.value)!.price })}>
                    {INSTRUMENTS.map((i) => <option key={i.symbol} value={i.symbol}>{i.symbol}</option>)}
                  </NativeSelect></div>
                <div><Label htmlFor="side">Side</Label>
                  <NativeSelect id="side" className="mt-1" value={intent.side} onChange={(e) => edit({ side: e.target.value as Intent["side"] })}>
                    <option value="buy">Buy</option><option value="sell">Sell</option>
                  </NativeSelect></div>
                <div><Label htmlFor="qty">Quantity</Label>
                  <Input id="qty" type="number" min={1} className="mt-1 tabular" value={intent.quantity} onChange={(e) => edit({ quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} /></div>
                <div><Label htmlFor="px">Limit price</Label>
                  <Input id="px" type="number" min={0.01} step={0.01} className="mt-1 tabular" value={intent.limitPrice} onChange={(e) => edit({ limitPrice: Math.max(0.01, Number(e.target.value) || 0.01) })} /></div>
              </div>
              <div><Label htmlFor="close">Time to market close</Label>
                <NativeSelect id="close" className="mt-1" value={close} onChange={(e) => { setClose(Number(e.target.value)); setReceipt(null); }}>
                  <option value={240}>4 hours</option><option value={30}>30 minutes</option><option value={5}>5 minutes</option>
                </NativeSelect></div>
              <p className="text-[11px] text-muted-foreground">{instrument.name} · last {money2(instrument.price)} · {instrument.priceAgeSec}s old{instrument.watchList ? " · on watch list" : ""}{instrument.eventName ? ` · ${instrument.eventName} in ${instrument.eventInDays}d` : ""}</p>
              <Button className="w-full" variant="brand" onClick={() => canTrade ? check() : toast("Switch to Elena (advisor) or Daniel (PM) to place orders.")}><ShieldCheck /> Check order</Button>
            </div>
          </Section>

          <Section title="Audit trail" description="Append-only, newest first">
            {audit.length ? (
              <ol className="max-h-80 space-y-2 overflow-y-auto text-xs">
                {audit.map((a, i) => <li key={i} className="border-l-2 pl-2"><span className="font-mono text-[10px] text-muted-foreground">{a.at}</span> <b>{a.event}</b> · {a.who}<p className="text-muted-foreground">{a.detail}</p></li>)}
              </ol>
            ) : <p className="text-xs text-muted-foreground">Nothing yet. Run a scenario.</p>}
          </Section>
        </div>

        <div className="space-y-4">
          {receipt && M ? (
            <Section title="Decision receipt" description={`${receipt.intentId} v${receipt.version} · policy ${receipt.policyVersion} · evaluated ${new Date(receipt.evaluatedAt).toLocaleTimeString("en-GB")}`}
              right={<span className={cn("inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-sm font-semibold", M.cls)}><M.icon className="size-4" />{M.label}</span>}>
              {(stale || expired) && (
                <p className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-xs font-medium text-danger">
                  <Clock className="mr-1 inline size-3.5" />{stale ? `The order changed (now v${intent.version}). This decision no longer applies: check again.` : "This decision expired. Check again against current state."}
                </p>
              )}
              <p className="text-[14px] leading-relaxed">{receipt.explanation}</p>
              {receipt.storAssessment && <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-danger"><FileWarning className="size-3.5" />Market-abuse indicators: {receipt.abuseFlags.join(", ")}. Eligible for STOR assessment.</p>}
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">Notional</p><p className="font-medium tabular">{money(receipt.exposure.notional)}</p></div>
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">Position</p><p className="font-medium tabular">{receipt.exposure.positionPctBefore.toFixed(1)}% → {receipt.exposure.positionPctAfter.toFixed(1)}%</p></div>
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">To close</p><p className="font-medium tabular">{close} min</p></div>
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">Expires in</p><p className={cn("font-medium tabular", secsLeft < 20 && "text-danger")}>{secsLeft}s</p></div>
              </div>

              <div className="mt-4 space-y-3">
                {GROUP_ORDER.filter((g) => receipt.checks.some((c) => c.group === g)).map((g) => (
                  <div key={g}>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{GROUP_LABEL[g]}</p>
                    <table className="mt-1 w-full text-[13px]">
                      <tbody className="divide-y">
                        {receipt.checks.filter((c) => c.group === g).map((c) => {
                          const CM = OUTCOME_META[c.result];
                          return (
                            <tr key={c.code} className="align-top">
                              <td className="w-44 py-1.5 pr-3 font-medium">{c.name}{c.hard && <span className="ml-1 text-[10px] text-danger">hard</span>}</td>
                              <td className="py-1.5 pr-3 text-xs text-muted-foreground">{c.detail}{c.regRef && c.result !== "allow" && <span className="ml-1 rounded bg-muted px-1 font-mono text-[10px] text-foreground">{c.regRef}</span>}</td>
                              <td className="py-1.5 text-right"><span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium", CM.cls)}><CM.icon className="size-3" />{CM.label}</span></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>

              <div className="mt-4 space-y-3 border-t pt-4">
                {receipt.outcome === "warn" && !stale && (
                  <label className="flex items-start gap-2 text-[13px]">
                    <input type="checkbox" className="mt-0.5 accent-[hsl(var(--brand))]" checked={ack} onChange={(e) => { setAck(e.target.checked); if (e.target.checked) log("Acknowledged warning", `${intent.intentId} v${intent.version}`); }} />
                    I have read the warning for <b>this exact order (v{intent.version})</b>. Editing the order clears this acknowledgement.
                  </label>
                )}
                {(receipt.outcome === "review" || receipt.outcome === "pause") && !stale && (
                  <div className="rounded-md border bg-subtle p-3">
                    <p className="flex items-center gap-1.5 text-[13px] font-medium"><Hand className="size-4" /> Release or refer</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Releasable by: {Array.from(new Set(receipt.checks.filter((c) => c.result === "review" || c.result === "pause").flatMap((c) => c.releasableBy ?? []))).map((r) => r.replace(/_/g, " ")).join(", ")}, never by the person who placed the order ({userById(intent.submittedBy)?.name}). A release triggers a full recheck.
                    </p>
                    <Textarea aria-label="Release reason" rows={2} className="mt-2" placeholder="Reason (written to the audit trail)" value={reason} onChange={(e) => { setReason(e.target.value); setReleaseErr(""); }} />
                    {releaseErr && <p className="mt-1 text-xs text-danger" role="alert">{releaseErr}</p>}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={release}><RefreshCw /> Release as {user.name.split(" ")[0]} and re-check</Button>
                      {receipt.storAssessment && isCompliance && <Button size="sm" variant="danger" onClick={refer}><FileWarning /> Refer for STOR assessment</Button>}
                    </div>
                  </div>
                )}
                {receipt.outcome === "block" && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    Blocked by a hard limit. No release is available.
                    {receipt.storAssessment && isCompliance && <Button size="sm" variant="danger" onClick={refer}><FileWarning /> Refer for STOR assessment</Button>}
                    {receipt.storAssessment && !isCompliance && <span>Compliance (Hannah) can refer it for a STOR assessment.</span>}
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] text-muted-foreground">Submission goes to a simulated broker. In production the broker's own hard limits remain authoritative.</p>
                  <Button onClick={submit} disabled={!submittable}><Send /> Submit order</Button>
                </div>
              </div>
            </Section>
          ) : (
            <Section title="Decision receipt"><p className="text-[13px] text-muted-foreground">Pick a scenario above. Checking never submits an order.</p></Section>
          )}

          {referrals.length > 0 && (
            <Section title="Surveillance referrals" description="Awaiting STOR assessment by compliance (UK MAR Art. 16(2))">
              <ul className="space-y-3">
                {referrals.map((r, i) => (
                  <li key={i} className="rounded-md border border-danger/30 bg-danger/5 p-3 text-xs">
                    <p className="font-medium text-danger">{r.intentId} v{r.version} · {r.typologies.join(", ")}</p>
                    <p className="mt-1 font-mono text-[10px]">{r.regRefs.join(" · ")}</p>
                    <ul className="mt-1 space-y-0.5 text-muted-foreground">{r.facts.map((f) => <li key={f}>• {f}</li>)}</ul>
                    <p className="mt-1 text-muted-foreground">{r.note}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {routed.length > 0 && (
            <Section title="Routed orders (simulated broker)">
              <ul className="space-y-1 font-mono text-xs">{routed.map((r) => <li key={r}>✓ {r}</li>)}</ul>
            </Section>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
        <Section title="Pre-trade vs post-trade coverage" description="What moves to order time, and what stays as the post-trade backstop">
          <table className="w-full text-[13px]">
            <thead><tr className="border-b text-left text-[11px] text-muted-foreground"><th className="py-1.5 font-medium">Typology</th><th className="font-medium">Pre-trade</th><th className="font-medium">Still post-trade</th></tr></thead>
            <tbody className="divide-y">
              {COVERAGE.map((c) => (
                <tr key={c.typology} className="align-top">
                  <td className="py-2 pr-2"><p className="font-medium">{c.typology}</p><p className="text-[11px] text-muted-foreground">{c.how}</p></td>
                  <td className="py-2 pr-2"><Badge variant={c.preTrade === "prevented" ? "success" : c.preTrade === "partial" ? "warning" : "outline"}>{c.preTrade}</Badge></td>
                  <td className="py-2 text-xs text-muted-foreground">{c.remainsPostTrade}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Learning loop" description={`${DISPOSITIONS.length} post-trade alert outcomes from last quarter, used to tune pre-trade thresholds`}>
          <ul className="space-y-3 text-[13px]">
            {suggestions.map((s) => (
              <li key={s.parameter} className="rounded-md border p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{s.typology}</p>
                  {s.suggested !== null ? <Badge variant="warning">{s.current} → {s.suggested}</Badge> : <Badge variant="success">No change</Badge>}
                </div>
                <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{s.parameter}</p>
                <p className="mt-1 text-xs text-muted-foreground">{s.evidence}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-muted-foreground">Suggestions are never applied automatically. Compliance approves a new policy version, which is back-tested before release.</p>
        </Section>
      </div>
    </div>
  );
}
