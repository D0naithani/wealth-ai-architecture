import * as React from "react";
import { ArrowRight, CheckCircle2, FolderOpen, RotateCcw, Zap } from "lucide-react";
import { CLIENTS, userById, type Client } from "@/lib/data";
import { caseTriggers, openCase, rateClient, RATING_CONFIG, slaState, transition, type Band, type Case, type CaseOutcome, type Transition } from "@/lib/engines/riskRating";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label, NativeSelect, Textarea } from "@/components/ui/input";
import { Avatar, EngineBadge, PageHeader, Section, Stat, TryAs, useActingUser, useToast } from "@/components/shared";
import { cn } from "@/lib/utils";

const BAND_VARIANT: Record<Band, "success" | "warning" | "danger"> = { Low: "success", Medium: "warning", High: "danger" };
const STATUS_LABEL = { open: "Open", in_review: "In review", pending_approval: "Pending approval", closed: "Closed" } as const;

export default function RiskPage() {
  const { user } = useActingUser();
  const toast = useToast();
  const [clients, setClients] = React.useState<Client[]>(CLIENTS);
  const [selected, setSelected] = React.useState(CLIENTS[2].id);
  const [cases, setCases] = React.useState<Case[]>([]);
  const [activeCase, setActiveCase] = React.useState<string | null>(null);
  const [note, setNote] = React.useState("");
  const [outcome, setOutcome] = React.useState<CaseOutcome>("retain_with_conditions");
  const [err, setErr] = React.useState("");
  const seq = React.useRef(0);
  const now = new Date();

  const ratings = clients.map((c) => ({ c, r: rateClient(c) }));
  const sel = ratings.find((x) => x.c.id === selected)!;
  const cs = cases.find((x) => x.id === activeCase) ?? null;

  const runTriggers = () => {
    const created: Case[] = [];
    ratings.forEach(({ c, r }) => caseTriggers(c, r, [...cases, ...created]).forEach((t) => created.push(openCase(c, r, t.type, t.reason, now, ++seq.current))));
    setCases((x) => [...created, ...x]);
    toast(created.length ? `Opened ${created.length} case${created.length === 1 ? "" : "s"}` : "No new cases: every trigger already has an open case");
    if (created[0]) setActiveCase(created[0].id);
  };

  const act = (action: Transition) => {
    if (!cs) return;
    const res = transition(cs, action, user, new Date(), { note, outcome });
    if (!res.ok) { setErr(res.error!); return; }
    setCases((x) => x.map((y) => (y.id === cs.id ? res.next! : y)));
    setErr(""); setNote("");
    toast(`${cs.id}: ${STATUS_LABEL[res.next!.status]}`);
  };

  const whatIf = (patch: Partial<Client>) => setClients((cl) => cl.map((c) => (c.id === selected ? { ...c, ...patch } : c)));

  return (
    <div>
      <PageHeader eyebrow="Financial crime & client risk" title="Client risk rating and case management"
        description={<>Built on the Salesforce pattern: rating factors on the client record, a scoring flow that sets the band, and cases opened automatically when a rating rises, a review falls due or alerts accumulate. Cases follow <b>maker-checker</b> rules: operations prepares, compliance approves, the preparer can never approve, and High-risk cases need senior approval.</>}>
        <EngineBadge kind="deterministic" /><Badge variant="outline">Rating model {RATING_CONFIG.version}</Badge>
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="High-risk clients" value={ratings.filter((x) => x.r.band === "High").length} tone="danger" />
        <Stat label="Reviews overdue" value={ratings.filter((x) => x.r.reviewDue).length} tone="warning" />
        <Stat label="Open cases" value={cases.filter((c) => c.status !== "closed").length} />
        <Stat label="Past SLA" value={cases.filter((c) => slaState(c, now).tone === "breach").length} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Section title="Client book" description="Click a client to see the factors behind the rating" right={<Button size="sm" variant="brand" onClick={runTriggers}><Zap /> Run case triggers</Button>}>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead><tr className="border-b text-left text-[11px] text-muted-foreground"><th className="py-1.5 font-medium">Client</th><th className="font-medium">Score</th><th className="font-medium">Band</th><th className="font-medium">Next review</th><th className="font-medium">Cases</th></tr></thead>
              <tbody className="divide-y">
                {ratings.map(({ c, r }) => (
                  <tr key={c.id} onClick={() => setSelected(c.id)} className={cn("cursor-pointer hover:bg-accent/60", selected === c.id && "bg-accent")}>
                    <td className="py-2"><div className="flex items-center gap-2"><Avatar name={c.name} /><div><p className="font-medium">{c.name}</p><p className="text-[11px] text-muted-foreground">{c.type} · {c.riskProfile}</p></div></div></td>
                    <td className="tabular">{r.score}</td>
                    <td><Badge variant={BAND_VARIANT[r.band]}>{r.band}</Badge></td>
                    <td className={cn("text-xs", r.reviewDue && "font-medium text-danger")}>{r.reviewDue ? `${r.daysOverdue}d overdue` : `every ${r.reviewCycleMonths}m`}</td>
                    <td className="text-xs">{cases.filter((x) => x.clientId === c.id && x.status !== "closed").length || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section title={sel.c.name} description={`Score ${sel.r.score} → ${sel.r.band} (Medium ≥ ${RATING_CONFIG.bands.medium}, High ≥ ${RATING_CONFIG.bands.high})`}>
          <ul className="space-y-1 text-[13px]">
            {sel.r.factors.length ? sel.r.factors.map((f) => <li key={f.code} className="flex justify-between gap-2"><span>{f.label}</span><span className="font-mono tabular text-muted-foreground">+{f.points}</span></li>) : <li className="text-muted-foreground">No risk factors present.</li>}
          </ul>
          {sel.r.floorApplied && <p className="mt-2 rounded-md bg-danger/5 px-2 py-1 text-xs text-danger">{sel.r.floorApplied}</p>}
          <div className="mt-4 border-t pt-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">What-if</p>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              {([["pep", "PEP"], ["adverseMedia", "Adverse media"], ["sourceOfWealthVerified", "Source of wealth verified"]] as const).map(([k, label]) => (
                <label key={k} className="flex items-center gap-1.5"><input type="checkbox" className="accent-[hsl(var(--brand))]" checked={sel.c[k]} onChange={(e) => whatIf({ [k]: e.target.checked })} />{label}</label>
              ))}
              <label className="col-span-2 flex items-center gap-2">Alerts (90d)
                <input type="range" min={0} max={6} value={sel.c.alerts90d} onChange={(e) => whatIf({ alerts90d: Number(e.target.value) })} className="flex-1 accent-[hsl(var(--brand))]" aria-label="Alerts in 90 days" />
                <span className="w-4 tabular">{sel.c.alerts90d}</span></label>
            </div>
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setClients(CLIENTS)}><RotateCcw /> Reset clients</Button>
          </div>
        </Section>
      </div>

      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Section title="Cases" description="Opened by triggers; SLA set by risk band">
          {cases.length ? (
            <ul className="divide-y">
              {cases.map((c) => {
                const s = slaState(c, now); const cl = clients.find((x) => x.id === c.clientId)!;
                return (
                  <li key={c.id}>
                    <button onClick={() => { setActiveCase(c.id); setErr(""); }} className={cn("flex w-full items-center gap-3 px-1 py-2.5 text-left hover:bg-accent/60", activeCase === c.id && "bg-accent")}>
                      <span className="font-mono text-xs text-muted-foreground">{c.id}</span>
                      <span className="flex-1 text-[13px]"><b>{c.type.replace(/_/g, " ")}</b> · {cl.name}<span className="block text-[11px] text-muted-foreground">{c.reason}</span></span>
                      <Badge variant={BAND_VARIANT[c.band]}>{c.band}</Badge>
                      <Badge variant="outline">{STATUS_LABEL[c.status]}</Badge>
                      <span className={cn("w-20 text-right text-[11px]", s.tone === "breach" && "text-danger", s.tone === "warn" && "text-warning")}>{s.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="text-[13px] text-muted-foreground"><FolderOpen className="mr-1 inline size-4" />No cases yet. Press “Run case triggers”.</p>}
        </Section>

        <Section title={cs ? `${cs.id} · ${STATUS_LABEL[cs.status]}` : "Case workflow"} description={cs ? `Preparer: ${userById(cs.preparerId ?? "")?.name ?? "unassigned"}${cs.approverId ? ` · Approver: ${userById(cs.approverId)?.name}` : ""}` : "Select a case"}>
          {cs ? (
            <div className="space-y-3">
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                {(["open", "in_review", "pending_approval", "closed"] as const).map((st, i) => (
                  <React.Fragment key={st}>{i > 0 && <ArrowRight className="size-3" />}<span className={cn("rounded px-1.5 py-0.5", cs.status === st && "bg-primary text-primary-foreground")}>{STATUS_LABEL[st]}</span></React.Fragment>
                ))}
              </div>
              <TryAs ids={["u_sam", "u_hannah", "u_grace"]} label="Act as" />
              <p className="text-[11px] text-muted-foreground">Sam prepares · Hannah approves Low/Medium · Grace approves High</p>
              {cs.status === "in_review" && (
                <div><Label htmlFor="oc">Recommended outcome</Label>
                  <NativeSelect id="oc" className="mt-1" value={outcome} onChange={(e) => setOutcome(e.target.value as CaseOutcome)}>
                    <option value="retain">Retain</option><option value="retain_with_conditions">Retain with conditions</option><option value="exit">Exit relationship</option>
                  </NativeSelect></div>
              )}
              {cs.status !== "closed" && <Textarea aria-label="Case note" rows={2} placeholder="Rationale / note (written to the case history)" value={note} onChange={(e) => setNote(e.target.value)} />}
              {err && <p className="text-xs text-danger" role="alert">{err}</p>}
              <div className="flex flex-wrap gap-2">
                {cs.status === "open" && <Button size="sm" onClick={() => act("start_review")}>Start review</Button>}
                {cs.status === "in_review" && <Button size="sm" onClick={() => act("submit_for_approval")}>Submit for approval</Button>}
                {cs.status === "pending_approval" && <><Button size="sm" onClick={() => act("approve")}><CheckCircle2 /> Approve</Button><Button size="sm" variant="outline" onClick={() => act("return")}>Return to preparer</Button></>}
              </div>
              <ol className="space-y-1.5 border-t pt-3 text-xs">
                {cs.history.map((h, i) => <li key={i}><span className="font-mono text-[10px] text-muted-foreground">{new Date(h.at).toLocaleTimeString("en-GB")}</span> <b>{h.action}</b> · {h.by}{h.note && <span className="block text-muted-foreground">“{h.note}”</span>}</li>)}
              </ol>
            </div>
          ) : <p className="text-[13px] text-muted-foreground">Cases appear here once triggers run.</p>}
        </Section>
      </div>
    </div>
  );
}
