import * as React from "react";
import { AlertTriangle, Ban, CheckCircle2, Clock, Hand, PauseCircle, Send, ShieldCheck, UserCheck } from "lucide-react";
import { ACCOUNTS, CLIENTS, INSTRUMENTS, MANDATES, userById } from "@/lib/data";
import { rateClient } from "@/lib/engines/riskRating";
import { canSubmit, evaluate, isExpired, POLICY, validateRelease, type Intent, type Outcome, type Receipt, type ReleaseGrant } from "@/lib/engines/sentinel";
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

const SCENARIOS: { label: string; o: Partial<Intent> }[] = [
  { label: "Clean order", o: { accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 64.1 } },
  { label: "Fat-finger price", o: { accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 70 } },
  { label: "Complex product", o: { accountId: "acc-1001", symbol: "TQLV", side: "buy", quantity: 50, limitPrice: 38.2 } },
  { label: "Stale price", o: { accountId: "acc-1002", symbol: "MRDN", side: "buy", quantity: 200, limitPrice: 27.3 } },
  { label: "Concentration breach", o: { accountId: "acc-1004", symbol: "ORVN", side: "buy", quantity: 600, limitPrice: 64.1 } },
  { label: "Restricted stock", o: { accountId: "acc-1002", symbol: "HLXR", side: "buy", quantity: 100, limitPrice: 12.75 } },
  { label: "Sell more than held", o: { accountId: "acc-1001", symbol: "ORVN", side: "sell", quantity: 500, limitPrice: 64.1 } },
];

interface AuditEntry { at: string; who: string; event: string; detail: string }

