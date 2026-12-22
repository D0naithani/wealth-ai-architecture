import * as React from "react";
import { CheckCircle2, RotateCcw, ShieldAlert, XCircle } from "lucide-react";
import { INSTITUTIONAL } from "@/lib/data";
import { attribute, draftCommentary, verifyCommentary } from "@/lib/engines/clientReporting";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, Textarea } from "@/components/ui/input";
import { EngineBadge, PageHeader, Section, Stat } from "@/components/shared";
import { cn } from "@/lib/utils";

const bps = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}`;

export default function ReportingPage() {
  const [clientId, setClientId] = React.useState(INSTITUTIONAL[0].id);
  const client = INSTITUTIONAL.find((c) => c.id === clientId)!;
  const a = React.useMemo(() => attribute(client.sectors), [client]);
  const [text, setText] = React.useState(() => draftCommentary(a, "the Plan", client.period));
  React.useEffect(() => setText(draftCommentary(a, client.name.split(" (")[0], client.period)), [a, client]);
  const v = React.useMemo(() => verifyCommentary(text, a), [text, a]);
  const maxAbs = Math.max(...a.sectors.map((s) => Math.abs(s.total))) || 1;

  return (
    <div>
      <PageHeader eyebrow="Institutional client reporting" title="Commentary that can't contradict the numbers"
        description={<>Attribution is calculated, never generated. The drafting step (Claude in production, a template here) writes only the narrative, and a verifier checks <b>every number, sector claim and direction</b> against the calculation before the report can be released. Try editing a figure in the commentary.</>}>
        <EngineBadge kind="deterministic" /><EngineBadge kind="simulated_ai" />
      </PageHeader>

      <div className="mb-4 flex items-center gap-2">
        <NativeSelect aria-label="Client" className="w-80" value={clientId} onChange={(e) => setClientId(e.target.value)}>
          {INSTITUTIONAL.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </NativeSelect>
        <span className="text-xs text-muted-foreground">{client.mandate} · vs {client.benchmark} · {client.period}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Portfolio" value={`${a.portfolioReturn.toFixed(2)}%`} />
        <Stat label="Benchmark" value={`${a.benchmarkReturn.toFixed(2)}%`} />
        <Stat label="Active" value={`${bps(a.activeReturn)} bps`} tone={a.activeReturn >= 0 ? "success" : "danger"} />
        <Stat label="Selection" value={`${bps(a.selection)} bps`} />
        <Stat label="Allocation" value={`${bps(a.allocation)} bps`} hint={`Interaction ${bps(a.interaction)} bps`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Attribution by sector" description="Brinson-Fachler; effects sum exactly to active return">
          <table className="w-full text-[13px]">
            <thead><tr className="border-b text-left text-[11px] text-muted-foreground"><th className="py-1.5 font-medium">Sector</th><th className="text-right font-medium">Wt vs bm</th><th className="text-right font-medium">Alloc</th><th className="text-right font-medium">Select</th><th className="w-36 pl-3 font-medium">Total (bps)</th></tr></thead>
            <tbody className="divide-y">
              {a.sectors.map((s) => {
                const row = client.sectors.find((x) => x.sector === s.sector)!;
                return (
                  <tr key={s.sector}>
                    <td className="py-1.5">{s.sector}</td>
                    <td className="text-right tabular text-xs text-muted-foreground">{row.wp - row.wb >= 0 ? "+" : ""}{(row.wp - row.wb).toFixed(1)}%</td>
                    <td className="text-right tabular text-xs">{bps(s.allocation)}</td>
                    <td className="text-right tabular text-xs">{bps(s.selection)}</td>
                    <td className="pl-3">
                      <div className="flex items-center gap-2">
                        <div className="relative h-2 flex-1 rounded bg-muted">
                          <div className={cn("absolute top-0 h-2 rounded", s.total >= 0 ? "left-1/2 bg-success" : "right-1/2 bg-danger")} style={{ width: `${(Math.abs(s.total) / maxAbs) * 50}%` }} />
                        </div>
                        <span className="w-8 text-right tabular text-xs">{bps(s.total)}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>

        <Section title="Commentary" description="Edit freely: the verifier re-runs on every change"
          right={<Button size="sm" variant="ghost" onClick={() => setText(draftCommentary(a, client.name.split(" (")[0], client.period))}><RotateCcw /> Regenerate draft</Button>}>
          <Textarea aria-label="Commentary" rows={7} value={text} onChange={(e) => setText(e.target.value)} className="text-[14px] leading-relaxed" />
          <div className={cn("mt-3 flex items-center gap-2 rounded-md border px-3 py-2 text-[13px] font-medium", v.ok ? "border-success/30 bg-success/5 text-success" : "border-danger/30 bg-danger/5 text-danger")}>
            {v.ok ? <CheckCircle2 className="size-4" /> : <ShieldAlert className="size-4" />}
            {v.ok ? `All ${v.claims.length} claims verified. Can be released for review.` : `${v.claims.filter((c) => !c.ok).length || "No"} unverified claim${v.claims.filter((c) => !c.ok).length === 1 ? "" : "s"}${v.claims.length ? "" : ": no checkable numbers"}. Release blocked.`}
          </div>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {v.claims.map((c, i) => (
              <li key={i} title={c.expected}>
                <Badge variant={c.ok ? "success" : "danger"}>{c.ok ? <CheckCircle2 /> : <XCircle />}{c.text}</Badge>
              </li>
            ))}
          </ul>
          {v.claims.some((c) => !c.ok) && <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">{v.claims.filter((c) => !c.ok).map((c, i) => <li key={i}>“{c.text}”: {c.expected}</li>)}</ul>}
        </Section>
      </div>
    </div>
  );
}