export default function SentinelPage() {
  const { user } = useActingUser();
  const toast = useToast();
  const [intent, setIntent] = React.useState<Intent>({ intentId: "INT-0001", version: 1, accountId: "acc-1001", symbol: "ORVN", side: "buy", quantity: 100, limitPrice: 64.1, submittedBy: "u_elena" });
  const [receipt, setReceipt] = React.useState<Receipt | null>(null);
  const [grants, setGrants] = React.useState<ReleaseGrant[]>([]);
  const [ack, setAck] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [releaseErr, setReleaseErr] = React.useState("");
  const [audit, setAudit] = React.useState<AuditEntry[]>([]);
  const [routed, setRouted] = React.useState<string[]>([]);
  const [now, setNow] = React.useState(() => new Date());
  const seq = React.useRef(1);
  React.useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);

  const canTrade = user.role === "wealth_advisor" || user.role === "portfolio_manager";
  const log = (event: string, detail: string) => setAudit((a) => [{ at: new Date().toLocaleTimeString("en-GB"), who: user.name, event, detail }, ...a]);

  const account = ACCOUNTS.find((a) => a.id === intent.accountId)!;
  const client = CLIENTS.find((c) => c.id === account.clientId)!;
  const band = rateClient(client).band;
  const mandate = MANDATES[client.riskProfile];
  const instrument = INSTRUMENTS.find((i) => i.symbol === intent.symbol)!;
  const stateFor = (i: Intent) => {
    const acc = ACCOUNTS.find((a) => a.id === i.accountId)!; const cl = CLIENTS.find((c) => c.id === acc.clientId)!;
    return { account: acc, client: cl, clientBand: rateClient(cl).band, instrument: INSTRUMENTS.find((x) => x.symbol === i.symbol)!, instruments: INSTRUMENTS, mandate: MANDATES[cl.riskProfile] };
  };

  /** Any edit creates a new immutable version and invalidates prior decisions, acks and releases. */
  const edit = (patch: Partial<Intent>) => {
    setIntent((i) => ({ ...i, ...patch, version: i.version + 1, submittedBy: user.id }));
    setAck(false); setGrants([]); setReleaseErr("");
  };

  const check = (i: Intent = intent, g: ReleaseGrant[] = grants) => {
    if (!canTrade) { toast(`${user.title}s cannot place orders. Switch to Elena (advisor) or Daniel (PM).`); return; }
    const r = evaluate(i, stateFor(i), new Date(), g);
    setReceipt(r);
    log(g.length ? "Re-checked after release" : "Checked", `${i.intentId} v${i.version}: ${i.side} ${i.quantity} ${i.symbol} @ ${i.limitPrice} → ${r.outcome.toUpperCase()}${r.reasonCodes.length ? ` (${r.reasonCodes.join(", ")})` : ""}`);
  };

  const loadScenario = (o: Partial<Intent>) => {
    const next = { ...intent, ...o, intentId: `INT-${String(++seq.current).padStart(4, "0")}`, version: 1, submittedBy: user.id };
    setIntent(next); setAck(false); setGrants([]); setReleaseErr(""); setReason("");
    if (canTrade) check(next, []); else { setReceipt(null); toast("Switch to Elena (advisor) or Daniel (PM) to place orders."); }
  };

  const release = () => {
    if (!receipt) return;
    const err = validateRelease(receipt, intent, user, reason);
    if (err) { setReleaseErr(err); log("Release refused", err); return; }
    const g = [...grants, { userId: user.id, userName: user.name, role: user.role, reason: reason.trim(), version: intent.version }];
    setGrants(g); setReason(""); setReleaseErr("");
    log("Released", `${user.title}: “${reason.trim()}”`);
    const r = evaluate(intent, stateFor(intent), new Date(), g);
    setReceipt(r);
    log("Re-checked after release", `→ ${r.outcome.toUpperCase()}${r.reasonCodes.length ? ` (${r.reasonCodes.join(", ")})` : ""}`);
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

  return (
    <div>
      <PageHeader eyebrow="Trading controls · SENTINEL" title="A decision checkpoint before an order reaches the broker"
        description={<>Checks an advisor's or PM's order for a client account against mandate limits, suitability, KYC risk, the restricted list, price sanity and data freshness. The outcome is <b>Allow, Warn, Pause, Review or Block</b>. Decisions are tied to the exact order version and expire. A release is <b>permission to recheck, not to bypass</b>. Hard limits can never be released.</>}>
        <EngineBadge kind="deterministic" /><Badge variant="outline">Policy {POLICY.version}</Badge>
      </PageHeader>

      <div className="mb-3"><TryAs ids={["u_elena", "u_daniel", "u_hannah"]} label="Place orders as Elena or Daniel; release as Daniel (PM) or Hannah (Compliance)" /></div>
      <div className="mb-4 flex flex-wrap gap-1.5">
        <span className="mr-1 self-center text-xs text-muted-foreground">Scenarios:</span>
        {SCENARIOS.map((s) => <Button key={s.label} size="sm" variant="outline" onClick={() => loadScenario(s.o)}>{s.label}</Button>)}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Section title="Order ticket" description={`${intent.intentId} · version ${intent.version}`}>
            {!canTrade && <p className="mb-3 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs">{user.name} ({user.title}) cannot place orders. Switch “Acting as” to Elena Rossi or Daniel Okoye.</p>}
            <div className="space-y-3">
              <div><Label htmlFor="acc">Client account</Label>
                <NativeSelect id="acc" className="mt-1" value={intent.accountId} onChange={(e) => edit({ accountId: e.target.value })}>
                  {ACCOUNTS.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.id})</option>)}
                </NativeSelect>
                <p className="mt-1 text-[11px] text-muted-foreground">{client.name} · {client.riskProfile} mandate · KYC {band} · cash {money(account.cash)}</p>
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
              <p className="text-[11px] text-muted-foreground">{instrument.name} · last {money2(instrument.price)} · {instrument.priceAgeSec}s old · held {account.positions[instrument.symbol] ?? 0} · mandate max {mandate.maxSinglePositionPct}% per position</p>
              <Button className="w-full" variant="brand" onClick={() => check()} disabled={!canTrade}><ShieldCheck /> Check order</Button>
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
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">Notional</p><p className="font-medium tabular">{money(receipt.exposure.notional)}</p></div>
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">Position</p><p className="font-medium tabular">{receipt.exposure.positionPctBefore.toFixed(1)}% → {receipt.exposure.positionPctAfter.toFixed(1)}%</p></div>
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">Sector after</p><p className="font-medium tabular">{receipt.exposure.sectorPctAfter.toFixed(1)}%</p></div>
                <div className="rounded-md bg-muted px-3 py-2"><p className="text-muted-foreground">Expires in</p><p className={cn("font-medium tabular", secsLeft < 20 && "text-danger")}>{secsLeft}s</p></div>
              </div>
              <table className="mt-4 w-full text-[13px]">
                <tbody className="divide-y">
                  {receipt.checks.map((c) => {
                    const CM = OUTCOME_META[c.result];
                    return (
                      <tr key={c.code} className="align-top">
                        <td className="w-40 py-2 pr-3 font-medium">{c.name}{c.hard && <span className="ml-1 text-[10px] text-danger">hard</span>}</td>
                        <td className="py-2 pr-3 text-xs text-muted-foreground">{c.detail}</td>
                        <td className="py-2 text-right"><span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium", CM.cls)}><CM.icon className="size-3" />{CM.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="mt-4 space-y-3 border-t pt-4">
                {receipt.outcome === "warn" && !stale && (
                  <label className="flex items-start gap-2 text-[13px]">
                    <input type="checkbox" className="mt-0.5 accent-[hsl(var(--brand))]" checked={ack} onChange={(e) => { setAck(e.target.checked); if (e.target.checked) log("Acknowledged warning", `${intent.intentId} v${intent.version}`); }} />
                    I have read the warning for <b>this exact order (v{intent.version})</b>. Editing the order clears this acknowledgement.
                  </label>
                )}
                {(receipt.outcome === "review" || receipt.outcome === "pause") && !stale && (
                  <div className="rounded-md border bg-subtle p-3">
                    <p className="flex items-center gap-1.5 text-[13px] font-medium"><Hand className="size-4" /> Release needed</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Releasable by: {Array.from(new Set(receipt.checks.filter((c) => c.result === "review" || c.result === "pause").flatMap((c) => c.releasableBy ?? []))).map((r) => r.replace(/_/g, " ")).join(", ")}. It must be someone other than the person who placed the order ({userById(intent.submittedBy)?.name}). Switch “Acting as” to release.
                    </p>
                    <Textarea aria-label="Release reason" rows={2} className="mt-2" placeholder="Reason for release (written to the audit trail)" value={reason} onChange={(e) => { setReason(e.target.value); setReleaseErr(""); }} />
                    {releaseErr && <p className="mt-1 text-xs text-danger" role="alert">{releaseErr}</p>}
                    <Button size="sm" className="mt-2" variant="outline" onClick={release}>Release as {user.name} and re-check</Button>
                  </div>
                )}
                {receipt.outcome === "block" && <p className="text-xs text-muted-foreground">Blocked by a hard limit. No release is available: edit the order or cancel it.</p>}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] text-muted-foreground">Submission goes to a simulated broker. In production the broker's own hard limits remain authoritative.</p>
                  <Button onClick={submit} disabled={!submittable}><Send /> Submit order</Button>
                </div>
              </div>
            </Section>
          ) : (
            <Section title="Decision receipt"><p className="text-[13px] text-muted-foreground">Pick a scenario or press “Check order”. Checking never submits an order.</p></Section>
          )}

          {routed.length > 0 && (
            <Section title="Routed orders (simulated broker)">
              <ul className="space-y-1 font-mono text-xs">{routed.map((r) => <li key={r}>✓ {r}</li>)}</ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
